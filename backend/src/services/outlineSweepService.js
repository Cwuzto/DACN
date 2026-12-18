const prisma = require('../config/database');
const { safeNotifyMany } = require('./notificationService');
const { getActiveApprovedExtensionsMap } = require('./deadlineExtensionService');

/**
 * Check if a council's resubmission deadline has passed.
 * Read-only helper without side-effects (safe for GET queries).
 *
 * @param {object} council
 * @param {Date} [now]
 * @returns {boolean}
 */
function isResubmissionOverdue(council, now = new Date()) {
    if (!council?.revisionSubmissionDeadline) return false;
    return new Date(council.revisionSubmissionDeadline) < new Date(now);
}

/**
 * Idempotent sweep job that sweeps all councils with expired resubmission deadlines
 * and terminates students who failed to resubmit their outlines.
 *
 * @param {object} [options]
 * @returns {Promise<{ terminatedCount: number, affectedRegistrationIds: number[] }>}
 */
async function runOutlineOverdueSweep(options = {}) {
    const db = options.db || prisma;
    const now = options.now ? new Date(options.now) : new Date();

    const txResult = await db.$transaction(async (tx) => {
        const candidates = await tx.topicRegistration.findMany({
            where: {
                status: 'BM01_NEEDS_REVISION',
                outlineCouncil: {
                    revisionSubmissionDeadline: {
                        lt: now,
                    },
                },
            },
            include: {
                outlineCouncil: true,
                topic: { select: { title: true } },
                bm01Evaluations: {
                    orderBy: { attemptNo: 'desc' },
                    take: 1,
                },
                tasks: {
                    where: {
                        taskType: 'BM01_RESUBMISSION',
                        status: 'OPEN',
                    },
                },
            },
        });

        const extMap = await getActiveApprovedExtensionsMap({
            registrationIds: candidates.map((c) => c.id),
            milestoneType: 'BM01_REVISION',
            db: tx,
        });

        const overdueRegistrations = candidates.filter((reg) => {
            const latestEval = reg.bm01Evaluations?.[0];
            if (latestEval?.revisionSubmissionId) return false;
            const ext = extMap.get(reg.id);
            if (ext?.approvedDeadline && new Date(ext.approvedDeadline) >= now) {
                return false;
            }
            return true;
        });

        if (overdueRegistrations.length === 0) {
            return {
                terminatedCount: 0,
                affectedRegistrationIds: [],
                notifications: [],
            };
        }

        const regIds = overdueRegistrations.map((r) => r.id);
        const evalIds = overdueRegistrations
            .map((r) => r.bm01Evaluations?.[0]?.id)
            .filter(Boolean);
        const taskIds = overdueRegistrations
            .flatMap((r) => r.tasks?.map((t) => t.id) || [])
            .filter(Boolean);

        await tx.topicRegistration.updateMany({
            where: { id: { in: regIds } },
            data: { status: 'TERMINATED_BM01' },
        });

        if (taskIds.length > 0) {
            await tx.task.updateMany({
                where: { id: { in: taskIds } },
                data: { status: 'OVERDUE' },
            });
        }

        if (evalIds.length > 0) {
            await tx.bM01Evaluation.updateMany({
                where: { id: { in: evalIds } },
                data: {
                    outcome: 'TERMINATED',
                    revisionApprovalStatus: 'REJECTED',
                },
            });
        }

        const notifications = overdueRegistrations
            .filter((reg) => Boolean(reg.studentId))
            .map((reg) => ({
                userId: reg.studentId,
                type: 'TASK_REMINDER',
                title: 'Đề tài bị dừng do quá hạn nộp lại đề cương BM01',
                content: `Đề tài "${reg.topic?.title || 'đề tài tốt nghiệp'}" đã tự động chuyển sang trạng thái TERMINATED_BM01 do quá hạn nộp lại đề cương chỉnh sửa.`,
                referenceUrl: '/student/submissions?work=BM01',
                dedupeKey: `sweep:outline:${reg.id}:TERMINATED_BM01`,
            }));

        return {
            terminatedCount: regIds.length,
            affectedRegistrationIds: regIds,
            notifications,
        };
    });

    if (txResult.notifications.length > 0) {
        await safeNotifyMany(txResult.notifications, 'outlineSweep:TERMINATED_BM01');
    }

    return {
        terminatedCount: txResult.terminatedCount,
        affectedRegistrationIds: txResult.affectedRegistrationIds,
    };
}

module.exports = {
    isResubmissionOverdue,
    runOutlineOverdueSweep,
};

const prisma = require('../config/database');
const { getCouncilRoleLabel, formatDefenseDateVi } = require('./councilNotificationHelper');

const DUE_SOON_MS = 72 * 60 * 60 * 1000;
const OUTLINE_PENDING_STATUSES = ['BM01_SUBMITTED', 'BM01_RESUBMITTED'];
const DEFENSE_GRADING_STATUSES = ['DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE', 'DEFENDED'];

const computeCouncilPriority = (dueAt, now = new Date(), escalateHigh = false) => {
    if (dueAt) {
        const diffMs = new Date(dueAt).getTime() - now.getTime();
        if (!Number.isNaN(diffMs)) {
            if (diffMs < 0) return 'URGENT';
            if (diffMs <= DUE_SOON_MS) return 'HIGH';
        }
    }
    if (escalateHigh) return 'HIGH';
    return 'NORMAL';
};

const buildCouncilDescription = (roleInCouncil, council) => {
    const parts = [`Vai trò: ${getCouncilRoleLabel(roleInCouncil)}`];
    const dateStr = formatDefenseDateVi(council?.defenseDate);
    if (dateStr) {
        parts.push(`Ngày họp: ${dateStr}`);
    }
    if (council?.location && String(council.location).trim()) {
        parts.push(`Phòng: ${String(council.location).trim()}`);
    }
    return parts.join(' • ');
};

/**
 * Tổng hợp các đầu việc cần xử lý thuộc Hội đồng Đề cương và Hội đồng Bảo vệ của giảng viên.
 */
async function buildCouncilAttention({ actor, semesterId, now = new Date(), db = prisma } = {}) {
    if (!actor?.id || !semesterId) {
        return [];
    }

    if (typeof db?.councilMember?.findMany !== 'function') {
        return [];
    }

    const memberships = await db.councilMember.findMany({
        where: {
            lecturerId: actor.id,
            isActive: true,
            council: {
                semesterId,
                isActive: true,
                deletedAt: null,
            },
        },
        include: {
            council: {
                select: {
                    id: true,
                    name: true,
                    councilType: true,
                    location: true,
                    defenseDate: true,
                    scoreBookLocked: true,
                },
            },
        },
    });

    if (!Array.isArray(memberships) || memberships.length === 0) {
        return [];
    }

    const items = [];

    for (const member of memberships) {
        const council = member?.council;
        if (!council || !council.id) continue;

        const description = buildCouncilDescription(member.roleInCouncil, council);

        if (council.councilType === 'OUTLINE_REVIEW') {
            if (typeof db?.topicRegistration?.findMany !== 'function') continue;

            const pendingRegs = await db.topicRegistration.findMany({
                where: {
                    outlineCouncilId: council.id,
                    semesterId,
                    status: { in: OUTLINE_PENDING_STATUSES },
                },
                select: { id: true, status: true },
            });

            const regList = Array.isArray(pendingRegs) ? pendingRegs : [];
            const initialPendingCount = regList.filter((r) => r.status === 'BM01_SUBMITTED').length;
            const resubPendingCount = regList.filter((r) => r.status === 'BM01_RESUBMITTED').length;
            const totalPending = initialPendingCount + resubPendingCount;

            if (totalPending > 0) {
                const title = initialPendingCount === 0 && resubPendingCount > 0
                    ? `Phê duyệt đề cương nộp lại (${resubPendingCount} hồ sơ): ${council.name}`
                    : `Thẩm định đề cương (${totalPending} hồ sơ): ${council.name}`;

                items.push({
                    id: `council-outline-${council.id}`,
                    source: 'OUTLINE_COUNCIL',
                    kind: 'OUTLINE_COUNCIL_REVIEW_PENDING',
                    title,
                    description,
                    semesterId,
                    resourceId: council.id,
                    dueAt: council.defenseDate || null,
                    priority: computeCouncilPriority(council.defenseDate, now, resubPendingCount > 0),
                    isActionable: true,
                    target: '/lecturer/outline-evaluations',
                    allowedAction: 'REVIEW_OUTLINE_COUNCIL',
                });
            }
        } else if (council.councilType === 'DEFENSE_COUNCIL') {
            if (member.isScoringMember === false || council.scoreBookLocked) {
                continue;
            }
            if (typeof db?.topicRegistration?.findMany !== 'function') continue;

            const defenseRegs = await db.topicRegistration.findMany({
                where: {
                    defenseCouncilId: council.id,
                    semesterId,
                    status: { in: DEFENSE_GRADING_STATUSES },
                },
                select: { id: true },
            });

            const regIds = (Array.isArray(defenseRegs) ? defenseRegs : [])
                .map((r) => r.id)
                .filter((id) => Number.isInteger(id));

            if (regIds.length === 0) continue;

            const scoredRows = typeof db?.defenseMemberScore?.findMany === 'function'
                ? await db.defenseMemberScore.findMany({
                    where: {
                        registrationId: { in: regIds },
                        evaluatorId: actor.id,
                        isEffective: true,
                        finalScore: { not: null },
                    },
                    select: { registrationId: true },
                })
                : [];

            const scoredSet = new Set(
                (Array.isArray(scoredRows) ? scoredRows : []).map((row) => row.registrationId)
            );
            const unscoredCount = regIds.filter((id) => !scoredSet.has(id)).length;

            if (unscoredCount > 0) {
                items.push({
                    id: `council-defense-${council.id}`,
                    source: 'DEFENSE_COUNCIL',
                    kind: 'DEFENSE_COUNCIL_GRADING_PENDING',
                    title: `Chấm điểm bảo vệ (${unscoredCount} sinh viên): ${council.name}`,
                    description,
                    semesterId,
                    resourceId: council.id,
                    dueAt: council.defenseDate || null,
                    priority: computeCouncilPriority(council.defenseDate, now, false),
                    isActionable: true,
                    target: '/lecturer/grading',
                    allowedAction: 'GRADE_DEFENSE_COUNCIL',
                });
            }
        }
    }

    return items;
}

module.exports = {
    buildCouncilAttention,
    computeCouncilPriority,
};

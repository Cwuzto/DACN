const crypto = require('crypto');
const prisma = require('../config/database');
const { WorkflowTransitionError } = require('./registrationTransitionService');
const { safeNotifyMany } = require('./notificationService');
const { assertMentorCapacity } = require('../constants/mentorCapacity');

const TRANSFER_SCOPE = 'mentor-transfer-command';

function requireCommandKey(prefix, key) {
    if (!key || typeof key !== 'string' || key.trim().length < 8) {
        throw new WorkflowTransitionError('IDEMPOTENCY_KEY_REQUIRED', 400);
    }
    return `${prefix}:${key.trim()}`;
}

function fingerprint(value) {
    return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function jsonValue(value) {
    return JSON.parse(JSON.stringify(value));
}

const TERMINAL_STATUSES = [
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM04',
    'DEFENSE_FAILED',
    'DROPPED',
    'WITHDRAWN',
    'COMPLETED',
];

async function findReceipt(tx, scope, key, hash) {
    const receipt = await tx.idempotencyRecord.findUnique({
        where: { scope_key: { scope, key } },
    });
    if (!receipt) return null;
    if (receipt.commandHash !== hash) {
        throw new WorkflowTransitionError('IDEMPOTENCY_KEY_REUSED', 409);
    }
    return { ...receipt.response, idempotent: true };
}

async function saveReceipt(tx, { scope, key, hash, registrationId, response }) {
    await tx.idempotencyRecord.create({
        data: {
            scope,
            key,
            commandHash: hash,
            registrationId,
            response: jsonValue(response),
        },
    });
}

/**
 * Thực hiện chuyển giao GVHD hướng dẫn cho một đề tài đang thực hiện
 */
async function transferMentor(input, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const key = requireCommandKey('mentor-transfer', input.idempotencyKey);
    const commandHash = fingerprint({
        registrationId: input.registrationId,
        newMentorId: input.newMentorId,
        reason: input.reason,
        actorId: input.actorId,
    });

    let postCommitMeta = null;
    const response = await db.$transaction(async (tx) => {
        const retry = await findReceipt(tx, TRANSFER_SCOPE, key, commandHash);
        if (retry) return retry;

        const registration = await tx.topicRegistration.findUnique({
            where: { id: input.registrationId },
            include: {
                topic: true,
                student: { select: { id: true, fullName: true, code: true } },
                bm04Evaluation: true,
            },
        });
        if (!registration) throw new WorkflowTransitionError('REGISTRATION_NOT_FOUND', 404);

        if (TERMINAL_STATUSES.includes(registration.status)) {
            throw new WorkflowTransitionError('CANNOT_TRANSFER_TERMINAL_REGISTRATION', 409);
        }

        // BM04 đã ký khóa thì không được chuyển GVHD nữa
        if (registration.bm04Evaluation && registration.bm04Evaluation.isLocked) {
            throw new WorkflowTransitionError('BM04_ALREADY_LOCKED_CANNOT_TRANSFER', 409);
        }

        const newMentorId = parseInt(input.newMentorId, 10);
        if (!Number.isInteger(newMentorId) || newMentorId <= 0) {
            throw new WorkflowTransitionError('INVALID_NEW_MENTOR_ID', 400);
        }

        const previousMentorId = registration.topic.mentorId;
        if (newMentorId === previousMentorId) {
            throw new WorkflowTransitionError('NEW_MENTOR_SAME_AS_CURRENT', 400);
        }

        const newMentor = await tx.user.findUnique({
            where: { id: newMentorId },
            select: { id: true, fullName: true, role: true, isActive: true },
        });
        if (!newMentor || newMentor.role !== 'LECTURER' || !newMentor.isActive) {
            throw new WorkflowTransitionError('INVALID_NEW_MENTOR_USER', 400);
        }

        if (!input.reason || !String(input.reason).trim()) {
            throw new WorkflowTransitionError('TRANSFER_REASON_REQUIRED', 400);
        }

        // Kiểm tra xung đột INV-11: GVHD mới không được là thành viên Hội đồng của SV này
        const councilIds = [
            registration.outlineCouncilId,
            registration.defenseCouncilId,
            registration.councilId,
        ].filter(Boolean);
        if (councilIds.length > 0 && tx.councilMember?.findFirst) {
            const conflictMember = await tx.councilMember.findFirst({
                where: {
                    councilId: { in: councilIds },
                    lecturerId: newMentorId,
                    isActive: true,
                },
                select: { id: true, councilId: true },
            });
            if (conflictMember) {
                throw new WorkflowTransitionError(
                    'NEW_MENTOR_COUNCIL_CONFLICT_INV11',
                    409,
                    'Vi phạm nguyên tắc INV-11: Giảng viên hướng dẫn mới đang là thành viên Hội đồng đánh giá của sinh viên này.',
                );
            }
        }

        // Kiểm tra Quota của GVHD mới trong học kỳ này qua helper chuẩn assertMentorCapacity
        try {
            await assertMentorCapacity(newMentorId, registration.semesterId, {
                db: tx,
                excludeStudentId: registration.studentId,
            });
        } catch (err) {
            if (err?.code === 'MENTOR_CAPACITY_EXCEEDED') {
                throw new WorkflowTransitionError('NEW_MENTOR_QUOTA_EXCEEDED', 409, err.message);
            }
            throw err;
        }

        // Tạo bản ghi MentorTransfer
        const transferRecord = await tx.mentorTransfer.create({
            data: {
                registrationId: registration.id,
                previousMentorId,
                newMentorId,
                reason: String(input.reason).trim(),
                effectiveAt: now,
                approvedById: input.actorId,
                idempotencyKey: key,
            },
        });

        // Cập nhật mentorId trên Topic
        await tx.topic.update({
            where: { id: registration.topicId },
            data: { mentorId: newMentorId },
        });

        const response = {
            transferId: transferRecord.id,
            registrationId: registration.id,
            previousMentorId,
            newMentorId,
            effectiveAt: transferRecord.effectiveAt,
        };

        await saveReceipt(tx, {
            scope: TRANSFER_SCOPE,
            key,
            hash: commandHash,
            registrationId: registration.id,
            response,
        });

        postCommitMeta = {
            transferId: transferRecord.id,
            registrationId: registration.id,
            studentId: registration.studentId || registration.student?.id,
            studentLabel: registration.student?.fullName || registration.student?.code || 'Sinh viên',
            topicTitle: registration.topic?.title || '',
            previousMentorId,
            newMentorId,
            newMentorName: newMentor.fullName,
            reason: String(input.reason).trim(),
        };

        return response;
    });

    if (postCommitMeta) {
        const {
            transferId,
            studentId,
            studentLabel,
            topicTitle,
            previousMentorId: prevId,
            newMentorId: nextId,
            newMentorName,
            reason,
        } = postCommitMeta;
        const rows = [];
        if (studentId) {
            rows.push({
                userId: studentId,
                title: 'Thay đổi Giảng viên hướng dẫn đồ án',
                content: `Đề tài "${topicTitle}" của bạn đã được chuyển sang giảng viên hướng dẫn mới: ${newMentorName}. Lý do: ${reason}.`,
                type: 'REGISTRATION',
                referenceUrl: '/student/topics',
                dedupeKey: `mentor-transfer:${transferId}:stu:${studentId}`,
            });
        }
        if (prevId) {
            rows.push({
                userId: prevId,
                title: 'Chuyển giao sinh viên hướng dẫn',
                content: `Sinh viên ${studentLabel} (đề tài "${topicTitle}") đã được chuyển sang GVHD ${newMentorName}. Lý do: ${reason}.`,
                type: 'REGISTRATION',
                referenceUrl: '/lecturer/students',
                dedupeKey: `mentor-transfer:${transferId}:prev:${prevId}`,
            });
        }
        if (nextId) {
            rows.push({
                userId: nextId,
                title: 'Được phân công tiếp nhận sinh viên hướng dẫn',
                content: `Bạn được điều chuyển hướng dẫn sinh viên ${studentLabel} với đề tài "${topicTitle}". Lý do: ${reason}.`,
                type: 'REGISTRATION',
                referenceUrl: '/lecturer/students',
                dedupeKey: `mentor-transfer:${transferId}:next:${nextId}`,
            });
        }
        if (rows.length > 0) {
            await safeNotifyMany(rows, 'transferMentor');
        }
    }

    return response;
}

async function getMentorTransferHistory(registrationId, options = {}) {
    const db = options.db || prisma;
    const regId = parseInt(registrationId, 10);
    if (!Number.isInteger(regId) || regId <= 0) {
        throw new WorkflowTransitionError('INVALID_REGISTRATION_ID', 400);
    }

    return db.mentorTransfer.findMany({
        where: { registrationId: regId },
        include: {
            previousMentor: { select: { id: true, fullName: true, code: true, email: true } },
            newMentor: { select: { id: true, fullName: true, code: true, email: true } },
            approvedBy: { select: { id: true, fullName: true, code: true, email: true } },
        },
        orderBy: { effectiveAt: 'desc' },
    });
}

module.exports = {
    TRANSFER_SCOPE,
    transferMentor,
    getMentorTransferHistory,
};

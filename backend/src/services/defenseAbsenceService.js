const prisma = require('../config/database');
const {
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
} = require('../utils/errors');
const { auditLog } = require('./auditLogService');
const { safeNotify, safeNotifyMany } = require('./notificationService');
const { isSafeAttachmentUrl } = require('../utils/urlValidator');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const { validateAcademicScope } = require('./academicScopeService');
const { isResultPublished } = require('./defenseResultPublicationService');

const ELIGIBLE_ABSENCE_STATUSES = Object.freeze([
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_FAILED',
]);

const ABSENCE_INCLUDE = {
    semester: { select: { id: true, code: true, name: true } },
    student: { select: { id: true, fullName: true, code: true, email: true } },
    reviewedBy: { select: { id: true, fullName: true, code: true } },
    originalCouncil: { select: { id: true, name: true, location: true, defenseDate: true } },
    supplementaryCouncil: { select: { id: true, name: true, location: true, defenseDate: true } },
    registration: {
        select: {
            id: true,
            status: true,
            defenseCouncilId: true,
            topic: {
                select: {
                    id: true,
                    title: true,
                    mentorId: true,
                    mentor: { select: { id: true, fullName: true, code: true } },
                },
            },
        },
    },
};

async function createAbsenceRequest({ registrationId, reason, evidenceUrl, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const regId = parseInt(registrationId, 10);
    if (!Number.isInteger(regId) || regId <= 0) {
        throw new BadRequestError('INVALID_REGISTRATION_ID');
    }

    const trimmedReason = String(reason || '').trim();
    if (trimmedReason.length < 15) {
        throw new BadRequestError('Lý do xin vắng bảo vệ có phép phải chi tiết ít nhất 15 ký tự.');
    }

    let normalizedEvidenceUrl = null;
    if (evidenceUrl && String(evidenceUrl).trim()) {
        const candidate = String(evidenceUrl).trim();
        if (!isSafeAttachmentUrl(candidate)) {
            throw new BadRequestError('Đường dẫn minh chứng không hợp lệ.');
        }
        normalizedEvidenceUrl = candidate;
    }

    const registration = await db.topicRegistration.findUnique({
        where: { id: regId },
        include: {
            student: { select: { id: true, fullName: true, code: true } },
            topic: { select: { id: true, title: true, mentorId: true } },
            defenseResult: { select: { id: true, attendanceStatus: true } },
        },
    });
    if (!registration) {
        throw new NotFoundError('Không tìm thấy hồ sơ đăng ký.');
    }
    if (registration.studentId !== actor.id) {
        throw new ForbiddenError('Bạn chỉ có thể nộp đơn cho hồ sơ của chính mình.');
    }
    if (!ELIGIBLE_ABSENCE_STATUSES.includes(registration.status)) {
        throw new ConflictError('Hồ sơ chưa ở giai đoạn bảo vệ để nộp đơn xin vắng có phép.');
    }
    if (registration.status === 'DEFENSE_FAILED' && registration.defenseResult?.attendanceStatus !== 'ABSENT') {
        throw new ConflictError('Không thể xin vắng có phép cho hồ sơ đã có kết quả chấm điểm không đạt.');
    }

    const existingOpen = await db.defenseAbsenceRequest.findFirst({
        where: {
            registrationId: regId,
            status: { in: ['PENDING', 'APPROVED_EXCUSED'] },
        },
    });
    if (existingOpen) {
        throw new ConflictError('Đang có đơn xin vắng bảo vệ có phép đang xử lý cho hồ sơ này.');
    }

    const created = await db.defenseAbsenceRequest.create({
        data: {
            registrationId: regId,
            semesterId: registration.semesterId,
            studentId: registration.studentId,
            originalCouncilId: registration.defenseCouncilId || registration.councilId || null,
            reason: trimmedReason,
            evidenceUrl: normalizedEvidenceUrl,
            status: 'PENDING',
        },
        include: ABSENCE_INCLUDE,
    });

    await auditLog(
        actor.id,
        'DEFENSE_ABSENCE_REQUEST_CREATE',
        'DefenseAbsenceRequest',
        created.id,
        { registrationId: regId, originalCouncilId: created.originalCouncilId },
        req?.ip || null,
    );

    if (registration.topic?.mentorId) {
        await safeNotify(
            {
                userId: registration.topic.mentorId,
                title: 'Sinh viên gửi đơn xin vắng bảo vệ có phép',
                content: `Sinh viên ${registration.student?.fullName || ''} đã nộp đơn xin vắng bảo vệ có phép cho đề tài "${registration.topic?.title || ''}".`,
                type: 'DEFENSE',
                referenceUrl: '/lecturer/students',
                dedupeKey: `defense-absence-create:${created.id}:mentor:${registration.topic.mentorId}`,
            },
            'createAbsenceRequest',
        );
    }

    return created;
}

async function listAbsenceRequests(filters = {}, actor, options = {}) {
    const db = options.db || prisma;
    const { semesterId, status, registrationId, search } = filters;

    const where = {};
    if (semesterId) where.semesterId = parseInt(semesterId, 10);
    if (status && status !== 'ALL') where.status = status;
    if (registrationId) where.registrationId = parseInt(registrationId, 10);

    const canViewAll = hasAnyCapability(actor, [
        PERMISSIONS.DEFENSE_ABSENCE_MANAGE,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.VIEW_ALL_TOPICS,
    ]);

    if (!canViewAll) {
        if (actor.role === 'STUDENT') {
            where.studentId = actor.id;
        } else if (actor.role === 'LECTURER') {
            where.registration = { topic: { mentorId: actor.id } };
        } else {
            return {
                items: [],
                summary: { pending: 0, approvedExcused: 0, rescheduled: 0, rejected: 0 },
            };
        }
    }

    if (search && String(search).trim()) {
        const keyword = String(search).trim();
        where.OR = [
            { reason: { contains: keyword, mode: 'insensitive' } },
            { student: { fullName: { contains: keyword, mode: 'insensitive' } } },
            { student: { code: { contains: keyword, mode: 'insensitive' } } },
            { registration: { topic: { title: { contains: keyword, mode: 'insensitive' } } } },
        ];
    }

    const items = await db.defenseAbsenceRequest.findMany({
        where,
        include: ABSENCE_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
    });

    const summary = items.reduce(
        (acc, item) => {
            if (item.status === 'PENDING') acc.pending += 1;
            else if (item.status === 'APPROVED_EXCUSED') acc.approvedExcused += 1;
            else if (item.status === 'RESCHEDULED') acc.rescheduled += 1;
            else if (item.status === 'REJECTED') acc.rejected += 1;
            return acc;
        },
        { pending: 0, approvedExcused: 0, rescheduled: 0, rejected: 0 },
    );

    return { items, summary };
}

async function approveExcusedAbsence({ id, reviewNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const absId = parseInt(id, 10);

    const existing = await db.defenseAbsenceRequest.findUnique({
        where: { id: absId },
        include: {
            registration: {
                include: {
                    topic: { select: { id: true, title: true, mentorId: true } },
                    student: { select: { id: true, fullName: true } },
                    defenseResult: true,
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin vắng bảo vệ.');
    if (existing.status !== 'PENDING') {
        throw new ConflictError('Chỉ có thể duyệt đơn xin vắng đang ở trạng thái chờ xử lý.');
    }

    const trimmedNote = String(reviewNote || '').trim() || 'Chấp nhận vắng bảo vệ có phép, chờ xếp hội đồng bổ sung.';

    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.DEFENSE_ABSENCE_MANAGE,
            now,
        });
    }

    if (await isResultPublished(db, existing.registrationId)) {
        throw new ConflictError('Không thể duyệt vắng mặt có phép cho hồ sơ đã công bố kết quả bảo vệ chính thức.');
    }

    const updated = await db.$transaction(async (tx) => {
        if (existing.registration.defenseResult) {
            await tx.defenseResult.update({
                where: { registrationId: existing.registrationId },
                data: {
                    attendanceStatus: 'EXCUSED',
                    scoreLocked: false,
                },
            });
        } else {
            await tx.defenseResult.create({
                data: {
                    registrationId: existing.registrationId,
                    attendanceStatus: 'EXCUSED',
                    evaluatorId: actor.id,
                    scoreLocked: false,
                },
            });
        }

        if (['AWAITING_SCORES', 'AWAITING_FINAL_APPROVAL', 'DEFENSE_FAILED'].includes(existing.registration.status)) {
            await tx.topicRegistration.update({
                where: { id: existing.registrationId },
                data: { status: 'DEFENSE_ELIGIBLE' },
            });
        }

        return tx.defenseAbsenceRequest.update({
            where: { id: absId },
            data: {
                status: 'APPROVED_EXCUSED',
                reviewedById: actor.id,
                reviewedAt: now,
                reviewNote: trimmedNote,
            },
            include: ABSENCE_INCLUDE,
        });
    });

    await auditLog(
        actor.id,
        'DEFENSE_ABSENCE_APPROVE_EXCUSED',
        'DefenseAbsenceRequest',
        absId,
        { previousStatus: existing.status, status: 'APPROVED_EXCUSED', attendanceStatus: 'EXCUSED', reviewNote: trimmedNote },
        req?.ip || null,
    );

    const recipients = [
        {
            userId: existing.studentId,
            title: 'Đơn xin vắng bảo vệ có phép đã được chấp nhận',
            content: `Đơn xin vắng bảo vệ cho đề tài "${existing.registration.topic?.title || ''}" đã được duyệt (EXCUSED). Bạn sẽ được xếp vào hội đồng bảo vệ bổ sung.`,
            type: 'DEFENSE',
            referenceUrl: '/student/grades',
            dedupeKey: `defense-absence-approve:${absId}:stu:${existing.studentId}`,
        },
    ];
    if (existing.registration.topic?.mentorId) {
        recipients.push({
            userId: existing.registration.topic.mentorId,
            title: 'Sinh viên được duyệt vắng bảo vệ có phép',
            content: `Sinh viên ${existing.registration.student?.fullName || ''} đã được duyệt vắng bảo vệ có phép.`,
            type: 'DEFENSE',
            referenceUrl: '/lecturer/students',
            dedupeKey: `defense-absence-approve:${absId}:mentor:${existing.registration.topic.mentorId}`,
        });
    }
    await safeNotifyMany(recipients, 'approveExcusedAbsence');

    return updated;
}

async function rejectAbsenceRequest({ id, reviewNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const absId = parseInt(id, 10);

    const trimmedNote = String(reviewNote || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập lý do từ chối (tối thiểu 5 ký tự).');
    }

    const existing = await db.defenseAbsenceRequest.findUnique({ where: { id: absId } });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin vắng bảo vệ.');
    if (existing.status !== 'PENDING') {
        throw new ConflictError('Chỉ có thể từ chối đơn đang chờ xử lý.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.DEFENSE_ABSENCE_MANAGE,
            now,
        });
    }

    const updated = await db.defenseAbsenceRequest.update({
        where: { id: absId },
        data: {
            status: 'REJECTED',
            reviewedById: actor.id,
            reviewedAt: now,
            reviewNote: trimmedNote,
        },
        include: ABSENCE_INCLUDE,
    });

    await auditLog(
        actor.id,
        'DEFENSE_ABSENCE_REJECT',
        'DefenseAbsenceRequest',
        absId,
        { previousStatus: existing.status, status: 'REJECTED', reviewNote: trimmedNote },
        req?.ip || null,
    );

    await safeNotify(
        {
            userId: existing.studentId,
            title: 'Đơn xin vắng bảo vệ có phép bị từ chối',
            content: `Đơn xin vắng bảo vệ có phép không được chấp thuận. Lý do: ${trimmedNote}`,
            type: 'DEFENSE',
            referenceUrl: '/student/grades',
            dedupeKey: `defense-absence-reject:${absId}:stu:${existing.studentId}`,
        },
        'rejectAbsenceRequest',
    );

    return updated;
}

async function assignSupplementaryCouncil({ id, supplementaryCouncilId, reviewNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const absId = parseInt(id, 10);
    const councilIdInt = parseInt(supplementaryCouncilId, 10);

    if (!Number.isInteger(councilIdInt) || councilIdInt <= 0) {
        throw new BadRequestError('supplementaryCouncilId phải là số nguyên dương.');
    }

    const existing = await db.defenseAbsenceRequest.findUnique({
        where: { id: absId },
        include: {
            registration: {
                include: {
                    topic: { select: { id: true, title: true, mentorId: true } },
                    student: { select: { id: true, fullName: true } },
                    defenseResult: true,
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin vắng bảo vệ.');
    if (existing.status !== 'APPROVED_EXCUSED') {
        throw new ConflictError('Chỉ có thể xếp hội đồng bổ sung cho sinh viên đã được duyệt vắng có phép.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.DEFENSE_ABSENCE_MANAGE,
            now,
        });
    }

    const council = await db.council.findUnique({
        where: { id: councilIdInt },
        select: {
            id: true,
            name: true,
            semesterId: true,
            councilType: true,
            defenseDate: true,
            location: true,
            members: {
                where: { isActive: true },
                select: { lecturerId: true },
            },
        },
    });
    if (!council) throw new NotFoundError('Không tìm thấy hội đồng bảo vệ bổ sung.');
    if (council.councilType !== 'DEFENSE_COUNCIL') {
        throw new BadRequestError('Hội đồng được chọn phải là Hội đồng bảo vệ (DEFENSE_COUNCIL).');
    }
    if (council.semesterId !== existing.semesterId) {
        throw new BadRequestError('Hội đồng bảo vệ bổ sung phải thuộc cùng đợt đồ án với sinh viên.');
    }

    const mentorId = existing.registration?.topic?.mentorId;
    if (mentorId && (council.members || []).some((m) => m.lecturerId === mentorId)) {
        throw new ConflictError('Vi phạm nguyên tắc INV-11: Giảng viên hướng dẫn của sinh viên đang là thành viên của hội đồng bảo vệ bổ sung này.');
    }

    const trimmedNote = String(reviewNote || '').trim() || `Đã xếp lịch bảo vệ bổ sung tại ${council.name}.`;

    const updated = await db.$transaction(async (tx) => {
        await tx.topicRegistration.update({
            where: { id: existing.registrationId },
            data: {
                defenseCouncilId: council.id,
                status: 'DEFENSE_ELIGIBLE',
            },
        });

        if (existing.registration.defenseResult) {
            await tx.defenseResult.update({
                where: { registrationId: existing.registrationId },
                data: {
                    attendanceStatus: 'PRESENT',
                    scoreLocked: false,
                },
            });
        }

        if (tx.defenseMemberScore?.updateMany) {
            await tx.defenseMemberScore.updateMany({
                where: { registrationId: existing.registrationId, isEffective: true },
                data: {
                    isEffective: false,
                    supersededReason: `Chuyển sang hội đồng bảo vệ bổ sung (${council.name}) do vắng có phép`,
                },
            });
        }

        return tx.defenseAbsenceRequest.update({
            where: { id: absId },
            data: {
                status: 'RESCHEDULED',
                supplementaryCouncilId: council.id,
                rescheduledAt: now,
                reviewedById: actor.id,
                reviewNote: trimmedNote,
            },
            include: ABSENCE_INCLUDE,
        });
    });

    await auditLog(
        actor.id,
        'DEFENSE_ABSENCE_ASSIGN_SUPPLEMENTARY',
        'DefenseAbsenceRequest',
        absId,
        { previousStatus: existing.status, originalCouncilId: existing.originalCouncilId, status: 'RESCHEDULED', supplementaryCouncilId: council.id, reviewNote: trimmedNote },
        req?.ip || null,
    );

    const recipients = [
        {
            userId: existing.studentId,
            title: 'Đã xếp lịch hội đồng bảo vệ bổ sung',
            content: `Bạn đã được phân công bảo vệ bổ sung tại hội đồng "${council.name}"${council.location ? ` (Phòng ${council.location})` : ''}.`,
            type: 'DEFENSE',
            referenceUrl: '/student/grades',
            dedupeKey: `defense-absence-reschedule:${absId}:stu:${existing.studentId}`,
        },
    ];
    if (existing.registration.topic?.mentorId) {
        recipients.push({
            userId: existing.registration.topic.mentorId,
            title: 'Sinh viên được xếp hội đồng bảo vệ bổ sung',
            content: `Sinh viên ${existing.registration.student?.fullName || ''} đã được chuyển sang hội đồng bảo vệ bổ sung "${council.name}".`,
            type: 'DEFENSE',
            referenceUrl: '/lecturer/students',
            dedupeKey: `defense-absence-reschedule:${absId}:mentor:${existing.registration.topic.mentorId}`,
        });
    }
    await safeNotifyMany(recipients, 'assignSupplementaryCouncil');

    return updated;
}

module.exports = {
    ELIGIBLE_ABSENCE_STATUSES,
    createAbsenceRequest,
    listAbsenceRequests,
    approveExcusedAbsence,
    rejectAbsenceRequest,
    assignSupplementaryCouncil,
};


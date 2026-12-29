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

const MILESTONE_TYPES = Object.freeze([
    'BM01_OUTLINE',
    'BM01_REVISION',
    'BM02_SUBMISSION',
    'BM04_SUBMISSION',
]);

const MILESTONE_LABELS = Object.freeze({
    BM01_OUTLINE: 'Nộp Đề cương chi tiết (BM01)',
    BM01_REVISION: 'Nộp lại Đề cương chỉnh sửa (BM01)',
    BM02_SUBMISSION: 'Nộp Phiếu giao đề tài (BM02)',
    BM04_SUBMISSION: 'Nộp Báo cáo & Hồ sơ bảo vệ (BM04)',
});

const TERMINAL_STATUSES = Object.freeze([
    'REJECTED',
    'DROPPED',
    'WITHDRAWN',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM04',
    'DEFENSE_FAILED',
    'COMPLETED',
]);

const MAX_EXTENSION_DAYS = 60;

function resolveOriginalDeadline(registration, milestoneType) {
    if (!registration) return null;
    if (milestoneType === 'BM01_OUTLINE') {
        return registration.semester?.outlineSubmissionDeadline || null;
    }
    if (milestoneType === 'BM01_REVISION') {
        return registration.outlineCouncil?.revisionSubmissionDeadline || null;
    }
    if (milestoneType === 'BM02_SUBMISSION') {
        return registration.currentBM02Submission?.revisionDeadlineAt || registration.semester?.midtermReportDate || null;
    }
    if (milestoneType === 'BM04_SUBMISSION') {
        return registration.bm04Evaluation?.reviewDeadlineAt || registration.semester?.defenseDate || null;
    }
    return null;
}

async function getEffectiveDeadline({ registrationId, milestoneType, defaultDeadline = null, db = prisma }) {
    const regId = parseInt(registrationId, 10);
    if (!Number.isInteger(regId) || regId <= 0 || !MILESTONE_TYPES.includes(milestoneType)) {
        return { effectiveDeadline: defaultDeadline ? new Date(defaultDeadline) : null, extension: null };
    }

    const latestApproved = await db.individualDeadlineExtension.findFirst({
        where: {
            registrationId: regId,
            milestoneType,
            status: 'APPROVED',
            approvedDeadline: { not: null },
        },
        orderBy: { approvedDeadline: 'desc' },
    });

    const baseDate = defaultDeadline ? new Date(defaultDeadline) : null;
    if (latestApproved?.approvedDeadline) {
        const extDate = new Date(latestApproved.approvedDeadline);
        if (!baseDate || extDate.getTime() > baseDate.getTime()) {
            return { effectiveDeadline: extDate, extension: latestApproved };
        }
    }

    return { effectiveDeadline: baseDate, extension: null };
}

async function getActiveApprovedExtensionsMap({ registrationIds = [], milestoneType, db = prisma }) {
    const ids = Array.from(new Set(registrationIds.map((id) => parseInt(id, 10)).filter((id) => Number.isInteger(id) && id > 0)));
    if (ids.length === 0 || !MILESTONE_TYPES.includes(milestoneType)) {
        return new Map();
    }

    const rows = await db.individualDeadlineExtension.findMany({
        where: {
            registrationId: { in: ids },
            milestoneType,
            status: 'APPROVED',
            approvedDeadline: { not: null },
        },
        orderBy: { approvedDeadline: 'desc' },
    });

    const map = new Map();
    for (const row of rows) {
        if (!map.has(row.registrationId)) {
            map.set(row.registrationId, row);
        }
    }
    return map;
}

async function createDeadlineExtension({
    registrationId,
    milestoneType,
    requestedDeadline,
    reason,
    evidenceUrl,
    directApprove = false,
    reviewNote,
    actor,
    req = null,
}, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const regId = parseInt(registrationId, 10);

    if (!Number.isInteger(regId) || regId <= 0) {
        throw new BadRequestError('INVALID_REGISTRATION_ID');
    }
    if (!MILESTONE_TYPES.includes(milestoneType)) {
        throw new BadRequestError('INVALID_MILESTONE_TYPE');
    }

    const parsedDeadline = new Date(requestedDeadline);
    if (Number.isNaN(parsedDeadline.getTime()) || parsedDeadline.getTime() <= now.getTime()) {
        throw new BadRequestError('Hạn mới phải lớn hơn thời điểm hiện tại.');
    }

    const trimmedReason = String(reason || '').trim();
    if (trimmedReason.length < 10) {
        throw new BadRequestError('Lý do xin gia hạn phải có ít nhất 10 ký tự.');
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
            semester: {
                select: {
                    id: true,
                    code: true,
                    name: true,
                    outlineSubmissionDeadline: true,
                    midtermReportDate: true,
                    defenseDate: true,
                },
            },
            outlineCouncil: { select: { id: true, revisionSubmissionDeadline: true } },
            currentBM02Submission: { select: { id: true, revisionDeadlineAt: true } },
            bm04Evaluation: { select: { id: true, reviewDeadlineAt: true } },
            student: { select: { id: true, fullName: true, code: true } },
            topic: {
                select: {
                    id: true,
                    title: true,
                    mentorId: true,
                    mentor: { select: { id: true, fullName: true } },
                },
            },
        },
    });

    if (!registration) {
        throw new NotFoundError('Không tìm thấy hồ sơ đăng ký đề tài.');
    }
    if (TERMINAL_STATUSES.includes(registration.status)) {
        throw new ConflictError('Không thể gia hạn hạn nộp cho hồ sơ đã kết thúc.');
    }

    const canManage = hasAnyCapability(actor, [PERMISSIONS.DEADLINE_EXTENSION_MANAGE]);
    const isDirectApprove = Boolean(directApprove);

    if (isDirectApprove && !canManage) {
        throw new ForbiddenError('Bạn không có quyền cấp gia hạn trực tiếp.');
    }
    if (isDirectApprove && actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: regId,
            capabilityCode: PERMISSIONS.DEADLINE_EXTENSION_MANAGE,
            now,
        });
    }
    if (!isDirectApprove && registration.studentId !== actor.id) {
        throw new ForbiddenError('Bạn chỉ có thể gửi đơn gia hạn cho hồ sơ của chính mình.');
    }

    const originalDeadline = resolveOriginalDeadline(registration, milestoneType);
    const maxAnchorMs = Math.max(
        now.getTime(),
        originalDeadline ? new Date(originalDeadline).getTime() : now.getTime(),
    );
    const maxAllowedMs = maxAnchorMs + MAX_EXTENSION_DAYS * 24 * 60 * 60 * 1000;
    if (parsedDeadline.getTime() > maxAllowedMs) {
        throw new BadRequestError(`Thời gian gia hạn tối đa là ${MAX_EXTENSION_DAYS} ngày kể từ hạn gốc.`);
    }

    if (!isDirectApprove) {
        const existingPending = await db.individualDeadlineExtension.findFirst({
            where: {
                registrationId: regId,
                milestoneType,
                status: 'PENDING',
            },
        });
        if (existingPending) {
            throw new ConflictError('Đang có đơn xin gia hạn chờ duyệt cho mốc học vụ này.');
        }
    }

    const created = await db.individualDeadlineExtension.create({
        data: {
            registrationId: regId,
            semesterId: registration.semesterId,
            milestoneType,
            originalDeadline: originalDeadline ? new Date(originalDeadline) : null,
            requestedDeadline: parsedDeadline,
            approvedDeadline: isDirectApprove ? parsedDeadline : null,
            reason: trimmedReason,
            evidenceUrl: normalizedEvidenceUrl,
            status: isDirectApprove ? 'APPROVED' : 'PENDING',
            requestedById: actor.id,
            reviewedById: isDirectApprove ? actor.id : null,
            reviewedAt: isDirectApprove ? now : null,
            reviewNote: isDirectApprove ? (String(reviewNote || '').trim() || 'Cấp gia hạn trực tiếp bởi Ban Đào tạo') : null,
        },
        include: {
            requestedBy: { select: { id: true, fullName: true, code: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true, code: true } },
            registration: {
                select: {
                    id: true,
                    status: true,
                    student: { select: { id: true, fullName: true, code: true } },
                    topic: { select: { id: true, title: true, mentorId: true } },
                },
            },
        },
    });

    await auditLog(
        actor.id,
        isDirectApprove ? 'DEADLINE_EXTENSION_DIRECT_GRANT' : 'DEADLINE_EXTENSION_REQUEST',
        'IndividualDeadlineExtension',
        created.id,
        null,
        {
            registrationId: regId,
            milestoneType,
            requestedDeadline: parsedDeadline.toISOString(),
            status: created.status,
        },
        req,
    );

    const milestoneLabel = MILESTONE_LABELS[milestoneType] || milestoneType;
    if (isDirectApprove) {
        const recipients = [
            {
                userId: registration.studentId,
                title: 'Được cấp gia hạn hạn nộp cá nhân',
                content: `Hồ sơ "${registration.topic?.title || ''}" được gia hạn mốc ${milestoneLabel} đến ${parsedDeadline.toLocaleString('vi-VN')}.`,
                type: 'DEADLINE',
                referenceUrl: '/student/submissions',
                dedupeKey: `deadline-ext-direct:${created.id}:stu:${registration.studentId}`,
            },
        ];
        if (registration.topic?.mentorId) {
            recipients.push({
                userId: registration.topic.mentorId,
                title: 'Sinh viên được gia hạn hạn nộp cá nhân',
                content: `Sinh viên ${registration.student?.fullName || ''} được gia hạn mốc ${milestoneLabel} đến ${parsedDeadline.toLocaleString('vi-VN')}.`,
                type: 'DEADLINE',
                referenceUrl: '/lecturer/students',
                dedupeKey: `deadline-ext-direct:${created.id}:mentor:${registration.topic.mentorId}`,
            });
        }
        await safeNotifyMany(recipients, 'deadlineExtensionDirectGrant');
    } else if (registration.topic?.mentorId) {
        await safeNotify(
            {
                userId: registration.topic.mentorId,
                title: 'Sinh viên gửi đơn xin gia hạn hạn nộp',
                content: `Sinh viên ${registration.student?.fullName || ''} xin gia hạn mốc ${milestoneLabel}. Lý do: ${trimmedReason}`,
                type: 'DEADLINE',
                referenceUrl: '/lecturer/students',
                dedupeKey: `deadline-ext-req:${created.id}:mentor:${registration.topic.mentorId}`,
            },
            'deadlineExtensionRequest',
        );
    }

    return created;
}

async function listDeadlineExtensions(filters = {}, actor, options = {}) {
    const db = options.db || prisma;
    const {
        semesterId,
        status,
        milestoneType,
        registrationId,
        search,
    } = filters;

    const where = {};
    if (semesterId) where.semesterId = parseInt(semesterId, 10);
    if (status && status !== 'ALL') where.status = status;
    if (milestoneType && milestoneType !== 'ALL') where.milestoneType = milestoneType;
    if (registrationId) where.registrationId = parseInt(registrationId, 10);

    const canManageOrOversight = hasAnyCapability(actor, [
        PERMISSIONS.DEADLINE_EXTENSION_MANAGE,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.VIEW_ALL_TOPICS,
    ]);

    if (!canManageOrOversight) {
        if (actor.role === 'STUDENT') {
            where.registration = { studentId: actor.id };
        } else if (actor.role === 'LECTURER') {
            where.registration = { topic: { mentorId: actor.id } };
        } else {
            return { items: [], summary: { pending: 0, approved: 0, rejectedOrRevoked: 0 } };
        }
    }

    if (search && String(search).trim()) {
        const keyword = String(search).trim();
        where.OR = [
            { reason: { contains: keyword, mode: 'insensitive' } },
            { registration: { student: { fullName: { contains: keyword, mode: 'insensitive' } } } },
            { registration: { student: { code: { contains: keyword, mode: 'insensitive' } } } },
            { registration: { topic: { title: { contains: keyword, mode: 'insensitive' } } } },
        ];
    }

    const items = await db.individualDeadlineExtension.findMany({
        where,
        include: {
            semester: { select: { id: true, code: true, name: true } },
            requestedBy: { select: { id: true, fullName: true, code: true, role: true } },
            reviewedBy: { select: { id: true, fullName: true, code: true } },
            registration: {
                select: {
                    id: true,
                    status: true,
                    student: { select: { id: true, fullName: true, code: true, email: true } },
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
        },
        orderBy: [{ createdAt: 'desc' }],
    });

    const summary = items.reduce(
        (acc, item) => {
            if (item.status === 'PENDING') acc.pending += 1;
            else if (item.status === 'APPROVED') acc.approved += 1;
            else acc.rejectedOrRevoked += 1;
            return acc;
        },
        { pending: 0, approved: 0, rejectedOrRevoked: 0 },
    );

    return { items, summary };
}

async function approveDeadlineExtension({ id, approvedDeadline, reviewNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const extId = parseInt(id, 10);

    const existing = await db.individualDeadlineExtension.findUnique({
        where: { id: extId },
        include: {
            registration: {
                include: {
                    student: { select: { id: true, fullName: true } },
                    topic: { select: { id: true, title: true, mentorId: true } },
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin gia hạn.');
    if (existing.status !== 'PENDING') {
        throw new ConflictError('Chỉ có thể duyệt đơn gia hạn đang ở trạng thái chờ duyệt.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.DEADLINE_EXTENSION_MANAGE,
            now,
        });
    }

    const finalDeadline = approvedDeadline ? new Date(approvedDeadline) : new Date(existing.requestedDeadline);
    if (Number.isNaN(finalDeadline.getTime()) || finalDeadline.getTime() <= now.getTime()) {
        throw new BadRequestError('Hạn được duyệt phải lớn hơn thời điểm hiện tại.');
    }

    const updated = await db.individualDeadlineExtension.update({
        where: { id: extId },
        data: {
            status: 'APPROVED',
            approvedDeadline: finalDeadline,
            reviewedById: actor.id,
            reviewedAt: now,
            reviewNote: String(reviewNote || '').trim() || null,
        },
        include: {
            requestedBy: { select: { id: true, fullName: true, code: true } },
            reviewedBy: { select: { id: true, fullName: true, code: true } },
        },
    });

    await auditLog(
        actor.id,
        'DEADLINE_EXTENSION_APPROVE',
        'IndividualDeadlineExtension',
        extId,
        { status: existing.status },
        { status: 'APPROVED', approvedDeadline: finalDeadline.toISOString(), reviewNote: updated.reviewNote },
        req,
    );

    const milestoneLabel = MILESTONE_LABELS[existing.milestoneType] || existing.milestoneType;
    const recipients = [
        {
            userId: existing.registration.studentId,
            title: 'Đơn xin gia hạn hạn nộp đã được chấp thuận',
            content: `Mốc ${milestoneLabel} của bạn đã được gia hạn đến ${finalDeadline.toLocaleString('vi-VN')}.`,
            type: 'DEADLINE',
            referenceUrl: '/student/submissions',
            dedupeKey: `deadline-ext-approve:${extId}:stu:${existing.registration.studentId}`,
        },
    ];
    if (existing.registration.topic?.mentorId) {
        recipients.push({
            userId: existing.registration.topic.mentorId,
            title: 'Đơn gia hạn hạn nộp của sinh viên đã được duyệt',
            content: `Sinh viên ${existing.registration.student?.fullName || ''} được gia hạn mốc ${milestoneLabel} đến ${finalDeadline.toLocaleString('vi-VN')}.`,
            type: 'DEADLINE',
            referenceUrl: '/lecturer/students',
            dedupeKey: `deadline-ext-approve:${extId}:mentor:${existing.registration.topic.mentorId}`,
        });
    }
    await safeNotifyMany(recipients, 'approveDeadlineExtension');

    return updated;
}

async function rejectDeadlineExtension({ id, reviewNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const extId = parseInt(id, 10);

    const trimmedNote = String(reviewNote || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập lý do từ chối (tối thiểu 5 ký tự).');
    }

    const existing = await db.individualDeadlineExtension.findUnique({
        where: { id: extId },
        include: {
            registration: {
                include: {
                    student: { select: { id: true, fullName: true } },
                    topic: { select: { id: true, mentorId: true } },
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin gia hạn.');
    if (existing.status !== 'PENDING') {
        throw new ConflictError('Chỉ có thể từ chối đơn gia hạn đang ở trạng thái chờ duyệt.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.DEADLINE_EXTENSION_MANAGE,
            now,
        });
    }

    const updated = await db.individualDeadlineExtension.update({
        where: { id: extId },
        data: {
            status: 'REJECTED',
            reviewedById: actor.id,
            reviewedAt: now,
            reviewNote: trimmedNote,
        },
    });

    await auditLog(
        actor.id,
        'DEADLINE_EXTENSION_REJECT',
        'IndividualDeadlineExtension',
        extId,
        { status: existing.status },
        { status: 'REJECTED', reviewNote: trimmedNote },
        req,
    );

    const milestoneLabel = MILESTONE_LABELS[existing.milestoneType] || existing.milestoneType;
    await safeNotify(
        {
            userId: existing.registration.studentId,
            title: 'Đơn xin gia hạn hạn nộp bị từ chối',
            content: `Đơn xin gia hạn mốc ${milestoneLabel} không được chấp thuận. Lý do: ${trimmedNote}`,
            type: 'DEADLINE',
            referenceUrl: '/student/submissions',
            dedupeKey: `deadline-ext-reject:${extId}:stu:${existing.registration.studentId}`,
        },
        'rejectDeadlineExtension',
    );

    return updated;
}

async function revokeDeadlineExtension({ id, reviewNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const extId = parseInt(id, 10);

    const trimmedNote = String(reviewNote || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập lý do thu hồi gia hạn (tối thiểu 5 ký tự).');
    }

    const existing = await db.individualDeadlineExtension.findUnique({
        where: { id: extId },
        include: {
            registration: {
                include: {
                    student: { select: { id: true, fullName: true } },
                    topic: { select: { id: true, mentorId: true } },
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn gia hạn.');
    if (existing.status !== 'APPROVED') {
        throw new ConflictError('Chỉ có thể thu hồi gia hạn đã được phê duyệt.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.DEADLINE_EXTENSION_MANAGE,
            now,
        });
    }

    const updated = await db.individualDeadlineExtension.update({
        where: { id: extId },
        data: {
            status: 'REVOKED',
            reviewedById: actor.id,
            reviewedAt: now,
            reviewNote: trimmedNote,
        },
    });

    await auditLog(
        actor.id,
        'DEADLINE_EXTENSION_REVOKE',
        'IndividualDeadlineExtension',
        extId,
        { status: existing.status, approvedDeadline: existing.approvedDeadline },
        { status: 'REVOKED', reviewNote: trimmedNote },
        req,
    );

    const milestoneLabel = MILESTONE_LABELS[existing.milestoneType] || existing.milestoneType;
    await safeNotify(
        {
            userId: existing.registration.studentId,
            title: 'Quyết định gia hạn hạn nộp đã bị thu hồi',
            content: `Gia hạn mốc ${milestoneLabel} đã bị thu hồi. Lý do: ${trimmedNote}`,
            type: 'DEADLINE',
            referenceUrl: '/student/submissions',
            dedupeKey: `deadline-ext-revoke:${extId}:stu:${existing.registration.studentId}`,
        },
        'revokeDeadlineExtension',
    );

    return updated;
}

module.exports = {
    MILESTONE_TYPES,
    MILESTONE_LABELS,
    TERMINAL_STATUSES,
    resolveOriginalDeadline,
    getEffectiveDeadline,
    getActiveApprovedExtensionsMap,
    createDeadlineExtension,
    listDeadlineExtensions,
    approveDeadlineExtension,
    rejectDeadlineExtension,
    revokeDeadlineExtension,
};


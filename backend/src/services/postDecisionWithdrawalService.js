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
const { transitionRegistration } = require('./registrationTransitionService');
const { validateAcademicScope } = require('./academicScopeService');

const REQUEST_TYPES = Object.freeze(['WITHDRAW', 'DEFER']);

const ELIGIBLE_POST_DECISION_STATUSES = Object.freeze([
    'DECISION_ISSUED',
    'IN_PROGRESS',
    'IN_PROGRESS_BM03',
    'BM03_SIGNATURE_PENDING',
    'CHECKPOINT_SIGNATURE_APPEAL_OPEN',
    'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED',
    'CHECKPOINT_SIGNATURE_APPEAL_REVIEW',
    'SIGNATURE_APPEAL_RESOLVED',
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'STOP_REVIEW_PENDING',
    'SUBMITTED',
]);

const REQUEST_INCLUDE = {
    semester: { select: { id: true, code: true, name: true } },
    student: { select: { id: true, fullName: true, code: true, email: true } },
    advisor: { select: { id: true, fullName: true, code: true, email: true } },
    academicAffairsReviewedBy: { select: { id: true, fullName: true, code: true } },
    finalReviewedBy: { select: { id: true, fullName: true, code: true } },
    registration: {
        select: {
            id: true,
            status: true,
            stateVersion: true,
            topicId: true,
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

async function createWithdrawalRequest({
    registrationId,
    requestType = 'WITHDRAW',
    reason,
    evidenceUrl,
    actor,
    req = null,
}, options = {}) {
    const db = options.db || prisma;
    const regId = parseInt(registrationId, 10);
    if (!Number.isInteger(regId) || regId <= 0) {
        throw new BadRequestError('INVALID_REGISTRATION_ID');
    }

    const normalizedType = String(requestType || 'WITHDRAW').trim().toUpperCase();
    if (!REQUEST_TYPES.includes(normalizedType)) {
        throw new BadRequestError('Loại đơn chỉ hỗ trợ WITHDRAW (Rút) hoặc DEFER (Bảo lưu).');
    }

    const trimmedReason = String(reason || '').trim();
    if (trimmedReason.length < 15) {
        throw new BadRequestError('Lý do xin rút / bảo lưu phải chi tiết ít nhất 15 ký tự.');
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
        },
    });
    if (!registration) {
        throw new NotFoundError('Không tìm thấy hồ sơ đăng ký.');
    }
    if (registration.studentId !== actor.id) {
        throw new ForbiddenError('Bạn chỉ có thể nộp đơn cho hồ sơ của chính mình.');
    }
    if (!ELIGIBLE_POST_DECISION_STATUSES.includes(registration.status)) {
        throw new ConflictError(
            'Chỉ có thể nộp đơn xin rút / bảo lưu sau Quyết định giao đề tài khi đề tài đang thực hiện và chưa chốt kết quả bảo vệ.',
        );
    }

    const existingOpen = await db.postDecisionWithdrawalRequest.findFirst({
        where: {
            registrationId: regId,
            status: { in: ['PENDING_ADVISOR', 'PENDING_INSTITUTE'] },
        },
    });
    if (existingOpen) {
        throw new ConflictError('Đang có đơn xin rút / bảo lưu đang chờ xử lý cho hồ sơ này.');
    }

    const created = await db.postDecisionWithdrawalRequest.create({
        data: {
            registrationId: regId,
            semesterId: registration.semesterId,
            studentId: registration.studentId,
            requestType: normalizedType,
            reason: trimmedReason,
            evidenceUrl: normalizedEvidenceUrl,
            status: 'PENDING_ADVISOR',
            advisorId: registration.topic?.mentorId || null,
            previousStatus: registration.status,
        },
        include: REQUEST_INCLUDE,
    });

    await auditLog(
        actor.id,
        'POST_DECISION_WITHDRAWAL_CREATE',
        'PostDecisionWithdrawalRequest',
        created.id,
        null,
        {
            registrationId: regId,
            requestType: normalizedType,
            previousStatus: registration.status,
        },
        req,
    );

    if (registration.topic?.mentorId) {
        await safeNotify(
            {
                userId: registration.topic.mentorId,
                title: `Sinh viên gửi đơn xin ${normalizedType === 'DEFER' ? 'bảo lưu' : 'rút'} đề tài`,
                content: `Sinh viên ${registration.student?.fullName || ''} đã nộp đơn xin ${normalizedType === 'DEFER' ? 'bảo lưu' : 'rút'} đề tài "${registration.topic?.title || ''}" và đang chờ ý kiến xác nhận của GVHD.`,
                type: 'REGISTRATION',
                referenceUrl: '/lecturer/students',
                dedupeKey: `post-decision-withdrawal-create:${created.id}:advisor:${registration.topic.mentorId}`,
            },
            'createWithdrawalRequest',
        );
    }

    return created;
}

async function listWithdrawalRequests(filters = {}, actor, options = {}) {
    const db = options.db || prisma;
    const { semesterId, status, requestType, registrationId, search } = filters;

    const where = {};
    if (semesterId) where.semesterId = parseInt(semesterId, 10);
    if (status && status !== 'ALL') where.status = status;
    if (requestType && requestType !== 'ALL') where.requestType = requestType;
    if (registrationId) where.registrationId = parseInt(registrationId, 10);

    const canViewAll = hasAnyCapability(actor, [
        PERMISSIONS.POST_DECISION_WITHDRAWAL_APPROVE,
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.VIEW_ALL_TOPICS,
    ]);

    if (!canViewAll) {
        if (actor.role === 'STUDENT') {
            where.studentId = actor.id;
        } else if (actor.role === 'LECTURER') {
            where.OR = [
                { advisorId: actor.id },
                { registration: { topic: { mentorId: actor.id } } },
            ];
        } else {
            return {
                items: [],
                summary: { pendingAdvisor: 0, pendingInstitute: 0, approved: 0, rejected: 0 },
            };
        }
    }

    if (search && String(search).trim()) {
        const keyword = String(search).trim();
        where.AND = [
            ...(where.AND || []),
            {
                OR: [
                    { reason: { contains: keyword, mode: 'insensitive' } },
                    { decisionNumber: { contains: keyword, mode: 'insensitive' } },
                    { student: { fullName: { contains: keyword, mode: 'insensitive' } } },
                    { student: { code: { contains: keyword, mode: 'insensitive' } } },
                    { registration: { topic: { title: { contains: keyword, mode: 'insensitive' } } } },
                ],
            },
        ];
    }

    const items = await db.postDecisionWithdrawalRequest.findMany({
        where,
        include: REQUEST_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
    });

    const summary = items.reduce(
        (acc, item) => {
            if (item.status === 'PENDING_ADVISOR') acc.pendingAdvisor += 1;
            else if (item.status === 'PENDING_INSTITUTE') acc.pendingInstitute += 1;
            else if (item.status === 'APPROVED') acc.approved += 1;
            else if (item.status === 'REJECTED') acc.rejected += 1;
            return acc;
        },
        { pendingAdvisor: 0, pendingInstitute: 0, approved: 0, rejected: 0 },
    );

    return { items, summary };
}

async function getWithdrawalRequestById(id, actor, options = {}) {
    const db = options.db || prisma;
    const reqId = parseInt(id, 10);
    const item = await db.postDecisionWithdrawalRequest.findUnique({
        where: { id: reqId },
        include: REQUEST_INCLUDE,
    });
    if (!item) throw new NotFoundError('Không tìm thấy đơn xin rút / bảo lưu.');

    const canViewAll = hasAnyCapability(actor, [
        PERMISSIONS.POST_DECISION_WITHDRAWAL_APPROVE,
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.VIEW_ALL_TOPICS,
    ]);
    const isOwnerStudent = actor.role === 'STUDENT' && item.studentId === actor.id;
    const isMentor = actor.role === 'LECTURER'
        && (item.advisorId === actor.id || item.registration?.topic?.mentorId === actor.id);

    if (!canViewAll && !isOwnerStudent && !isMentor) {
        throw new ForbiddenError('Bạn không có quyền xem đơn này.');
    }
    return item;
}

async function cancelWithdrawalRequest({ id, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const reqId = parseInt(id, 10);

    const existing = await db.postDecisionWithdrawalRequest.findUnique({ where: { id: reqId } });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin rút / bảo lưu.');
    if (existing.studentId !== actor.id) {
        throw new ForbiddenError('Chỉ sinh viên nộp đơn mới có quyền hủy đơn.');
    }
    if (!['PENDING_ADVISOR', 'PENDING_INSTITUTE'].includes(existing.status)) {
        throw new ConflictError('Chỉ có thể hủy đơn đang chờ xử lý.');
    }

    const updated = await db.postDecisionWithdrawalRequest.update({
        where: { id: reqId },
        data: { status: 'CANCELLED' },
        include: REQUEST_INCLUDE,
    });

    await auditLog(
        actor.id,
        'POST_DECISION_WITHDRAWAL_CANCEL',
        'PostDecisionWithdrawalRequest',
        reqId,
        { status: existing.status },
        { status: 'CANCELLED' },
        req,
    );

    return updated;
}

async function advisorReviewWithdrawal({ id, advisorComment, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const reqId = parseInt(id, 10);

    const trimmedComment = String(advisorComment || '').trim();
    if (trimmedComment.length < 5) {
        throw new BadRequestError('Vui lòng nhập ý kiến xác nhận của GVHD (tối thiểu 5 ký tự).');
    }

    const existing = await db.postDecisionWithdrawalRequest.findUnique({
        where: { id: reqId },
        include: {
            registration: { include: { topic: { select: { mentorId: true, title: true } } } },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin rút / bảo lưu.');

    const currentMentorId = existing.registration?.topic?.mentorId;
    if (existing.advisorId !== actor.id && currentMentorId !== actor.id) {
        throw new ForbiddenError('Chỉ giảng viên hướng dẫn của sinh viên mới có quyền xác nhận ý kiến.');
    }
    if (existing.status !== 'PENDING_ADVISOR') {
        throw new ConflictError('Đơn này không còn ở trạng thái chờ ý kiến GVHD.');
    }

    const updated = await db.postDecisionWithdrawalRequest.update({
        where: { id: reqId },
        data: {
            advisorId: currentMentorId || existing.advisorId || actor.id,
            advisorComment: trimmedComment,
            advisorConfirmedAt: now,
            status: 'PENDING_INSTITUTE',
        },
        include: REQUEST_INCLUDE,
    });

    await auditLog(
        actor.id,
        'POST_DECISION_WITHDRAWAL_ADVISOR_CONFIRM',
        'PostDecisionWithdrawalRequest',
        reqId,
        { status: existing.status },
        { status: 'PENDING_INSTITUTE', advisorComment: trimmedComment },
        req,
    );

    await safeNotify(
        {
            userId: existing.studentId,
            title: 'GVHD đã xác nhận ý kiến đơn xin rút / bảo lưu',
            content: `GVHD đã ghi nhận ý kiến và chuyển đơn xin ${existing.requestType === 'DEFER' ? 'bảo lưu' : 'rút'} đề tài lên Thư ký & Giám đốc chương trình xem xét.`,
            type: 'REGISTRATION',
            referenceUrl: '/student/submissions',
            dedupeKey: `post-decision-withdrawal-adv:${reqId}:stu:${existing.studentId}`,
        },
        'advisorReviewWithdrawal',
    );

    return updated;
}

async function recordAcademicAffairsNote({ id, note, escalateToInstitute = false, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const reqId = parseInt(id, 10);

    const trimmedNote = String(note || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập nội dung thẩm định của Thư ký (tối thiểu 5 ký tự).');
    }

    const existing = await db.postDecisionWithdrawalRequest.findUnique({ where: { id: reqId } });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin rút / bảo lưu.');
    if (!['PENDING_ADVISOR', 'PENDING_INSTITUTE'].includes(existing.status)) {
        throw new ConflictError('Không thể ghi nhận thẩm định cho đơn đã kết thúc.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.POST_DECISION_WITHDRAWAL_REVIEW,
            now,
        });
    }

    const nextStatus = existing.status === 'PENDING_ADVISOR' && escalateToInstitute
        ? 'PENDING_INSTITUTE'
        : existing.status;

    const updated = await db.postDecisionWithdrawalRequest.update({
        where: { id: reqId },
        data: {
            academicAffairsReviewedById: actor.id,
            academicAffairsNote: trimmedNote,
            academicAffairsReviewedAt: now,
            status: nextStatus,
        },
        include: REQUEST_INCLUDE,
    });

    await auditLog(
        actor.id,
        'POST_DECISION_WITHDRAWAL_ACADEMIC_NOTE',
        'PostDecisionWithdrawalRequest',
        reqId,
        { status: existing.status },
        { status: nextStatus, academicAffairsNote: trimmedNote, escalateToInstitute: Boolean(escalateToInstitute) },
        req,
    );

    return updated;
}

async function decideWithdrawalRequest({
    id,
    decision,
    decisionNumber,
    reviewNote,
    actor,
    idempotencyKey,
    req = null,
}, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const reqId = parseInt(id, 10);

    const normalizedDecision = String(decision || '').trim().toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(normalizedDecision)) {
        throw new BadRequestError('Quyết định chỉ hỗ trợ APPROVE hoặc REJECT.');
    }

    const trimmedNote = String(reviewNote || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập ghi chú quyết định của Giám đốc chương trình (tối thiểu 5 ký tự).');
    }

    const trimmedDecisionNumber = String(decisionNumber || '').trim();
    if (normalizedDecision === 'APPROVE' && !trimmedDecisionNumber) {
        throw new BadRequestError('Số quyết định phê duyệt rút / bảo lưu là bắt buộc.');
    }

    const existing = await db.postDecisionWithdrawalRequest.findUnique({
        where: { id: reqId },
        include: {
            registration: {
                include: {
                    topic: { select: { id: true, title: true, mentorId: true } },
                    student: { select: { id: true, fullName: true } },
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn xin rút / bảo lưu.');
    if (existing.status !== 'PENDING_INSTITUTE') {
        throw new ConflictError('Chỉ có thể ra quyết định cho đơn đang ở trạng thái chờ Giám đốc chương trình phê duyệt.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.POST_DECISION_WITHDRAWAL_APPROVE,
            now,
        });
    }

    if (normalizedDecision === 'REJECT') {
        const updated = await db.postDecisionWithdrawalRequest.update({
            where: { id: reqId },
            data: {
                status: 'REJECTED',
                finalReviewedById: actor.id,
                finalReviewedAt: now,
                finalReviewNote: trimmedNote,
            },
            include: REQUEST_INCLUDE,
        });

        await auditLog(
            actor.id,
            'POST_DECISION_WITHDRAWAL_REJECT',
            'PostDecisionWithdrawalRequest',
            reqId,
            { status: existing.status },
            { status: 'REJECTED', finalReviewNote: trimmedNote },
            req,
        );

        const recipients = [
            {
                userId: existing.studentId,
                title: 'Đơn xin rút / bảo lưu đề tài bị từ chối',
                content: `Giám đốc chương trình đã từ chối đơn xin ${existing.requestType === 'DEFER' ? 'bảo lưu' : 'rút'} đề tài. Lý do: ${trimmedNote}`,
                type: 'REGISTRATION',
                referenceUrl: '/student/submissions',
                dedupeKey: `post-decision-withdrawal-reject:${reqId}:stu:${existing.studentId}`,
            },
        ];
        if (existing.registration?.topic?.mentorId) {
            recipients.push({
                userId: existing.registration.topic.mentorId,
                title: 'Đơn xin rút / bảo lưu của sinh viên bị từ chối',
                content: `Đơn xin rút / bảo lưu của sinh viên ${existing.registration.student?.fullName || ''} đã bị từ chối.`,
                type: 'REGISTRATION',
                referenceUrl: '/lecturer/students',
                dedupeKey: `post-decision-withdrawal-reject:${reqId}:adv:${existing.registration.topic.mentorId}`,
            });
        }
        await safeNotifyMany(recipients, 'rejectWithdrawalRequest');
        return updated;
    }

    if (!ELIGIBLE_POST_DECISION_STATUSES.includes(existing.registration.status)) {
        throw new ConflictError('Trạng thái hiện tại của hồ sơ không còn hợp lệ để chuyển sang WITHDRAWN.');
    }

    const effectiveKey = idempotencyKey && String(idempotencyKey).trim().length >= 8
        ? String(idempotencyKey).trim()
        : `post-decision-withdrawal-${reqId}-approve`;

    const updated = await db.$transaction(async (tx) => {
        await transitionRegistration(
            {
                registrationId: existing.registrationId,
                expectedStatus: existing.registration.status,
                expectedStateVersion: existing.registration.stateVersion ?? 0,
                targetStatus: 'WITHDRAWN',
                actorId: actor.id,
                reason: `[${trimmedDecisionNumber}] ${trimmedNote}`,
                reference: {
                    command: 'POST_DECISION_WITHDRAWAL_APPROVED',
                    requestId: reqId,
                    requestType: existing.requestType,
                    decisionNumber: trimmedDecisionNumber,
                },
                idempotencyKey: effectiveKey,
                changes: {
                    rejectReason: `[${trimmedDecisionNumber}] ${trimmedNote}`,
                    councilId: null,
                },
            },
            { tx },
        );

        return tx.postDecisionWithdrawalRequest.update({
            where: { id: reqId },
            data: {
                status: 'APPROVED',
                decisionNumber: trimmedDecisionNumber,
                finalReviewedById: actor.id,
                finalReviewedAt: now,
                finalReviewNote: trimmedNote,
                previousStatus: existing.registration.status,
            },
            include: REQUEST_INCLUDE,
        });
    });

    await auditLog(
        actor.id,
        'POST_DECISION_WITHDRAWAL_APPROVE',
        'PostDecisionWithdrawalRequest',
        reqId,
        { status: existing.status, registrationStatus: existing.registration.status },
        {
            status: 'APPROVED',
            registrationStatus: 'WITHDRAWN',
            decisionNumber: trimmedDecisionNumber,
            finalReviewNote: trimmedNote,
        },
        req,
    );

    const recipients = [
        {
            userId: existing.studentId,
            title: 'Đơn xin rút / bảo lưu đề tài đã được phê duyệt',
            content: `Giám đốc chương trình đã ký duyệt (Số QĐ: ${trimmedDecisionNumber}) đơn xin ${existing.requestType === 'DEFER' ? 'bảo lưu' : 'rút'} đề tài "${existing.registration.topic?.title || ''}".`,
            type: 'REGISTRATION',
            referenceUrl: '/student/submissions',
            dedupeKey: `post-decision-withdrawal-approve:${reqId}:stu:${existing.studentId}`,
        },
    ];
    if (existing.registration?.topic?.mentorId) {
        recipients.push({
            userId: existing.registration.topic.mentorId,
            title: 'Sinh viên đã được phê duyệt rút / bảo lưu đề tài',
            content: `Sinh viên ${existing.registration.student?.fullName || ''} đã được phê duyệt rút / bảo lưu (Số QĐ: ${trimmedDecisionNumber}). Quota hướng dẫn đã được giải phóng.`,
            type: 'REGISTRATION',
            referenceUrl: '/lecturer/students',
            dedupeKey: `post-decision-withdrawal-approve:${reqId}:adv:${existing.registration.topic.mentorId}`,
        });
    }
    await safeNotifyMany(recipients, 'approveWithdrawalRequest');

    return updated;
}

module.exports = {
    REQUEST_TYPES,
    ELIGIBLE_POST_DECISION_STATUSES,
    createWithdrawalRequest,
    listWithdrawalRequests,
    getWithdrawalRequestById,
    cancelWithdrawalRequest,
    advisorReviewWithdrawal,
    recordAcademicAffairsNote,
    decideWithdrawalRequest,
};


const prisma = require('../config/database');
const {
    BadRequestError,
    ConflictError,
    NotFoundError,
} = require('../utils/errors');
const { auditLog } = require('./auditLogService');

const DECISION_TYPES = Object.freeze([
    'COUNCIL_ESTABLISHMENT',
    'GRADUATION_RESULT_RECOGNITION',
]);

const DECISION_INCLUDE = {
    semester: { select: { id: true, code: true, name: true } },
    council: { select: { id: true, name: true, councilType: true, location: true, defenseDate: true } },
    issuedBy: { select: { id: true, fullName: true, code: true } },
    revokedBy: { select: { id: true, fullName: true, code: true } },
};

async function listDecisions(filters = {}, options = {}) {
    const db = options.db || prisma;
    const { semesterId, decisionType, councilId, status, search } = filters;

    const where = {};
    if (semesterId) where.semesterId = parseInt(semesterId, 10);
    if (decisionType && decisionType !== 'ALL') where.decisionType = decisionType;
    if (councilId) where.councilId = parseInt(councilId, 10);
    if (status && status !== 'ALL') where.status = status;
    if (search && String(search).trim()) {
        const keyword = String(search).trim();
        where.OR = [
            { decisionNumber: { contains: keyword, mode: 'insensitive' } },
            { title: { contains: keyword, mode: 'insensitive' } },
            { signerName: { contains: keyword, mode: 'insensitive' } },
        ];
    }

    const items = await db.administrativeDecision.findMany({
        where,
        include: DECISION_INCLUDE,
        orderBy: [{ signedDate: 'desc' }, { createdAt: 'desc' }],
    });

    const summary = items.reduce(
        (acc, item) => {
            acc.total += 1;
            if (item.status === 'REVOKED') acc.revoked += 1;
            else if (item.decisionType === 'COUNCIL_ESTABLISHMENT') acc.councilEstablishment += 1;
            else if (item.decisionType === 'GRADUATION_RESULT_RECOGNITION') acc.graduationRecognition += 1;
            return acc;
        },
        { total: 0, councilEstablishment: 0, graduationRecognition: 0, revoked: 0 },
    );

    return { items, summary };
}

async function getDecisionById(id, options = {}) {
    const db = options.db || prisma;
    const decId = parseInt(id, 10);
    const item = await db.administrativeDecision.findUnique({
        where: { id: decId },
        include: DECISION_INCLUDE,
    });
    if (!item) throw new NotFoundError('Không tìm thấy Quyết định hành chính.');
    return item;
}

async function issueDecision({
    semesterId,
    councilId,
    decisionType,
    decisionNumber,
    title,
    signedDate,
    signerName,
    signerTitle,
    preambleText,
    actor,
    req = null,
}, options = {}) {
    const db = options.db || prisma;
    const semId = parseInt(semesterId, 10);
    if (!Number.isInteger(semId) || semId <= 0) {
        throw new BadRequestError('semesterId phải là số nguyên dương.');
    }
    if (!DECISION_TYPES.includes(decisionType)) {
        throw new BadRequestError('Loại quyết định không hợp lệ.');
    }

    const trimmedNumber = String(decisionNumber || '').trim();
    if (!trimmedNumber) {
        throw new BadRequestError('Số quyết định là bắt buộc.');
    }
    const trimmedTitle = String(title || '').trim();
    if (trimmedTitle.length < 10) {
        throw new BadRequestError('Tiêu đề quyết định phải có ít nhất 10 ký tự.');
    }
    const parsedSignedDate = signedDate ? new Date(signedDate) : new Date();
    if (Number.isNaN(parsedSignedDate.getTime())) {
        throw new BadRequestError('Ngày ký quyết định không hợp lệ.');
    }

    const existingDuplicate = await db.administrativeDecision.findUnique({
        where: { decisionNumber: trimmedNumber },
    });
    if (existingDuplicate) {
        throw new ConflictError(`Số quyết định "${trimmedNumber}" đã tồn tại.`);
    }

    const semester = await db.semester.findUnique({
        where: { id: semId },
        select: { id: true, code: true, name: true },
    });
    if (!semester) throw new NotFoundError('Không tìm thấy đợt đồ án.');

    let resolvedCouncilId = null;
    let bodySnapshot = {};

    if (decisionType === 'COUNCIL_ESTABLISHMENT') {
        const cId = parseInt(councilId, 10);
        if (!Number.isInteger(cId) || cId <= 0) {
            throw new BadRequestError('Quyết định thành lập Hội đồng phải chọn Hội đồng cụ thể.');
        }
        const council = await db.council.findUnique({
            where: { id: cId },
            include: {
                members: {
                    where: { isActive: true },
                    include: {
                        lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true, department: true } },
                    },
                    orderBy: { id: 'asc' },
                },
                outlineRegistrations: {
                    include: {
                        student: { select: { id: true, fullName: true, code: true } },
                        topic: { select: { id: true, title: true } },
                    },
                },
                defenseRegistrations: {
                    include: {
                        student: { select: { id: true, fullName: true, code: true } },
                        topic: { select: { id: true, title: true } },
                    },
                },
            },
        });
        if (!council) throw new NotFoundError('Không tìm thấy Hội đồng.');
        resolvedCouncilId = council.id;

        const assignedRegs = council.councilType === 'OUTLINE_REVIEW'
            ? (council.outlineRegistrations || [])
            : (council.defenseRegistrations || []);

        bodySnapshot = {
            kind: 'COUNCIL_ESTABLISHMENT',
            semesterCode: semester.code,
            semesterName: semester.name,
            councilName: council.name,
            councilType: council.councilType,
            room: council.location || council.room || null,
            location: council.location || null,
            defenseDate: council.defenseDate || null,
            members: (council.members || []).map((m, idx) => ({
                stt: idx + 1,
                lecturerId: m.lecturerId,
                fullName: m.lecturer?.fullName || '—',
                code: m.lecturer?.code || '—',
                academicTitle: m.lecturer?.academicTitle || null,
                department: m.lecturer?.department || null,
                roleInCouncil: m.roleInCouncil,
            })),
            studentCount: assignedRegs.length,
            students: assignedRegs.map((r, idx) => ({
                stt: idx + 1,
                registrationId: r.id,
                studentCode: r.student?.code || '—',
                studentName: r.student?.fullName || '—',
                topicTitle: r.topic?.title || '—',
            })),
        };
    } else {
        const passedRegs = await db.topicRegistration.findMany({
            where: {
                semesterId: semId,
                status: { in: ['DEFENSE_PASSED', 'COMPLETED', 'PENDING_INSTITUTE_SIGNATURE'] },
            },
            include: {
                student: { select: { id: true, fullName: true, code: true } },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        mentor: { select: { fullName: true } },
                    },
                },
                defenseCouncil: { select: { id: true, name: true } },
                defenseResult: { select: { finalScore: true, roundedFinalScore: true } },
            },
            orderBy: { id: 'asc' },
        });

        bodySnapshot = {
            kind: 'GRADUATION_RESULT_RECOGNITION',
            semesterCode: semester.code,
            semesterName: semester.name,
            passedCount: passedRegs.length,
            students: passedRegs.map((r, idx) => ({
                stt: idx + 1,
                registrationId: r.id,
                studentCode: r.student?.code || '—',
                studentName: r.student?.fullName || '—',
                topicTitle: r.topic?.title || '—',
                mentorName: r.topic?.mentor?.fullName || '—',
                councilName: r.defenseCouncil?.name || '—',
                finalScore: r.defenseResult?.roundedFinalScore ?? r.defenseResult?.finalScore ?? null,
            })),
        };
    }

    const created = await db.administrativeDecision.create({
        data: {
            semesterId: semId,
            councilId: resolvedCouncilId,
            decisionType,
            decisionNumber: trimmedNumber,
            title: trimmedTitle,
            signedDate: parsedSignedDate,
            signerName: String(signerName || actor.fullName || 'Viện trưởng').trim(),
            signerTitle: String(signerTitle || 'VIỆN TRƯỞNG').trim(),
            preambleText: String(preambleText || '').trim() || null,
            bodySnapshot,
            status: 'ISSUED',
            issuedById: actor.id,
        },
        include: DECISION_INCLUDE,
    });

    await auditLog(
        actor.id,
        'ADMINISTRATIVE_DECISION_ISSUE',
        'AdministrativeDecision',
        created.id,
        null,
        { decisionNumber: trimmedNumber, decisionType, semesterId: semId, councilId: resolvedCouncilId },
        req,
    );

    return created;
}

async function revokeDecision({ id, revokeReason, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const decId = parseInt(id, 10);

    const trimmedReason = String(revokeReason || '').trim();
    if (trimmedReason.length < 5) {
        throw new BadRequestError('Vui lòng nhập lý do thu hồi quyết định (tối thiểu 5 ký tự).');
    }

    const existing = await db.administrativeDecision.findUnique({ where: { id: decId } });
    if (!existing) throw new NotFoundError('Không tìm thấy Quyết định hành chính.');
    if (existing.status !== 'ISSUED') {
        throw new ConflictError('Chỉ có thể thu hồi Quyết định đang ở trạng thái đã ban hành.');
    }

    const updated = await db.administrativeDecision.update({
        where: { id: decId },
        data: {
            status: 'REVOKED',
            revokedAt: now,
            revokedById: actor.id,
            revokeReason: trimmedReason,
        },
        include: DECISION_INCLUDE,
    });

    await auditLog(
        actor.id,
        'ADMINISTRATIVE_DECISION_REVOKE',
        'AdministrativeDecision',
        decId,
        { status: existing.status },
        { status: 'REVOKED', revokeReason: trimmedReason },
        req,
    );

    return updated;
}

module.exports = {
    DECISION_TYPES,
    listDecisions,
    getDecisionById,
    issueDecision,
    revokeDecision,
};


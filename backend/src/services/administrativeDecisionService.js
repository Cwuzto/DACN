const ExcelJS = require('exceljs');
const prisma = require('../config/database');
const {
    BadRequestError,
    ConflictError,
    NotFoundError,
} = require('../utils/errors');
const { auditLog } = require('./auditLogService');
const { storedAssetService } = require('./storedAssetService');
const { buildStyledSheet, sanitizeDownloadFileName } = require('../utils/excelExport');
const { getCouncilRoleLabel } = require('./councilNotificationHelper');

const DECISION_TYPES = Object.freeze([
    'COUNCIL_ESTABLISHMENT',
    'DEFENSE_ELIGIBILITY',
    'GRADUATION_RESULT_RECOGNITION',
]);

const ALLOWED_SIGNER_TITLES = Object.freeze([
    'HIỆU TRƯỞNG',
    'KT. HIỆU TRƯỞNG - PHÓ HIỆU TRƯỞNG',
]);

const DECISION_INCLUDE = {
    semester: { select: { id: true, code: true, name: true } },
    council: { select: { id: true, name: true, councilType: true, location: true, defenseDate: true } },
    issuedBy: { select: { id: true, fullName: true, code: true } },
    revokedBy: { select: { id: true, fullName: true, code: true } },
    signedPdfAsset: {
        select: {
            id: true,
            originalName: true,
            sizeBytes: true,
            sha256: true,
            createdAt: true,
        },
    },
};

function serializeDecision(item) {
    if (!item) return item;
    if (item.signedPdfAsset && typeof item.signedPdfAsset.sizeBytes === 'bigint') {
        return {
            ...item,
            signedPdfAsset: {
                ...item.signedPdfAsset,
                sizeBytes: Number(item.signedPdfAsset.sizeBytes),
            },
        };
    }
    return item;
}

async function suggestNextDecisionNumber({ semesterId = null, decisionType = null, signedDate = null } = {}, options = {}) {
    const db = options.db || prisma;
    const refDate = signedDate ? new Date(signedDate) : new Date();
    const year = Number.isNaN(refDate.getTime()) ? new Date().getFullYear() : refDate.getFullYear();

    const yearRows = await db.administrativeDecision.findMany({
        where: {
            decisionNumber: { contains: String(year) },
        },
        select: { decisionNumber: true },
    });

    let maxSeq = 0;
    const existingSet = new Set();
    for (const row of yearRows) {
        if (!row?.decisionNumber) continue;
        existingSet.add(row.decisionNumber.trim());
        const match = String(row.decisionNumber).trim().match(/^(\d+)\//);
        if (match) {
            const parsed = parseInt(match[1], 10);
            if (Number.isFinite(parsed) && parsed > maxSeq) {
                maxSeq = parsed;
            }
        }
    }

    const numberSuffix = decisionType === 'DEFENSE_ELIGIBILITY' ? 'QĐ-ĐKBV' : 'QĐ-VCN';
    let sequence = maxSeq + 1;
    let candidate = `${String(sequence).padStart(3, '0')}/${numberSuffix}-${year}`;
    while (existingSet.has(candidate)) {
        sequence += 1;
        candidate = `${String(sequence).padStart(3, '0')}/${numberSuffix}-${year}`;
    }

    return {
        decisionNumber: candidate,
        year,
        sequence,
        semesterId: semesterId ? parseInt(semesterId, 10) : null,
        decisionType: decisionType || null,
    };
}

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
            else if (item.decisionType === 'DEFENSE_ELIGIBILITY') acc.defenseEligibility += 1;
            else if (item.decisionType === 'GRADUATION_RESULT_RECOGNITION') acc.graduationRecognition += 1;
            return acc;
        },
        { total: 0, councilEstablishment: 0, defenseEligibility: 0, graduationRecognition: 0, revoked: 0 },
    );

    return { items: items.map(serializeDecision), summary };
}

async function getDecisionById(id, options = {}) {
    const db = options.db || prisma;
    const decId = parseInt(id, 10);
    const item = await db.administrativeDecision.findUnique({
        where: { id: decId },
        include: DECISION_INCLUDE,
    });
    if (!item) throw new NotFoundError('Không tìm thấy Quyết định hành chính.');
    return serializeDecision(item);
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

    const parsedSignedDate = signedDate ? new Date(signedDate) : new Date();
    if (Number.isNaN(parsedSignedDate.getTime())) {
        throw new BadRequestError('Ngày ký quyết định không hợp lệ.');
    }

    let trimmedNumber = String(decisionNumber || '').trim();
    if (!trimmedNumber) {
        const suggested = await suggestNextDecisionNumber(
            { semesterId: semId, decisionType, signedDate: parsedSignedDate },
            { db },
        );
        trimmedNumber = suggested.decisionNumber;
    }
    if (trimmedNumber.length > 150) {
        throw new BadRequestError('Số quyết định không được vượt quá 150 ký tự.');
    }
    const trimmedTitle = String(title || '').trim();
    if (trimmedTitle.length < 10) {
        throw new BadRequestError('Tiêu đề quyết định phải có ít nhất 10 ký tự.');
    }

    const trimmedSignerName = String(signerName || '').trim();
    if (!trimmedSignerName) {
        throw new BadRequestError('Vui lòng nhập họ tên Hiệu trưởng hoặc Phó Hiệu trưởng ký quyết định.');
    }
    if (trimmedSignerName.length > 150) {
        throw new BadRequestError('Họ tên người ký không được vượt quá 150 ký tự.');
    }
    const resolvedSignerTitle = String(signerTitle || 'HIỆU TRƯỞNG').trim() || 'HIỆU TRƯỞNG';
    if (resolvedSignerTitle.length > 150 || !ALLOWED_SIGNER_TITLES.includes(resolvedSignerTitle)) {
        throw new BadRequestError(
            `Chức danh người ký không hợp lệ. Chỉ chấp nhận: ${ALLOWED_SIGNER_TITLES.join(', ')}.`,
        );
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
                        topic: {
                            select: {
                                id: true,
                                title: true,
                                mentor: { select: { fullName: true } },
                            },
                        },
                    },
                },
                defenseRegistrations: {
                    include: {
                        student: { select: { id: true, fullName: true, code: true } },
                        topic: {
                            select: {
                                id: true,
                                title: true,
                                mentor: { select: { fullName: true } },
                            },
                        },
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
                mentorName: r.topic?.mentor?.fullName || '—',
            })),
        };
    } else if (decisionType === 'DEFENSE_ELIGIBILITY') {
        const eligibleRegs = await db.topicRegistration.findMany({
            where: {
                semesterId: semId,
                status: {
                    notIn: [
                        'DROPPED',
                        'WITHDRAWN',
                        'REJECTED',
                        'AUTO_TERMINATED',
                        'TERMINATED_FAILED_PROGRESS',
                        'TERMINATED_BM04',
                        'NOT_ELIGIBLE_FOR_DEFENSE',
                        'AUTO_NOT_ELIGIBLE',
                        'DEFENSE_FAILED',
                    ],
                },
                OR: [
                    {
                        status: {
                            in: [
                                'DEFENSE_READY',
                                'DEFENSE_ELIGIBLE',
                                'ELIGIBLE_BY_INSTITUTE',
                                'DEFENDED',
                                'DEFENSE_PASSED',
                                'PENDING_INSTITUTE_SIGNATURE',
                                'COMPLETED',
                            ],
                        },
                    },
                    {
                        bm04Evaluation: {
                            isLocked: true,
                            conclusion: 'AGREED_FOR_DEFENSE',
                        },
                    },
                ],
            },
            include: {
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        department: true,
                        studentProfile: { select: { className: true, major: true } },
                    },
                },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        mentor: { select: { fullName: true, department: true } },
                    },
                },
                bm04Evaluation: {
                    select: { conclusion: true, isLocked: true },
                },
            },
            orderBy: { id: 'asc' },
        });

        bodySnapshot = {
            kind: 'DEFENSE_ELIGIBILITY',
            semesterCode: semester.code,
            semesterName: semester.name,
            totalStudents: eligibleRegs.length,
            students: eligibleRegs.map((r, idx) => ({
                stt: idx + 1,
                registrationId: r.id,
                studentCode: r.student?.code || '—',
                fullName: r.student?.fullName || '—',
                className: r.student?.studentProfile?.className || '—',
                department: r.topic?.mentor?.department || r.student?.studentProfile?.major || r.student?.department || '—',
                topicTitle: r.adjustedTitle || r.topic?.title || '—',
                mentorName: r.topic?.mentor?.fullName || '—',
                bm04Decision: r.bm04Evaluation?.conclusion || (r.status === 'DEFENSE_ELIGIBLE' ? 'AGREED_FOR_DEFENSE' : r.status),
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

    const wasAutoNumber = !String(decisionNumber || '').trim();
    let created;
    try {
        created = await db.administrativeDecision.create({
            data: {
                semesterId: semId,
                councilId: resolvedCouncilId,
                decisionType,
                decisionNumber: trimmedNumber,
                title: trimmedTitle,
                signedDate: parsedSignedDate,
                signerName: trimmedSignerName,
                signerTitle: resolvedSignerTitle,
                preambleText: String(preambleText || '').trim() || null,
                bodySnapshot,
                status: 'ISSUED',
                issuedById: actor.id,
            },
            include: DECISION_INCLUDE,
        });
    } catch (err) {
        if (err?.code === 'P2002') {
            if (wasAutoNumber) {
                const retrySuggestion = await suggestNextDecisionNumber(
                    { semesterId: semId, decisionType, signedDate: parsedSignedDate },
                    { db },
                );
                trimmedNumber = retrySuggestion.decisionNumber;
                created = await db.administrativeDecision.create({
                    data: {
                        semesterId: semId,
                        councilId: resolvedCouncilId,
                        decisionType,
                        decisionNumber: trimmedNumber,
                        title: trimmedTitle,
                        signedDate: parsedSignedDate,
                        signerName: trimmedSignerName,
                        signerTitle: resolvedSignerTitle,
                        preambleText: String(preambleText || '').trim() || null,
                        bodySnapshot,
                        status: 'ISSUED',
                        issuedById: actor.id,
                    },
                    include: DECISION_INCLUDE,
                });
            } else {
                throw new ConflictError(`Số quyết định "${trimmedNumber}" đã tồn tại.`);
            }
        } else {
            throw err;
        }
    }

    await auditLog(
        actor.id,
        'ADMINISTRATIVE_DECISION_ISSUE',
        'AdministrativeDecision',
        created.id,
        { decisionNumber: trimmedNumber, decisionType, semesterId: semId, councilId: resolvedCouncilId },
        req?.ip || null,
    );

    return serializeDecision(created);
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
        { previousStatus: existing.status, status: 'REVOKED', revokeReason: trimmedReason },
        req?.ip || null,
    );

    return serializeDecision(updated);
}

async function attachSignedPdf({ id, assetId, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const assetService = options.assetService || storedAssetService;
    const decId = parseInt(id, 10);
    if (!Number.isInteger(decId) || decId <= 0) {
        throw new BadRequestError('id quyết định không hợp lệ.');
    }
    const trimmedAssetId = String(assetId || '').trim();
    if (!trimmedAssetId) {
        throw new BadRequestError('assetId của bản scan PDF là bắt buộc.');
    }

    const existing = await db.administrativeDecision.findUnique({ where: { id: decId } });
    if (!existing) throw new NotFoundError('Không tìm thấy Quyết định hành chính.');
    if (existing.status !== 'ISSUED') {
        throw new ConflictError('Chỉ có thể đính kèm bản scan PDF cho Quyết định đang ở trạng thái đã ban hành.');
    }

    const verifiedAsset = await assetService.assertAssetAccess({
        assetId: trimmedAssetId,
        actorId: actor.id,
        expectedDocumentTypes: ['ASSIGNMENT_DECISION'],
        allowedStatuses: ['ACTIVE'],
        prismaClientOverride: db,
    });

    const updated = await db.administrativeDecision.update({
        where: { id: decId },
        data: {
            signedPdfAssetId: verifiedAsset.id,
            signedPdfUploadedAt: now,
        },
        include: DECISION_INCLUDE,
    });

    await auditLog(
        actor.id,
        'ADMINISTRATIVE_DECISION_UPLOAD_SIGNED_PDF',
        'AdministrativeDecision',
        decId,
        { previousSignedPdfAssetId: existing.signedPdfAssetId || null, signedPdfAssetId: verifiedAsset.id },
        req?.ip || null,
    );

    return serializeDecision(updated);
}

/**
 * Tạo Workbook Excel danh sách phục vụ Thư ký lập Quyết định hành chính theo mẫu Trường.
 * @param {object} decision - Bản ghi AdministrativeDecision đã serialize.
 * @returns {{ workbook: import('exceljs').Workbook, fileName: string }}
 */
function buildAdministrativeDecisionExcelWorkbook(decision) {
    if (!decision) {
        throw new NotFoundError('Không tìm thấy Quyết định hành chính.');
    }
    const workbook = new ExcelJS.Workbook();
    const snapshot = decision.bodySnapshot || {};
    const type = decision.decisionType;
    const students = Array.isArray(snapshot.students) ? snapshot.students : [];

    if (type === 'COUNCIL_ESTABLISHMENT') {
        const members = Array.isArray(snapshot.members) ? snapshot.members : [];
        buildStyledSheet(
            workbook,
            'ThanhVienHoiDong',
            [
                { header: 'STT', key: 'stt', width: 8 },
                { header: 'Mã GV', key: 'code', width: 14 },
                { header: 'Họ và tên', key: 'fullName', width: 28 },
                { header: 'Học vị / Chức danh', key: 'academicTitle', width: 20 },
                { header: 'Bộ môn / Đơn vị', key: 'department', width: 28 },
                { header: 'Vai trò trong HĐ', key: 'roleLabel', width: 22 },
            ],
            members.map((m, idx) => ({
                stt: m.stt ?? idx + 1,
                code: m.code || '—',
                fullName: m.fullName || '—',
                academicTitle: m.academicTitle || '—',
                department: m.department || '—',
                roleLabel: getCouncilRoleLabel(m.roleInCouncil),
            })),
        );

        buildStyledSheet(
            workbook,
            'SinhVienBaoVe',
            [
                { header: 'STT', key: 'stt', width: 8 },
                { header: 'MSSV', key: 'studentCode', width: 16 },
                { header: 'Họ và tên', key: 'studentName', width: 28 },
                { header: 'Tên đề tài', key: 'topicTitle', width: 52 },
                { header: 'GVHD', key: 'mentorName', width: 26 },
            ],
            students.map((st, idx) => ({
                stt: st.stt ?? idx + 1,
                studentCode: st.studentCode || '—',
                studentName: st.studentName || st.fullName || '—',
                topicTitle: st.topicTitle || '—',
                mentorName: st.mentorName || '—',
            })),
        );
    } else if (type === 'DEFENSE_ELIGIBILITY') {
        buildStyledSheet(
            workbook,
            'DSDuDieuKienBaoVe',
            [
                { header: 'STT', key: 'stt', width: 8 },
                { header: 'MSSV', key: 'studentCode', width: 16 },
                { header: 'Họ và tên', key: 'fullName', width: 28 },
                { header: 'Lớp', key: 'className', width: 15 },
                { header: 'Chương trình / Ngành', key: 'department', width: 26 },
                { header: 'Tên đề tài', key: 'topicTitle', width: 52 },
                { header: 'GVHD', key: 'mentorName', width: 26 },
                { header: 'Kết luận BM04', key: 'bm04Decision', width: 24 },
            ],
            students.map((st, idx) => ({
                stt: st.stt ?? idx + 1,
                studentCode: st.studentCode || '—',
                fullName: st.fullName || st.studentName || '—',
                className: st.className || '—',
                department: st.department || '—',
                topicTitle: st.topicTitle || '—',
                mentorName: st.mentorName || '—',
                bm04Decision: st.bm04Decision || '—',
            })),
        );
    } else {
        buildStyledSheet(
            workbook,
            'DSCongNhanKetQua',
            [
                { header: 'STT', key: 'stt', width: 8 },
                { header: 'MSSV', key: 'studentCode', width: 16 },
                { header: 'Họ và tên', key: 'studentName', width: 28 },
                { header: 'Tên đề tài', key: 'topicTitle', width: 50 },
                { header: 'GVHD', key: 'mentorName', width: 26 },
                { header: 'Hội đồng bảo vệ', key: 'councilName', width: 26 },
                { header: 'Điểm tổng kết', key: 'finalScore', width: 16 },
            ],
            students.map((st, idx) => ({
                stt: st.stt ?? idx + 1,
                studentCode: st.studentCode || '—',
                studentName: st.studentName || st.fullName || '—',
                topicTitle: st.topicTitle || '—',
                mentorName: st.mentorName || '—',
                councilName: st.councilName || '—',
                finalScore: st.finalScore ?? '',
            })),
        );
    }

    const toAsciiSlug = (raw, fallback) => {
        const ascii = String(raw || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'D')
            .replace(/[^a-zA-Z0-9._-]+/g, '_')
            .replace(/^_+|_+$/g, '');
        return ascii || fallback;
    };

    const safeNumber = toAsciiSlug(decision.decisionNumber || `QD_${decision.id}`, `QD_${decision.id}`);
    const safeType = toAsciiSlug(type || 'HanhChinh', 'HanhChinh');
    const fileName = sanitizeDownloadFileName(`QuyetDinh_${safeType}_${safeNumber}.xlsx`, `QuyetDinh_${decision.id}.xlsx`);
    return { workbook, fileName };
}

module.exports = {
    DECISION_TYPES,
    ALLOWED_SIGNER_TITLES,
    listDecisions,
    getDecisionById,
    suggestNextDecisionNumber,
    issueDecision,
    revokeDecision,
    attachSignedPdf,
    buildAdministrativeDecisionExcelWorkbook,
};


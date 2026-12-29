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

const APPEAL_INCLUDE = {
    semester: { select: { id: true, code: true, name: true } },
    student: { select: { id: true, fullName: true, code: true, email: true } },
    academicAffairsReviewedBy: { select: { id: true, fullName: true, code: true } },
    finalReviewedBy: { select: { id: true, fullName: true, code: true } },
    registration: {
        select: {
            id: true,
            status: true,
            topic: {
                select: {
                    id: true,
                    title: true,
                    mentorId: true,
                    mentor: { select: { id: true, fullName: true, code: true } },
                },
            },
            defenseCouncil: { select: { id: true, name: true } },
        },
    },
};

async function createGradeAppeal({ registrationId, reason, evidenceUrl, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const regId = parseInt(registrationId, 10);
    if (!Number.isInteger(regId) || regId <= 0) {
        throw new BadRequestError('INVALID_REGISTRATION_ID');
    }

    const trimmedReason = String(reason || '').trim();
    if (trimmedReason.length < 15) {
        throw new BadRequestError('Lý do phúc khảo điểm phải chi tiết ít nhất 15 ký tự.');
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
            defenseResult: true,
        },
    });
    if (!registration) {
        throw new NotFoundError('Không tìm thấy hồ sơ đăng ký.');
    }
    if (registration.studentId !== actor.id) {
        throw new ForbiddenError('Bạn chỉ có thể gửi đơn phúc khảo cho hồ sơ của chính mình.');
    }

    const publishedItem = typeof db.resultPublicationItem?.findFirst === 'function'
        ? await db.resultPublicationItem.findFirst({
            where: {
                registrationId: regId,
                publication: { type: { in: ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'] } },
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true, finalScoreSnapshot: true },
        })
        : null;

    if (!publishedItem) {
        throw new ConflictError('Chỉ có thể gửi đơn phúc khảo sau khi Viện đã công bố kết quả bảo vệ chính thức.');
    }

    const existingOpen = await db.defenseGradeAppeal.findFirst({
        where: {
            registrationId: regId,
            status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED_REGRADE'] },
        },
    });
    if (existingOpen) {
        throw new ConflictError('Đang có đơn phúc khảo điểm đang chờ xử lý cho hồ sơ này.');
    }

    const scoreSnapshot = publishedItem.finalScoreSnapshot != null
        ? Number(publishedItem.finalScoreSnapshot)
        : null;

    const created = await db.defenseGradeAppeal.create({
        data: {
            registrationId: regId,
            semesterId: registration.semesterId,
            studentId: registration.studentId,
            publishedScoreSnapshot: scoreSnapshot,
            reason: trimmedReason,
            evidenceUrl: normalizedEvidenceUrl,
            status: 'PENDING',
        },
        include: APPEAL_INCLUDE,
    });

    await auditLog(
        actor.id,
        'DEFENSE_GRADE_APPEAL_CREATE',
        'DefenseGradeAppeal',
        created.id,
        { registrationId: regId, publishedScoreSnapshot: scoreSnapshot },
        req?.ip || null,
    );

    if (registration.topic?.mentorId) {
        await safeNotify(
            {
                userId: registration.topic.mentorId,
                title: 'Sinh viên gửi đơn phúc khảo điểm bảo vệ',
                content: `Sinh viên ${registration.student?.fullName || ''} đã nộp đơn phúc khảo điểm cho đề tài "${registration.topic?.title || ''}".`,
                type: 'GRADE',
                referenceUrl: '/lecturer/students',
                dedupeKey: `grade-appeal-create:${created.id}:mentor:${registration.topic.mentorId}`,
            },
            'createGradeAppeal',
        );
    }

    return created;
}

async function listGradeAppeals(filters = {}, actor, options = {}) {
    const db = options.db || prisma;
    const { semesterId, status, registrationId, search } = filters;

    const where = {};
    if (semesterId) where.semesterId = parseInt(semesterId, 10);
    if (status && status !== 'ALL') where.status = status;
    if (registrationId) where.registrationId = parseInt(registrationId, 10);

    const canViewAll = hasAnyCapability(actor, [
        PERMISSIONS.GRADE_APPEAL_DECIDE,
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
                summary: { pending: 0, underReview: 0, approvedRegrade: 0, resolved: 0, rejected: 0 },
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

    const items = await db.defenseGradeAppeal.findMany({
        where,
        include: APPEAL_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
    });

    const summary = items.reduce(
        (acc, item) => {
            if (item.status === 'PENDING') acc.pending += 1;
            else if (item.status === 'UNDER_REVIEW') acc.underReview += 1;
            else if (item.status === 'APPROVED_REGRADE') acc.approvedRegrade += 1;
            else if (item.status === 'RESOLVED') acc.resolved += 1;
            else if (item.status === 'REJECTED') acc.rejected += 1;
            return acc;
        },
        { pending: 0, underReview: 0, approvedRegrade: 0, resolved: 0, rejected: 0 },
    );

    return { items, summary };
}

async function recordAcademicReview({ id, note, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const appealId = parseInt(id, 10);

    const trimmedNote = String(note || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập nội dung thẩm định hồ sơ phúc khảo (tối thiểu 5 ký tự).');
    }

    const existing = await db.defenseGradeAppeal.findUnique({ where: { id: appealId } });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn phúc khảo điểm.');
    if (!['PENDING', 'UNDER_REVIEW'].includes(existing.status)) {
        throw new ConflictError('Chỉ có thể thẩm định đơn phúc khảo đang chờ xử lý.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.GRADE_APPEAL_REVIEW,
            now,
        });
    }

    const updated = await db.defenseGradeAppeal.update({
        where: { id: appealId },
        data: {
            status: 'UNDER_REVIEW',
            academicAffairsReviewedById: actor.id,
            academicAffairsNote: trimmedNote,
            academicAffairsReviewedAt: now,
        },
        include: APPEAL_INCLUDE,
    });

    await auditLog(
        actor.id,
        'DEFENSE_GRADE_APPEAL_ACADEMIC_REVIEW',
        'DefenseGradeAppeal',
        appealId,
        { previousStatus: existing.status, status: 'UNDER_REVIEW', academicAffairsNote: trimmedNote },
        req?.ip || null,
    );

    return updated;
}

async function decideGradeAppeal({ id, decision, finalDecisionNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const appealId = parseInt(id, 10);

    const normalizedDecision = String(decision || '').trim().toUpperCase();
    if (!['APPROVE_REGRADE', 'REJECT'].includes(normalizedDecision)) {
        throw new BadRequestError('Quyết định chỉ hỗ trợ APPROVE_REGRADE hoặc REJECT.');
    }

    const trimmedNote = String(finalDecisionNote || '').trim();
    if (trimmedNote.length < 5) {
        throw new BadRequestError('Vui lòng nhập nội dung quyết định phúc khảo (tối thiểu 5 ký tự).');
    }

    const existing = await db.defenseGradeAppeal.findUnique({
        where: { id: appealId },
        include: {
            registration: {
                include: {
                    topic: { select: { id: true, title: true, mentorId: true } },
                    defenseResult: true,
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn phúc khảo điểm.');
    if (!['PENDING', 'UNDER_REVIEW'].includes(existing.status)) {
        throw new ConflictError('Đơn phúc khảo đã được ra quyết định trước đó.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.GRADE_APPEAL_DECIDE,
            now,
        });
    }

    if (normalizedDecision === 'REJECT') {
        const updated = await db.defenseGradeAppeal.update({
            where: { id: appealId },
            data: {
                status: 'REJECTED',
                finalReviewedById: actor.id,
                finalReviewedAt: now,
                finalDecisionNote: trimmedNote,
            },
            include: APPEAL_INCLUDE,
        });

        await auditLog(
            actor.id,
            'DEFENSE_GRADE_APPEAL_REJECT',
            'DefenseGradeAppeal',
            appealId,
            { previousStatus: existing.status, status: 'REJECTED', finalDecisionNote: trimmedNote },
            req?.ip || null,
        );

        await safeNotify(
            {
                userId: existing.studentId,
                title: 'Đơn phúc khảo điểm bảo vệ bị bác',
                content: `Giám đốc chương trình đã bác đơn phúc khảo điểm bảo vệ. Lý do: ${trimmedNote}`,
                type: 'GRADE',
                referenceUrl: '/student/grades',
                dedupeKey: `grade-appeal-reject:${appealId}:stu:${existing.studentId}`,
            },
            'decideGradeAppeal',
        );
        return updated;
    }

    const updated = await db.$transaction(async (tx) => {
        if (existing.registration?.defenseResult) {
            await tx.defenseResult.update({
                where: { registrationId: existing.registrationId },
                data: { scoreLocked: false },
            });
        }

        if (tx.defenseMemberScore?.updateMany) {
            await tx.defenseMemberScore.updateMany({
                where: { registrationId: existing.registrationId, isEffective: true },
                data: {
                    scoreLocked: false,
                    reopenedAt: now,
                    reopenedById: actor.id,
                    reopenReason: trimmedNote,
                },
            });
        }

        return tx.defenseGradeAppeal.update({
            where: { id: appealId },
            data: {
                status: 'APPROVED_REGRADE',
                finalReviewedById: actor.id,
                finalReviewedAt: now,
                finalDecisionNote: trimmedNote,
            },
            include: APPEAL_INCLUDE,
        });
    });

    await auditLog(
        actor.id,
        'DEFENSE_GRADE_APPEAL_APPROVE_REGRADE',
        'DefenseGradeAppeal',
        appealId,
        { previousStatus: existing.status, status: 'APPROVED_REGRADE', finalDecisionNote: trimmedNote },
        req?.ip || null,
    );

    const recipients = [
        {
            userId: existing.studentId,
            title: 'Đơn phúc khảo điểm bảo vệ đã được chấp thuận',
            content: `Giám đốc chương trình đã chấp thuận đơn phúc khảo và mở khóa bảng điểm để hội đồng chấm thẩm định lại.`,
            type: 'GRADE',
            referenceUrl: '/student/grades',
            dedupeKey: `grade-appeal-approve:${appealId}:stu:${existing.studentId}`,
        },
    ];
    if (existing.registration?.topic?.mentorId) {
        recipients.push({
            userId: existing.registration.topic.mentorId,
            title: 'Đơn phúc khảo điểm của sinh viên được chấp thuận',
            content: `Hồ sơ "${existing.registration.topic?.title || ''}" đã được mở khóa bảng điểm để phúc khảo.`,
            type: 'GRADE',
            referenceUrl: '/lecturer/students',
            dedupeKey: `grade-appeal-approve:${appealId}:mentor:${existing.registration.topic.mentorId}`,
        });
    }
    await safeNotifyMany(recipients, 'decideGradeAppeal');

    return updated;
}

async function resolveGradeAppeal({ id, updatedScoreSnapshot, finalDecisionNote, actor, req = null }, options = {}) {
    const db = options.db || prisma;
    const now = options.now || new Date();
    const appealId = parseInt(id, 10);

    const existing = await db.defenseGradeAppeal.findUnique({
        where: { id: appealId },
        include: {
            registration: {
                include: {
                    defenseResult: true,
                    archive: true,
                },
            },
        },
    });
    if (!existing) throw new NotFoundError('Không tìm thấy đơn phúc khảo điểm.');
    if (existing.status !== 'APPROVED_REGRADE') {
        throw new ConflictError('Chỉ có thể hoàn tất đơn phúc khảo đang ở trạng thái đã mở khóa chấm lại.');
    }
    if (actor?.id) {
        await validateAcademicScope(db, {
            actorId: actor.id,
            registrationId: existing.registrationId,
            capabilityCode: PERMISSIONS.GRADE_APPEAL_DECIDE,
            now,
        });
    }

    let parsedScore = null;
    if (updatedScoreSnapshot !== undefined && updatedScoreSnapshot !== null && updatedScoreSnapshot !== '') {
        parsedScore = Number(updatedScoreSnapshot);
        if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 10) {
            throw new BadRequestError('Điểm sau phúc khảo phải nằm trong khoảng 0 đến 10.');
        }
    }

    const resolvedNote = String(finalDecisionNote || '').trim() || existing.finalDecisionNote;

    const updated = await db.$transaction(async (tx) => {
        if (parsedScore !== null) {
            const roundedScore = Math.round(parsedScore * 10) / 10;

            if (existing.registration?.defenseResult && tx.defenseResult?.update) {
                await tx.defenseResult.update({
                    where: { registrationId: existing.registrationId },
                    data: {
                        finalScore: roundedScore,
                        roundedFinalScore: roundedScore,
                        scoreLocked: true,
                        lockedAt: now,
                        lockedBy: actor.id,
                    },
                });
            }

            const newRegStatus = roundedScore >= 5.0 ? 'DEFENSE_PASSED' : 'DEFENSE_FAILED';
            const currentRegStatus = existing.registration?.status;
            if (currentRegStatus === 'COMPLETED' && currentRegStatus !== newRegStatus) {
                throw new ConflictError('Hồ sơ đã hoàn tất lưu chiểu (COMPLETED), không thể thay đổi trực tiếp trạng thái qua phúc khảo.');
            }
            const canUpdateRegStatus = Boolean(
                currentRegStatus
                && currentRegStatus !== newRegStatus
                && ['DEFENSE_FAILED', 'DEFENSE_PASSED', 'AWAITING_FINAL_APPROVAL'].includes(currentRegStatus),
            );

            if (canUpdateRegStatus && tx.topicRegistration?.update) {
                const prevVersion = existing.registration.stateVersion || 0;
                await tx.topicRegistration.update({
                    where: { id: existing.registrationId },
                    data: {
                        status: newRegStatus,
                        stateVersion: { increment: 1 },
                    },
                });

                if (tx.registrationStateHistory?.create) {
                    await tx.registrationStateHistory.create({
                        data: {
                            registrationId: existing.registrationId,
                            fromStatus: currentRegStatus,
                            toStatus: newRegStatus,
                            fromStateVersion: prevVersion,
                            toStateVersion: prevVersion + 1,
                            actorId: actor.id,
                            reason: resolvedNote || `Cập nhật kết quả sau phúc khảo điểm (${roundedScore.toFixed(1)})`,
                            reference: { gradeAppealId: appealId, updatedScore: roundedScore },
                        },
                    });
                }
            }

            if (currentRegStatus === 'DEFENSE_FAILED' && newRegStatus === 'DEFENSE_PASSED' && tx.projectArchive?.upsert) {
                const windowClosesAt = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
                await tx.projectArchive.upsert({
                    where: { registrationId: existing.registrationId },
                    create: {
                        registrationId: existing.registrationId,
                        status: 'ARCHIVE_INCOMPLETE',
                        windowClosesAt,
                        windowClosedAt: null,
                    },
                    update: {
                        windowClosesAt,
                        windowClosedAt: null,
                    },
                });
            }
        } else if (existing.registration?.defenseResult && tx.defenseResult?.update) {
            await tx.defenseResult.update({
                where: { registrationId: existing.registrationId },
                data: {
                    scoreLocked: true,
                    lockedAt: now,
                    lockedBy: actor.id,
                },
            });
        }

        if (tx.defenseMemberScore?.updateMany) {
            await tx.defenseMemberScore.updateMany({
                where: { registrationId: existing.registrationId, isEffective: true },
                data: { scoreLocked: true },
            });
        }

        return tx.defenseGradeAppeal.update({
            where: { id: appealId },
            data: {
                status: 'RESOLVED',
                updatedScoreSnapshot: parsedScore,
                finalReviewedById: actor.id,
                finalReviewedAt: now,
                finalDecisionNote: resolvedNote,
            },
            include: APPEAL_INCLUDE,
        });
    });

    await auditLog(
        actor.id,
        'DEFENSE_GRADE_APPEAL_RESOLVE',
        'DefenseGradeAppeal',
        appealId,
        { previousStatus: existing.status, status: 'RESOLVED', updatedScoreSnapshot: parsedScore },
        req?.ip || null,
    );

    await safeNotify(
        {
            userId: existing.studentId,
            title: 'Đã hoàn tất xử lý phúc khảo điểm bảo vệ',
            content: parsedScore !== null
                ? `Kết quả phúc khảo đã được chốt với điểm cập nhật: ${parsedScore.toFixed(1)} / 10.`
                : 'Kết quả phúc khảo điểm bảo vệ đã được hoàn tất.',
            type: 'GRADE',
            referenceUrl: '/student/grades',
            dedupeKey: `grade-appeal-resolve:${appealId}:stu:${existing.studentId}`,
        },
        'resolveGradeAppeal',
    );

    return updated;
}

module.exports = {
    createGradeAppeal,
    listGradeAppeals,
    recordAcademicReview,
    decideGradeAppeal,
    resolveGradeAppeal,
};


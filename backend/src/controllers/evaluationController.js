const prisma = require('../config/database');
const { auditLog } = require('../services/auditLogService');
const { safeNotify, safeNotifyMany } = require('../services/notificationService');
const UploadService = require('../services/uploadService');
const { generateScoreSheetPdfBuffer } = require('../services/scoreSheetPdfService');
const { reviewBM01, submitBM01Initial, submitBM01Revision } = require('../services/bm01WorkflowService');
const { submitBM04 } = require('../services/bm04WorkflowService');
const {
    issueCheckpoint,
    signCheckpoint,
    handleSignatureOverdue,
    submitSignatureAppeal,
    reviewSignatureAppeal,
} = require('../services/checkpointWorkflowService');
const { WorkflowTransitionError } = require('../services/registrationTransitionService');
const {
    RUBRIC_V1,
    resolveActiveScoringMembers,
    resolveRubricForRegistration,
    formatRubricPayload,
    saveMemberScoreSheet,
    lockDefenseScores,
    lockMemberScoreSheet,
    markStudentAbsentByChairman,
    lockDefenseScoreBookByChairman,
    returnScoreBookBeforePublication,
} = require('../services/defenseScoringService');
const { approveDefenseResult, createResultPublication, getEligibleApprovals, listResultPublications, getDefenseResultApproval, getStudentPublishedResult } = require('../services/defenseResultPublicationService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const { ADVISOR_SCORE_WEIGHT, COUNCIL_SCORE_WEIGHT } = require('../utils/defenseScoreFormula');

const getRequestIp = (req) => req.ip || req.headers['x-forwarded-for'] || null;
const getIdempotencyKey = (req) => req.get?.('Idempotency-Key') || req.headers?.['idempotency-key'];
const sendWorkflowError = (res, error) => {
    if (error instanceof WorkflowTransitionError) {
        return res.status(error.status).json({ success: false, code: error.code, message: error.message });
    }
    return false;
};
const DEFENSE_CENTER_TABS = ['PENDING_ASSIGNMENT', 'ASSIGNED_COUNCIL', 'AWAITING_GRADING', 'COMPLETED'];
const DEFENSE_ELIGIBLE_STATUSES = [
    'DEFENSE_READY',
    'ELIGIBLE_BY_INSTITUTE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'COMPLETED',
    'DEFENDED',
    'SUBMITTED',
];

const parsePositiveInt = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const supportsMemberScoresModel = Boolean(prisma?.defenseMemberScore);

const computeScoreDiscrepancy = (memberScores = [], threshold = 1.5) => {
    const valid = (memberScores || [])
        .filter((s) => s && s.isEffective !== false && s.finalScore !== null && s.finalScore !== undefined && s.finalScore !== '')
        .map((s) => Number(s.finalScore))
        .filter((n) => Number.isFinite(n));

    if (valid.length < 2) {
        return { delta: null, minScore: null, maxScore: null, threshold, hasWarning: false };
    }

    const minScore = Math.min(...valid);
    const maxScore = Math.max(...valid);
    const delta = Number((maxScore - minScore).toFixed(2));
    return {
        delta,
        minScore,
        maxScore,
        threshold,
        hasWarning: delta >= threshold,
    };
};

const computeRegistrationFinalScore = (memberScores = []) => {
    const valid = memberScores.filter(
        (row) => row && row.finalScore !== null && row.finalScore !== undefined && row.finalScore !== '' && Number.isFinite(Number(row.finalScore)),
    );
    if (!valid.length) return null;
    const avg = valid.reduce((sum, row) => sum + Number(row.finalScore), 0) / valid.length;
    return round2(avg);
};

const getTargetSemesterForDefenseCenter = async (semesterIdRaw) => {
    const semesterId = parsePositiveInt(semesterIdRaw);
    if (semesterId) {
        const selected = await prisma.semester.findUnique({
            where: { id: semesterId },
            select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true },
        });
        return selected;
    }

    const now = new Date();
    const active = await prisma.semester.findFirst({
        where: {
            startDate: { lte: now },
            endDate: { gte: now },
        },
        orderBy: { startDate: 'desc' },
        select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true },
    });

    if (active) return active;

    const latestFinished = await prisma.semester.findFirst({
        where: { endDate: { lt: now } },
        orderBy: { endDate: 'desc' },
        select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true },
    });

    if (latestFinished) return latestFinished;

    return prisma.semester.findFirst({
        orderBy: { endDate: 'desc' },
        select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true },
    });
};

const resolveDefenseCenterStage = (registration) => {
    if (registration.defenseResult?.finalScore !== null && registration.defenseResult?.finalScore !== undefined) return 'COMPLETED';
    const effectiveCouncilId = registration.defenseCouncilId || registration.councilId;
    if (!effectiveCouncilId) return 'PENDING_ASSIGNMENT';

    const now = Date.now();
    const councilDefenseDate = registration.defenseCouncil?.defenseDate || registration.council?.defenseDate;
    const councilDefenseTime = councilDefenseDate ? new Date(councilDefenseDate).getTime() : null;
    const semesterDefenseTime = registration.topic?.semester?.defenseDate
        ? new Date(registration.topic.semester.defenseDate).getTime()
        : null;
    const expectedDefenseTime = councilDefenseTime || semesterDefenseTime;

    if (registration.status === 'DEFENDED') return 'AWAITING_GRADING';
    if (expectedDefenseTime && expectedDefenseTime <= now) return 'AWAITING_GRADING';

    return 'ASSIGNED_COUNCIL';
};

const getMyGrades = async (req, res, next) => {
    try {
        const studentId = req.user.id;

        const registrations = await prisma.topicRegistration.findMany({
            where: { studentId },
            include: {
                topic: {
                    include: { mentor: { select: { fullName: true } } },
                },
                council: {
                    include: {
                        members: {
                            include: {
                                lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true } },
                            },
                        },
                    },
                },
                defenseCouncil: {
                    include: {
                        members: {
                            include: {
                                lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true } },
                            },
                        },
                    },
                },
                outlineCouncil: {
                    include: {
                        members: {
                            include: {
                                lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true } },
                            },
                        },
                    },
                },
                defenseResult: {
                    include: { evaluator: { select: { fullName: true, role: true } } },
                },
                archive: true,
                memberScores: {
                    select: {
                        evaluatorId: true,
                        finalScore: true,
                        scoreLocked: true,
                        comments: true,
                        updatedAt: true,
                        evaluator: { select: { id: true, fullName: true } },
                    },
                },
                resultPublicationItems: {
                    include: {
                        publication: {
                            select: { id: true, semesterId: true, type: true, publishedAt: true },
                        },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        const isResultPublished = async (reg) => {
            if (Array.isArray(reg.resultPublicationItems) && reg.resultPublicationItems.length > 0) {
                const found = reg.resultPublicationItems.find((item) => {
                    const pub = item.publication;
                    if (!pub) return false;
                    const validSemester = !reg.semesterId || !pub.semesterId || reg.semesterId === pub.semesterId;
                    const validType = ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'].includes(pub.type);
                    return validSemester && validType;
                });
                return found || null;
            }

            if (prisma.resultPublicationItem?.findFirst) {
                try {
                    const item = await prisma.resultPublicationItem.findFirst({
                        where: {
                            registrationId: reg.id,
                            publication: {
                                type: { in: ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'] },
                            },
                        },
                        include: { publication: true },
                    });
                    if (item && item.publication) {
                        const validSemester = !reg.semesterId || !item.publication.semesterId || reg.semesterId === item.publication.semesterId;
                        const validType = ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'].includes(item.publication.type);
                        return validSemester && validType ? item : null;
                    }
                } catch (_) {
                    return null;
                }
            }

            return null;
        };

        const sanitized = await Promise.all(
            registrations.map(async (reg) => {
                const publishedItem = await isResultPublished(reg);
                const { resultPublicationItems, ...rest } = reg;
                if (!publishedItem) {
                    return {
                        ...rest,
                        defenseResult: null,
                        memberScores: [],
                        isPublished: false,
                    };
                }
                const formattedDefenseResult = rest.defenseResult ? {
                    ...rest.defenseResult,
                    finalScore: publishedItem.finalScoreSnapshot != null
                        ? Number(publishedItem.finalScoreSnapshot)
                        : (rest.defenseResult.roundedFinalScore != null ? Number(rest.defenseResult.roundedFinalScore) : rest.defenseResult.finalScore),
                    advisorScoreSnapshot: publishedItem.advisorScoreSnapshot != null
                        ? Number(publishedItem.advisorScoreSnapshot)
                        : (rest.defenseResult.advisorScoreSnapshot != null ? Number(rest.defenseResult.advisorScoreSnapshot) : null),
                    councilAverageScore: publishedItem.councilAverageScoreSnapshot != null
                        ? Number(publishedItem.councilAverageScoreSnapshot)
                        : (rest.defenseResult.councilAverageScore != null ? Number(rest.defenseResult.councilAverageScore) : null),
                    advisorWeight: rest.defenseResult.advisorWeight ?? ADVISOR_SCORE_WEIGHT,
                    councilWeight: rest.defenseResult.councilWeight ?? COUNCIL_SCORE_WEIGHT,
                } : null;

                return {
                    ...rest,
                    topic: {
                        ...rest.topic,
                        title: publishedItem.topicTitleSnapshot || rest.topic?.title,
                    },
                    defenseResult: formattedDefenseResult,
                    isPublished: true,
                };
            })
        );

        res.json({ success: true, data: sanitized });
    } catch (error) {
        next(error);
    }
};

const getGradingStudents = async (req, res, next) => {
    try {
        const { role, id: userId } = req.user;
        const { semesterId, projectCatalogId, councilId } = req.query;

        const where = {
            status: { in: DEFENSE_ELIGIBLE_STATUSES },
        };

        const andConditions = [];

        if (role === 'LECTURER') {
            andConditions.push({
                OR: [
                    { council: { members: { some: { lecturerId: userId, isActive: true } } } },
                    { defenseCouncil: { members: { some: { lecturerId: userId, isActive: true } } } },
                ],
            });
        }

        const parsedSemesterId = parsePositiveInt(semesterId);
        if (parsedSemesterId) where.semesterId = parsedSemesterId;

        const parsedCouncilId = parsePositiveInt(councilId);
        if (parsedCouncilId) {
            andConditions.push({
                OR: [
                    { councilId: parsedCouncilId },
                    { defenseCouncilId: parsedCouncilId },
                ],
            });
        }

        if (andConditions.length > 0) {
            where.AND = andConditions;
        }

        const parsedProjectCatalogId = parsePositiveInt(projectCatalogId);
        if (parsedProjectCatalogId) {
            where.topic = {
                ...(where.topic || {}),
                projectCatalogId: parsedProjectCatalogId,
            };
        }

        const registrations = await prisma.topicRegistration.findMany({
            where,
            include: {
                student: { select: { id: true, fullName: true, code: true } },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        projectCatalogId: true,
                        projectCatalog: { select: { id: true, code: true, name: true } },
                        semester: { select: { id: true, name: true, status: true } },
                    },
                },
                defenseResult: true,
                bm04Evaluation: {
                    select: {
                        id: true,
                        advisorScore: true,
                        status: true,
                        isLocked: true,
                        signedAt: true,
                    },
                },
                ...(supportsMemberScoresModel
                    ? { memberScores: { select: { id: true, evaluatorId: true, finalScore: true, scoreLocked: true } } }
                    : {}),
                council: {
                    select: {
                        id: true,
                        name: true,
                        defenseDate: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                lecturer: { select: { fullName: true, code: true } },
                            },
                        },
                    },
                },
                defenseCouncil: {
                    select: {
                        id: true,
                        name: true,
                        defenseDate: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                lecturer: { select: { fullName: true, code: true } },
                            },
                        },
                    },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        const enhanced = registrations.map((reg) => ({
            ...reg,
            effectiveTitle: reg.adjustedTitle || reg.topic?.title || '',
            council: reg.defenseCouncil || reg.council,
            gradingStatus: supportsMemberScoresModel
                ? (reg.memberScores?.length ? 'Đã chấm' : 'Chưa chấm')
                : (reg.defenseResult ? 'Đã chấm' : 'Chưa chấm'),
            finalScore: supportsMemberScoresModel
                ? (reg.defenseResult?.finalScore ?? computeRegistrationFinalScore(reg.memberScores || []))
                : (reg.defenseResult?.finalScore ?? null),
            scoreLocked: Boolean(reg.defenseResult?.scoreLocked),
            isScoreBookLocked: Boolean(reg.defenseResult?.scoreLocked),
            advisorScore: reg.defenseResult?.advisorScoreSnapshot ?? reg.bm04Evaluation?.advisorScore ?? null,
            councilAverageScore: reg.defenseResult?.councilAverageScore ?? null,
            advisorWeight: reg.defenseResult?.advisorWeight ?? ADVISOR_SCORE_WEIGHT,
            councilWeight: reg.defenseResult?.councilWeight ?? COUNCIL_SCORE_WEIGHT,
            rawAverageScore: reg.defenseResult?.rawAverageScore ?? null,
            roundedFinalScore: reg.defenseResult?.roundedFinalScore ?? null,
            attendanceStatus: reg.defenseResult?.attendanceStatus || 'PRESENT',
            absentMinutesText: reg.defenseResult?.absentMinutesText || null,
        }));

        res.json({ success: true, data: enhanced });
    } catch (error) {
        next(error);
    }
};

const getAdminDefenseCenter = async (req, res, next) => {
    try {
        const {
            semesterId,
            projectCatalogId,
            councilId,
            mentorId,
            search,
            tab,
            grade,
            onlyDiscrepancy,
            page,
            pageSize,
        } = req.query;
        const targetSemester = await getTargetSemesterForDefenseCenter(semesterId);

        if (!targetSemester) {
            if (semesterId !== undefined && semesterId !== null && String(semesterId).trim() !== '') {
                return res.status(404).json({ success: false, message: 'Không tìm thấy học kỳ phù hợp.' });
            }
            return res.json({
                success: true,
                data: [],
                meta: {
                    targetSemester: null,
                    total: 0,
                    councils: [],
                    summary: {
                        total: 0,
                        gradedCount: 0,
                        lockedCount: 0,
                        avgScore: '—',
                        excellentCount: 0,
                        discrepancyCount: 0,
                        awaitingApprovalCount: 0,
                        approvedOrPublishedCount: 0,
                        missingMinutesCount: 0,
                    },
                    counts: {
                        all: 0,
                        awaitingGrading: 0,
                        awaitingPublish: 0,
                        completed: 0,
                        scoreLocked: 0,
                    },
                },
            });
        }

        const andConditions = [];
        const where = {
            semesterId: targetSemester.id,
            status: { in: DEFENSE_ELIGIBLE_STATUSES },
        };

        const parsedProjectCatalogId = parsePositiveInt(projectCatalogId);
        if (parsedProjectCatalogId) {
            andConditions.push({ topic: { projectCatalogId: parsedProjectCatalogId } });
        }

        const parsedCouncilId = parsePositiveInt(councilId);
        if (parsedCouncilId) {
            andConditions.push({
                OR: [
                    { councilId: parsedCouncilId },
                    { defenseCouncilId: parsedCouncilId },
                ],
            });
        }

        const parsedMentorId = parsePositiveInt(mentorId);
        if (parsedMentorId) {
            andConditions.push({ topic: { mentorId: parsedMentorId } });
        }

        if (search && String(search).trim()) {
            const keyword = String(search).trim();
            andConditions.push({
                OR: [
                    { student: { fullName: { contains: keyword, mode: 'insensitive' } } },
                    { student: { code: { contains: keyword, mode: 'insensitive' } } },
                    { topic: { title: { contains: keyword, mode: 'insensitive' } } },
                    { topic: { mentor: { fullName: { contains: keyword, mode: 'insensitive' } } } },
                ],
            });
        }

        if (andConditions.length > 0) {
            where.AND = andConditions;
        }

        const rows = await prisma.topicRegistration.findMany({
            where,
            include: {
                student: { select: { id: true, fullName: true, code: true, email: true } },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        projectCatalogId: true,
                        projectCatalog: { select: { id: true, code: true, name: true } },
                        mentor: { select: { id: true, fullName: true, code: true } },
                        semester: { select: { id: true, name: true, defenseDate: true } },
                    },
                },
                council: {
                    select: {
                        id: true,
                        name: true,
                        location: true,
                        defenseDate: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                lecturer: { select: { fullName: true, code: true } },
                            },
                        },
                    },
                },
                defenseCouncil: {
                    select: {
                        id: true,
                        name: true,
                        location: true,
                        defenseDate: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                lecturer: { select: { fullName: true, code: true } },
                            },
                        },
                    },
                },
                defenseResult: {
                    select: {
                        id: true,
                        finalScore: true,
                        councilAverageScore: true,
                        advisorScoreSnapshot: true,
                        advisorWeight: true,
                        councilWeight: true,
                        rawAverageScore: true,
                        roundedFinalScore: true,
                        attendanceStatus: true,
                        absentMinutesText: true,
                        defenseMinutes: true,
                        scoreLocked: true,
                        pdfUrl: true,
                        updatedAt: true,
                        evaluator: { select: { id: true, fullName: true } },
                    },
                },
                bm04Evaluation: {
                    select: {
                        id: true,
                        advisorScore: true,
                        status: true,
                        isLocked: true,
                        signedAt: true,
                    },
                },
                ...(supportsMemberScoresModel
                    ? {
                        memberScores: {
                            select: {
                                id: true,
                                evaluatorId: true,
                                finalScore: true,
                                scoreLocked: true,
                                isEffective: true,
                                versionNumber: true,
                                updatedAt: true,
                                evaluator: { select: { id: true, fullName: true } },
                            },
                        },
                    }
                    : {}),
            },
            orderBy: { createdAt: 'desc' },
        });

        const enriched = rows.map((registration) => {
            const effectiveCouncil = registration.defenseCouncil || registration.council;
            const stage = resolveDefenseCenterStage({ ...registration, council: effectiveCouncil });
            const gradingStatus = supportsMemberScoresModel
                ? (registration.memberScores?.length ? 'GRADED' : 'PENDING')
                : (registration.defenseResult ? 'GRADED' : 'PENDING');
            const semester = registration.topic?.semester || targetSemester;
            const finalScore = registration.defenseResult?.finalScore
                ?? (supportsMemberScoresModel ? computeRegistrationFinalScore(registration.memberScores || []) : null);
            const scoreLocked = Boolean(registration.defenseResult?.scoreLocked);
            const rawAverageScore = registration.defenseResult?.rawAverageScore ?? null;
            const roundedFinalScore = registration.defenseResult?.roundedFinalScore ?? null;
            const attendanceStatus = registration.defenseResult?.attendanceStatus || 'PRESENT';
            const absentMinutesText = registration.defenseResult?.absentMinutesText || null;
            const rawMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
                ? registration.defenseResult.defenseMinutes
                : null;
            const defenseMinutesStatus = {
                exists: Boolean(rawMinutes),
                secretaryConfirmedAt: rawMinutes?.secretaryConfirmedAt || null,
                secretaryConfirmedByName: rawMinutes?.secretaryConfirmedByName || null,
                chairApprovedAt: rawMinutes?.chairApprovedAt || null,
                chairApprovedByName: rawMinutes?.chairApprovedByName || null,
                hasRevisionRequirements: Boolean(String(rawMinutes?.revisionRequirements || '').trim()),
                revisionWindowStart: rawMinutes?.revisionWindowStart || null,
                revisionWindowEnd: rawMinutes?.revisionWindowEnd || null,
            };
            const lastMemberUpdate = ((registration.memberScores || [])).reduce((latest, row) => {
                if (!latest) return row.updatedAt;
                return new Date(row.updatedAt).getTime() > new Date(latest).getTime() ? row.updatedAt : latest;
            }, null);

            return {
                id: registration.id,
                registrationId: registration.id,
                status: registration.status,
                workflowStage: stage,
                gradingStatus,
                student: registration.student,
                topic: registration.topic,
                mentor: registration.topic?.mentor || null,
                semester,
                council: effectiveCouncil,
                defenseResult: registration.defenseResult,
                bm04Evaluation: registration.bm04Evaluation || null,
                memberScores: supportsMemberScoresModel ? (registration.memberScores || []) : [],
                scoreDiscrepancy: supportsMemberScoresModel
                    ? computeScoreDiscrepancy(registration.memberScores || [])
                    : { delta: null, minScore: null, maxScore: null, threshold: 1.5, hasWarning: false },
                advisorScore: registration.defenseResult?.advisorScoreSnapshot ?? registration.bm04Evaluation?.advisorScore ?? null,
                councilAverageScore: registration.defenseResult?.councilAverageScore ?? null,
                advisorWeight: registration.defenseResult?.advisorWeight ?? ADVISOR_SCORE_WEIGHT,
                councilWeight: registration.defenseResult?.councilWeight ?? COUNCIL_SCORE_WEIGHT,
                finalScore: finalScore ?? null,
                rawAverageScore,
                roundedFinalScore,
                attendanceStatus,
                absentMinutesText,
                defenseMinutes: rawMinutes,
                defenseMinutesStatus,
                scoreLocked,
                isScoreBookLocked: scoreLocked,
                pdfUrl: registration.defenseResult?.pdfUrl || null,
                scoredBy: supportsMemberScoresModel
                    ? (registration.memberScores?.[0]?.evaluator || registration.defenseResult?.evaluator || null)
                    : (registration.defenseResult?.evaluator || null),
                lastUpdatedAt: lastMemberUpdate || registration.defenseResult?.updatedAt || registration.updatedAt,
            };
        });

        const counts = DEFENSE_CENTER_TABS.reduce((acc, key) => {
            acc[key] = enriched.filter((item) => item.workflowStage === key).length;
            return acc;
        }, {});

        const councilsMap = new Map();
        let gradedCount = 0;
        let lockedCount = 0;
        let sumScore = 0;
        let validScores = 0;
        let excellentCount = 0;
        let discrepancyCount = 0;
        let awaitingApprovalCount = 0;
        let approvedOrPublishedCount = 0;
        let unlockedCount = 0;
        let missingMinutesCount = 0;

        for (const r of enriched) {
            if (r.council?.id && !councilsMap.has(r.council.id)) {
                councilsMap.set(r.council.id, {
                    id: r.council.id,
                    name: r.council.name,
                    location: r.council.location || null,
                    defenseDate: r.council.defenseDate || null,
                });
            }
            if (r.status === 'AWAITING_FINAL_APPROVAL') awaitingApprovalCount += 1;
            if (r.scoreLocked) lockedCount += 1;
            else unlockedCount += 1;
            if (
                r.status === 'COMPLETED'
                || r.status === 'ARCHIVED'
                || r.status === 'DEFENSE_PASSED'
                || r.status === 'DEFENSE_FAILED'
                || r.status === 'APPROVED_FOR_GRADUATION'
                || r.defenseResult?.approvalStatus === 'APPROVED'
            ) {
                approvedOrPublishedCount += 1;
            }
            if (r.gradingStatus === 'GRADED' || r.finalScore !== null) gradedCount += 1;
            if (r.finalScore !== null && !Number.isNaN(Number(r.finalScore))) {
                const s = Number(r.finalScore);
                sumScore += s;
                validScores += 1;
                if (s >= 8.5) excellentCount += 1;
            }
            if (r.scoreDiscrepancy?.hasWarning) discrepancyCount += 1;
            if (r.attendanceStatus !== 'ABSENT' && !r.defenseMinutesStatus?.chairApprovedAt) {
                missingMinutesCount += 1;
            }
        }

        const summary = {
            total: enriched.length,
            gradedCount,
            lockedCount,
            unlockedCount,
            avgScore: validScores > 0 ? (sumScore / validScores).toFixed(2) : '—',
            excellentCount,
            discrepancyCount,
            awaitingApprovalCount,
            approvedOrPublishedCount,
            missingMinutesCount,
        };

        let filtered = enriched;
        if (tab === 'approvals') {
            filtered = filtered.filter((item) => item.status === 'AWAITING_FINAL_APPROVAL');
        } else if (tab === 'unlocked') {
            filtered = filtered.filter((item) => !item.scoreLocked);
        } else if (tab === 'approved') {
            filtered = filtered.filter(
                (item) => item.status === 'COMPLETED'
                    || item.status === 'ARCHIVED'
                    || item.status === 'DEFENSE_PASSED'
                    || item.status === 'DEFENSE_FAILED'
                    || item.status === 'APPROVED_FOR_GRADUATION'
                    || item.defenseResult?.approvalStatus === 'APPROVED',
            );
        } else if (tab === 'discrepancy') {
            filtered = filtered.filter((item) => item.scoreDiscrepancy?.hasWarning);
        } else if (tab === 'missing_minutes') {
            filtered = filtered.filter(
                (item) => item.attendanceStatus !== 'ABSENT' && !item.defenseMinutesStatus?.chairApprovedAt,
            );
        } else if (tab && DEFENSE_CENTER_TABS.includes(tab)) {
            filtered = filtered.filter((item) => item.workflowStage === tab);
        }

        if (String(onlyDiscrepancy || '').toLowerCase() === 'true' || String(onlyDiscrepancy || '') === '1') {
            filtered = filtered.filter((item) => item.scoreDiscrepancy?.hasWarning);
        }

        if (grade) {
            const g = String(grade).trim().toUpperCase();
            filtered = filtered.filter((item) => {
                const s = Number(item.finalScore);
                if (item.finalScore === null || item.finalScore === undefined || Number.isNaN(s)) return false;
                if (g === 'A') return s >= 8.5;
                if (g === 'B') return s >= 7.0 && s < 8.5;
                if (g === 'C') return s < 7.0;
                return true;
            });
        }

        const totalFiltered = filtered.length;
        const parsedPage = parsePositiveInt(page);
        let responseData = filtered;
        let paginationMeta = null;

        if (parsedPage) {
            const parsedPageSize = Math.min(100, parsePositiveInt(pageSize) || 10);
            const totalPages = Math.max(1, Math.ceil(totalFiltered / parsedPageSize));
            const safePage = Math.min(parsedPage, totalPages);
            const startIndex = (safePage - 1) * parsedPageSize;
            responseData = filtered.slice(startIndex, startIndex + parsedPageSize);
            paginationMeta = {
                page: safePage,
                pageSize: parsedPageSize,
                total: totalFiltered,
                totalPages,
            };
        }

        res.json({
            success: true,
            data: responseData,
            meta: {
                targetSemester,
                counts,
                summary,
                councils: Array.from(councilsMap.values()),
                total: totalFiltered,
                ...(paginationMeta ? { pagination: paginationMeta } : {}),
            },
        });
    } catch (error) {
        next(error);
    }
};

const getScoreSheet = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        department: true,
                        studentProfile: { select: { className: true, major: true } },
                    },
                },
                semester: { select: { id: true, lockedDefenseRubricVersionId: true } },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        mentorId: true,
                        mentor: {
                            select: {
                                id: true,
                                fullName: true,
                                email: true,
                                department: true,
                                academicTitle: true,
                            },
                        },
                        semesterId: true,
                        semester: { select: { id: true, lockedDefenseRubricVersionId: true } },
                    },
                },
                defenseCouncil: {
                    include: {
                        rubricVersion: { select: { id: true, version: true } },
                        semester: { select: { id: true, lockedDefenseRubricVersionId: true } },
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                isActive: true,
                                isScoringMember: true,
                                lecturer: { select: { fullName: true } },
                            },
                        },
                    },
                },
                council: {
                    include: {
                        rubricVersion: { select: { id: true, version: true } },
                        semester: { select: { id: true, lockedDefenseRubricVersionId: true } },
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                isActive: true,
                                isScoringMember: true,
                                lecturer: { select: { fullName: true } },
                            },
                        },
                    },
                },
                defenseResult: true,
                archive: true,
                bm04Evaluation: true,
                bm03Record: {
                    select: {
                        id: true,
                        finalConclusion: true,
                        advisorSignedAt: true,
                        studentAckStatus: true,
                        finalPdfFileUrl: true,
                        finalPdfAssetId: true,
                    },
                },
                bm03StageEvaluations: {
                    orderBy: { evaluatedAt: 'desc' },
                    select: {
                        id: true,
                        stage: true,
                        decision: true,
                        comments: true,
                        evaluatedAt: true,
                    },
                },
                checkpointEvaluations: {
                    orderBy: [{ checkpointNo: 'asc' }, { attemptNo: 'desc' }],
                    select: {
                        id: true,
                        checkpointNo: true,
                        conclusion: true,
                        comments: true,
                        mentorSignedAt: true,
                        studentSignedAt: true,
                    },
                },
                _count: {
                    select: {
                        bm03MeetingEntries: true,
                        meetingLogs: true,
                    },
                },
                bm03MeetingEntries: {
                    orderBy: [{ meetingDate: 'asc' }, { createdAt: 'asc' }],
                    select: {
                        id: true,
                        versionNumber: true,
                        meetingDate: true,
                        meetingMode: true,
                        locationOrLink: true,
                        discussionContent: true,
                        studentCompletedWork: true,
                        remainingIssues: true,
                        nextTasks: true,
                        progressRating: true,
                        advisorSignedAt: true,
                        isLocked: true,
                    },
                },
                meetingLogs: {
                    orderBy: [{ meetingDate: 'asc' }, { createdAt: 'asc' }],
                    select: {
                        id: true,
                        meetingDate: true,
                        meetingType: true,
                        studentWorkSummary: true,
                        nextPlan: true,
                        supervisorNotes: true,
                    },
                },
                documentVersions: {
                    orderBy: [{ documentType: 'asc' }, { versionNumber: 'desc' }],
                },
                memberScores: {
                    include: {
                        criterionScores: { orderBy: { criterionCode: 'asc' } },
                        evaluator: { select: { id: true, fullName: true } },
                    },
                },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký đề tài.' });
        }

        const effectiveCouncil = registration.defenseCouncil || registration.council;
        const effectiveMembers = effectiveCouncil?.members || [];
        const activeScoringMembers = resolveActiveScoringMembers(effectiveCouncil);
        const activeScoringLecturerIds = new Set(activeScoringMembers.map((m) => m.lecturerId));
        const activeScorerCount = activeScoringMembers.length;

        const hasGlobalGradingOversight = hasAnyCapability(req.user, [
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.DEFENSE_RESULT_APPROVE,
            PERMISSIONS.RESULT_PUBLICATION_PUBLISH,
            PERMISSIONS.RESULT_LOCK,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);

        const isActiveCouncilMember = effectiveMembers.some(
            (m) => m.lecturerId === req.user.id && m.isActive !== false,
        );

        if (!hasGlobalGradingOversight && !isActiveCouncilMember) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không phải thành viên đang hoạt động của hội đồng bảo vệ được gán cho hồ sơ này.',
            });
        }

        const requestedEvaluatorId = parsePositiveInt(req.query.evaluatorId);
        const councilMemberIds = new Set(effectiveMembers.map((m) => m.lecturerId));
        const evaluatorId = hasGlobalGradingOversight && requestedEvaluatorId && councilMemberIds.has(requestedEvaluatorId)
            ? requestedEvaluatorId
            : req.user.id;

        if (!hasGlobalGradingOversight && evaluatorId !== req.user.id) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xem phiếu điểm này.' });
        }

        const currentMemberScore = (registration.memberScores || []).find((row) => row.evaluatorId === evaluatorId) || null;
        const roleInCouncil = effectiveMembers.find((m) => m.lecturerId === evaluatorId)?.roleInCouncil || null;
        const finalScore = registration.defenseResult?.finalScore ?? null;
        const scoreLocked = currentMemberScore?.scoreLocked || false;

        const lockedScorerCount = (registration.memberScores || []).filter(
            (row) => row.isEffective !== false && row.scoreLocked === true && activeScoringLecturerIds.has(row.evaluatorId),
        ).length;

        const resolvedRubric = await resolveRubricForRegistration(registration);
        const rubricPayload = formatRubricPayload(resolvedRubric);

        const docVersions = Array.isArray(registration.documentVersions) ? registration.documentVersions : [];
        const pickLatestDoc = (docType) => docVersions.find((v) => v.documentType === docType) || null;
        const archive = registration.archive || null;

        const latestPdf = pickLatestDoc('REPORT_PDF');
        const latestWord = pickLatestDoc('REPORT_WORD');
        const latestSlide = pickLatestDoc('SLIDE_PPTX');
        const latestVideo = pickLatestDoc('DEMO_VIDEO');

        const legacyReportUrl = archive?.reportFileUrl || null;
        const legacyReportName = archive?.reportFileName || null;
        const isLegacyWord = Boolean(legacyReportUrl && /\.(doc|docx)(\?.*)?$/i.test(legacyReportUrl));

        const reportPdf = latestPdf
            ? { assetId: latestPdf.assetId || null, fileUrl: latestPdf.fileUrl, fileName: latestPdf.fileName, versionNumber: latestPdf.versionNumber, uploadedAt: latestPdf.uploadedAt }
            : (archive?.reportPdfFileUrl
                ? { fileUrl: archive.reportPdfFileUrl, fileName: archive.reportPdfFileName || 'Bao_cao.pdf', versionNumber: null, uploadedAt: archive.submittedAt }
                : (!isLegacyWord && legacyReportUrl
                    ? { fileUrl: legacyReportUrl, fileName: legacyReportName || 'Bao_cao.pdf', versionNumber: null, uploadedAt: archive.submittedAt }
                    : null));

        const reportWord = latestWord
            ? { assetId: latestWord.assetId || null, fileUrl: latestWord.fileUrl, fileName: latestWord.fileName, versionNumber: latestWord.versionNumber, uploadedAt: latestWord.uploadedAt }
            : (archive?.reportWordFileUrl
                ? { fileUrl: archive.reportWordFileUrl, fileName: archive.reportWordFileName || 'Bao_cao.docx', versionNumber: null, uploadedAt: archive.submittedAt }
                : (isLegacyWord && legacyReportUrl
                    ? { fileUrl: legacyReportUrl, fileName: legacyReportName || 'Bao_cao.docx', versionNumber: null, uploadedAt: archive.submittedAt }
                    : null));

        const slide = latestSlide
            ? { assetId: latestSlide.assetId || null, fileUrl: latestSlide.fileUrl, fileName: latestSlide.fileName, versionNumber: latestSlide.versionNumber, uploadedAt: latestSlide.uploadedAt }
            : (archive?.slideFileUrl
                ? { fileUrl: archive.slideFileUrl, fileName: archive.slideFileName || 'Slide.pptx', versionNumber: null, uploadedAt: archive.submittedAt }
                : null);

        const demoVideo = latestVideo
            ? { assetId: latestVideo.assetId || null, fileUrl: latestVideo.demoVideoExternalUrl || latestVideo.fileUrl, fileName: latestVideo.fileName, versionNumber: latestVideo.versionNumber, uploadedAt: latestVideo.uploadedAt }
            : (archive?.demoVideoUrl
                ? { fileUrl: archive.demoVideoUrl, fileName: 'Video demo', versionNumber: null, uploadedAt: archive.submittedAt }
                : null);

        const bm04 = registration.bm04Evaluation
            ? {
                id: registration.bm04Evaluation.id,
                status: registration.bm04Evaluation.status,
                conclusion: registration.bm04Evaluation.conclusion,
                programOutcome: registration.bm04Evaluation.programOutcome,
                defenseRecommendation: registration.bm04Evaluation.defenseRecommendation,
                thesisFormatScore: registration.bm04Evaluation.thesisFormatScore,
                researchContentScore: registration.bm04Evaluation.researchContentScore,
                applicabilityScore: registration.bm04Evaluation.applicabilityScore,
                attitudeScore: registration.bm04Evaluation.attitudeScore,
                advisorScore: registration.bm04Evaluation.advisorScore ?? null,
                generalNotes: registration.bm04Evaluation.generalNotes,
                finalPdfFileUrl: registration.bm04Evaluation.finalPdfFileUrl || null,
                finalPdfAssetId: registration.bm04Evaluation.finalPdfAssetId || null,
                signedAt: registration.bm04Evaluation.signedAt || null,
                isLocked: Boolean(registration.bm04Evaluation.isLocked),
            }
            : null;

        const effectiveTitle = registration.adjustedTitle || registration.topic?.title || '';
        const stageEvals = Array.isArray(registration.bm03StageEvaluations) ? registration.bm03StageEvaluations : [];
        const cpEvals = Array.isArray(registration.checkpointEvaluations) ? registration.checkpointEvaluations : [];
        const midtermStage = stageEvals.find((e) => e.stage === 'MIDTERM') || null;
        const finalStage = stageEvals.find((e) => e.stage === 'FINAL') || null;
        const cp1 = cpEvals.find((c) => c.checkpointNo === 1) || null;
        const cp2 = cpEvals.find((c) => c.checkpointNo === 2) || null;

        const rawBm03Entries = Array.isArray(registration.bm03MeetingEntries) ? registration.bm03MeetingEntries : [];
        const rawMeetingLogs = Array.isArray(registration.meetingLogs) ? registration.meetingLogs : [];
        const normalizedMeetings = rawBm03Entries.length > 0
            ? rawBm03Entries.map((m, idx) => ({
                id: m.id,
                order: idx + 1,
                meetingDate: m.meetingDate,
                meetingMode: m.meetingMode || 'IN_PERSON',
                locationOrLink: m.locationOrLink || null,
                title: m.discussionContent || `Buổi gặp #${idx + 1}`,
                content: m.studentCompletedWork || m.discussionContent || '',
                remainingIssues: m.remainingIssues || null,
                nextSteps: m.nextTasks || null,
                progressRating: m.progressRating || null,
                advisorSignedAt: m.advisorSignedAt || null,
                isLocked: Boolean(m.isLocked),
            }))
            : rawMeetingLogs.map((m, idx) => ({
                id: m.id,
                order: idx + 1,
                meetingDate: m.meetingDate,
                meetingMode: m.meetingType || 'LAB',
                locationOrLink: null,
                title: m.studentWorkSummary || `Buổi gặp #${idx + 1}`,
                content: m.studentWorkSummary || '',
                remainingIssues: m.supervisorNotes || null,
                nextSteps: m.nextPlan || null,
                progressRating: null,
                advisorSignedAt: null,
                isLocked: false,
            }));

        const bm03Summary = (registration.bm03Record || stageEvals.length > 0 || cpEvals.length > 0 || normalizedMeetings.length > 0 || (registration._count?.bm03MeetingEntries || registration._count?.meetingLogs || 0) > 0)
            ? {
                meetingCount: normalizedMeetings.length || registration._count?.bm03MeetingEntries || registration._count?.meetingLogs || 0,
                meetings: normalizedMeetings,
                finalConclusion: registration.bm03Record?.finalConclusion || null,
                advisorSignedAt: registration.bm03Record?.advisorSignedAt || null,
                studentAckStatus: registration.bm03Record?.studentAckStatus || null,
                finalPdfFileUrl: registration.bm03Record?.finalPdfFileUrl || null,
                finalPdfAssetId: registration.bm03Record?.finalPdfAssetId || null,
                midterm: midtermStage
                    ? {
                        conclusion: midtermStage.decision,
                        comments: midtermStage.comments || null,
                        evaluatedAt: midtermStage.evaluatedAt || null,
                    }
                    : (cp1
                        ? {
                            conclusion: cp1.conclusion,
                            comments: cp1.comments || null,
                            evaluatedAt: cp1.mentorSignedAt || null,
                        }
                        : null),
                final: finalStage
                    ? {
                        conclusion: finalStage.decision,
                        comments: finalStage.comments || null,
                        evaluatedAt: finalStage.evaluatedAt || null,
                    }
                    : (cp2
                        ? {
                            conclusion: cp2.conclusion,
                            comments: cp2.comments || null,
                            evaluatedAt: cp2.mentorSignedAt || null,
                        }
                        : null),
            }
            : null;

        let councilQueue = [];
        if (effectiveCouncil?.id && typeof prisma.topicRegistration?.findMany === 'function') {
            try {
                const queueRows = await prisma.topicRegistration.findMany({
                    where: {
                        OR: [
                            { defenseCouncilId: effectiveCouncil.id },
                            { councilId: effectiveCouncil.id },
                        ],
                    },
                    select: {
                        id: true,
                        defenseSessionShift: true,
                        defenseOrderInShift: true,
                        student: { select: { id: true, fullName: true, code: true } },
                        defenseResult: { select: { attendanceStatus: true, scoreLocked: true, finalScore: true } },
                        memberScores: {
                            where: { isEffective: true, evaluatorId },
                            select: { evaluatorId: true, scoreLocked: true, finalScore: true },
                        },
                    },
                    orderBy: [
                        { defenseSessionShift: 'asc' },
                        { defenseOrderInShift: 'asc' },
                        { id: 'asc' },
                    ],
                });
                councilQueue = (queueRows || []).map((row) => {
                    const mine = (row.memberScores || [])[0] || null;
                    return {
                        id: row.id,
                        studentName: row.student?.fullName || `SV #${row.id}`,
                        studentCode: row.student?.code || '',
                        defenseShift: row.defenseSessionShift || null,
                        orderInShift: row.defenseOrderInShift || null,
                        attendanceStatus: row.defenseResult?.attendanceStatus || 'PRESENT',
                        isScoreBookLocked: Boolean(row.defenseResult?.scoreLocked),
                        myScoreLocked: Boolean(mine?.scoreLocked),
                        myFinalScore: mine?.finalScore ?? null,
                    };
                });
            } catch (_) {
                councilQueue = [];
            }
        }

        const councilSummary = effectiveCouncil
            ? {
                id: effectiveCouncil.id,
                name: effectiveCouncil.name,
                location: effectiveCouncil.location || null,
                defenseDate: effectiveCouncil.defenseDate || null,
                decisionNumber: registration.decisionNumber || null,
            }
            : null;

        const defenseMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
            ? registration.defenseResult.defenseMinutes
            : null;
        const defenseMinutesStatus = {
            exists: Boolean(defenseMinutes),
            secretaryConfirmedAt: defenseMinutes?.secretaryConfirmedAt || null,
            secretaryConfirmedByName: defenseMinutes?.secretaryConfirmedByName || null,
            chairApprovedAt: defenseMinutes?.chairApprovedAt || null,
            chairApprovedByName: defenseMinutes?.chairApprovedByName || null,
        };

        res.json({
            success: true,
            data: {
                registration: {
                    id: registration.id,
                    status: registration.status,
                    adjustedTitle: registration.adjustedTitle || null,
                    originalTitle: registration.topic?.title || null,
                    effectiveTitle,
                    defenseSessionShift: registration.defenseSessionShift || null,
                    defenseOrderInShift: registration.defenseOrderInShift || null,
                    decisionNumber: registration.decisionNumber || null,
                    student: registration.student,
                    topic: registration.topic,
                    councilId: effectiveCouncil?.id || registration.defenseCouncilId || registration.councilId,
                    council: councilSummary,
                    defenseCouncil: councilSummary,
                },
                effectiveTitle,
                councilQueue,
                dossier: {
                    reportPdf,
                    reportWord,
                    slide,
                    demoVideo,
                    bm04,
                    bm03Summary,
                },
                rubric: rubricPayload,
                scores: currentMemberScore?.criterionScores || [],
                defenseResult: currentMemberScore || null,
                memberScores: (registration.memberScores || []).map((row) => ({
                    evaluatorId: row.evaluatorId,
                    evaluatorName: row.evaluator?.fullName || null,
                    finalScore: row.finalScore,
                    scoreLocked: row.scoreLocked,
                    isEffective: row.isEffective !== false,
                })),
                scoreDiscrepancy: computeScoreDiscrepancy(registration.memberScores || []),
                currentEvaluator: {
                    id: evaluatorId,
                    fullName: effectiveMembers.find((m) => m.lecturerId === evaluatorId)?.lecturer?.fullName || req.user.fullName || null,
                    roleInCouncil,
                },
                activeScorerCount,
                lockedScorerCount,
                finalScore,
                defenseMinutesStatus,
                scoreLocked: Boolean(scoreLocked),
            },
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const saveScoreSheet = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const { scores, criterionScores, generalComment, comments, targetRubricVersion } = req.body;
        const targetEvaluatorId = parsePositiveInt(req.body?.evaluatorId);

        if (targetEvaluatorId && targetEvaluatorId !== req.user.id) {
            return res.status(403).json({
                success: false,
                code: 'CANNOT_EDIT_OTHER_EVALUATOR_SCORE',
                message: 'Bạn không có quyền chỉnh sửa phiếu điểm của giám khảo khác.',
            });
        }

        const evaluatorId = req.user.id;
        const evaluatorRole = req.user.role;

        const saved = await saveMemberScoreSheet({
            registrationId,
            evaluatorId,
            actorId: req.user.id,
            evaluatorRole,
            actorRole: req.user.role,
            scores,
            criterionScores,
            generalComment,
            comments,
            targetRubricVersion,
        });

        // SEC-12: Do not leak defense scores to students upon saving score sheet.
        // Scores are strictly withheld until formal ResultPublication snapshot promulgation.

        await auditLog(
            req.user.id,
            'SAVE_SCORE_SHEET',
            'DefenseMemberScore',
            saved.memberScore.id,
            {
                registrationId,
                actorId: req.user.id,
                evaluatorId,
                delegatedByAdmin: req.user.id !== evaluatorId,
                rubricVersion: saved.rubricVersion,
                finalScore: saved.finalScore,
                scoredCriteriaCount: saved.scoredCriteriaCount,
                totalCriteriaCount: saved.totalCriteriaCount,
                aggregateFinalScore: saved.aggregateFinalScore,
            },
            getRequestIp(req),
        );

        return res.json({
            success: true,
            message: 'Đã lưu nháp bảng điểm.',
            data: {
                memberScoreId: saved.memberScore.id,
                defenseResultId: saved.defenseResult?.id || null,
                finalScore: saved.finalScore,
                aggregateFinalScore: saved.aggregateFinalScore,
                finalScoreRaw: saved.finalScore,
                rubricVersion: saved.rubricVersion,
                scoredCriteriaCount: saved.scoredCriteriaCount,
                totalCriteriaCount: saved.totalCriteriaCount,
                scoreLocked: Boolean(saved.memberScore?.scoreLocked),
            },
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const lockMemberScore = async (req, res, next) => {
    try {
        const { registrationId, scores, criterionScores, generalComment, comments, targetRubricVersion } = req.body;
        const regId = parsePositiveInt(registrationId || req.params.id);
        if (!regId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const requestedEvaluatorId = parsePositiveInt(req.body?.evaluatorId);
        const evaluatorId = requestedEvaluatorId || req.user.id;

        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({
                success: false,
                code: 'IDEMPOTENCY_KEY_REQUIRED',
                message: 'Bắt buộc phải có Idempotency-Key header.',
            });
        }

        const result = await lockMemberScoreSheet({
            registrationId: regId,
            evaluatorId,
            actorId: req.user.id,
            actorRole: req.user.role,
            evaluatorRole: req.user.role,
            scores,
            criterionScores,
            generalComment,
            comments,
            targetRubricVersion,
            idempotencyKey,
        });

        await auditLog(
            req.user.id,
            'LOCK_MEMBER_SCORE_SHEET',
            'DefenseMemberScore',
            result.memberScoreId,
            {
                registrationId: regId,
                actorId: req.user.id,
                evaluatorId,
                finalScore: result.finalScore,
                rubricVersion: result.scoreRubricVersion,
                idempotent: result.idempotent,
            },
            getRequestIp(req),
        );

        return res.status(200).json({
            success: true,
            message: 'Đã khóa phiếu điểm cá nhân thành công.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        if (error.code === 'IDEMPOTENCY_KEY_REUSED') {
            return res.status(409).json({ success: false, code: error.code, message: error.message });
        }
        next(error);
    }
};

const remindDefenseGrading = async (req, res, next) => {
    try {
        const { registrationIds } = req.body;
        if (!Array.isArray(registrationIds) || registrationIds.length === 0) {
            return res.status(400).json({ success: false, message: 'registrationIds phải là mảng có ít nhất 1 phần tử.' });
        }

        const uniqueIds = [...new Set(
            registrationIds.map((value) => parseInt(value, 10)).filter((value) => Number.isInteger(value) && value > 0),
        )];

        if (uniqueIds.length !== registrationIds.length) {
            return res.status(400).json({ success: false, message: 'registrationIds có phần tử không hợp lệ hoặc trùng lặp.' });
        }

        const registrations = await prisma.topicRegistration.findMany({
            where: {
                id: { in: uniqueIds },
                status: { in: DEFENSE_ELIGIBLE_STATUSES },
            },
            include: {
                student: { select: { fullName: true, code: true } },
                topic: { select: { title: true } },
                defenseCouncil: {
                    select: {
                        id: true,
                        name: true,
                        members: { select: { lecturerId: true } },
                    },
                },
                council: {
                    select: {
                        id: true,
                        name: true,
                        members: { select: { lecturerId: true } },
                    },
                },
                memberScores: { select: { id: true } },
            },
        });

        let sent = 0;
        let skipped = 0;

        for (const reg of registrations) {
            const effectiveCouncil = reg.defenseCouncil || reg.council;
            const reachedLimit = (reg.memberScores || []).length >= 3;
            if (!effectiveCouncil || reachedLimit) {
                skipped += 1;
                continue;
            }

            const uniqueLecturers = [...new Set((effectiveCouncil.members || []).map((member) => member.lecturerId))];
            if (!uniqueLecturers.length) {
                skipped += 1;
                continue;
            }

            const dayKey = new Date().toISOString().slice(0, 10);
            await safeNotifyMany(
                uniqueLecturers.map((lecturerId) => ({
                    userId: lecturerId,
                    title: 'Nhắc nhập điểm bảo vệ',
                    content: `Vui lòng nhập điểm cho sinh viên ${reg.student?.fullName || 'N/A'} (${reg.student?.code || 'N/A'}) - đề tài "${reg.topic?.title || 'N/A'}" tại hội đồng ${effectiveCouncil.name}.`,
                    type: 'DEFENSE',
                    referenceUrl: '/lecturer/grading',
                    dedupeKey: `remind-defense-grading:${reg.id}:u:${lecturerId}:${dayKey}`,
                })),
                'remindDefenseGrading',
            );

            sent += 1;
        }

        await auditLog(
            req.user.id,
            'REMIND_DEFENSE_GRADING',
            'TopicRegistration',
            null,
            { registrationIds: uniqueIds, sent, skipped },
            getRequestIp(req),
        );

        res.json({
            success: true,
            message: `Đã gửi nhắc chấm điểm cho ${sent} hồ sơ.`,
            data: { sent, skipped },
        });
    } catch (error) {
        next(error);
    }
};

const markStudentAbsentAction = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }
        const { absentMinutesText } = req.body;
        const result = await markStudentAbsentByChairman({
            registrationId,
            chairmanId: req.user.id,
            absentMinutesText,
            idempotencyKey: getIdempotencyKey(req),
        });

        await auditLog(
            req.user.id,
            'MARK_STUDENT_ABSENT',
            'DefenseResult',
            result.id,
            { registrationId, absentMinutesText },
            getRequestIp(req),
        );

        return res.status(200).json({
            success: true,
            message: 'Đã xác nhận sinh viên vắng mặt bảo vệ.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const lockDefenseScoreBookAction = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const result = await lockDefenseScoreBookByChairman({
            registrationId,
            actorId: req.user.id,
            idempotencyKey: getIdempotencyKey(req),
        });

        await auditLog(
            req.user.id,
            'LOCK_DEFENSE_SCOREBOOK',
            'TopicRegistration',
            registrationId,
            { finalScore: result.finalScore, status: result.status },
            getRequestIp(req),
        );

        return res.status(200).json({
            success: true,
            message: 'Chủ tịch Hội đồng đã khóa sổ điểm thành công.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const returnScoreBookAction = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }
        const { reason, reopenMemberScoreIds } = req.body;
        const result = await returnScoreBookBeforePublication({
            registrationId,
            adminId: req.user.id,
            reason,
            reopenMemberScoreIds,
            idempotencyKey: getIdempotencyKey(req),
        });

        await auditLog(
            req.user.id,
            'RETURN_DEFENSE_SCOREBOOK',
            'DefenseScoreBookReturnLog',
            result.returnLog?.id,
            { registrationId, reason, reopenMemberScoreIds },
            getRequestIp(req),
        );

        return res.status(200).json({
            success: true,
            message: 'Admin đã trả sổ điểm về hội đồng thành công.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const setDefenseScoreLock = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.id, 10);
        const { action } = req.body;

        if (!Number.isInteger(registrationId) || registrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        if (!['LOCK', 'UNLOCK'].includes(action)) {
            return res.status(400).json({ success: false, message: 'action phải là LOCK hoặc UNLOCK.' });
        }

        const updated = await lockDefenseScores({
            registrationId,
            action,
            actorId: req.user.id,
            actorRole: req.user.role,
            actorPermissions: req.user.permissions,
            idempotencyKey: getIdempotencyKey(req) || `defense-score-lock-${registrationId}-${action}-${Date.now()}`,
        });

        await auditLog(
            req.user.id,
            action === 'LOCK' ? 'LOCK_SCORE_SHEET' : 'UNLOCK_SCORE_SHEET',
            'TopicRegistration',
            registrationId,
            { nextStatus: updated.status, scoreLocked: action === 'LOCK' },
            getRequestIp(req),
        );

        res.json({
            success: true,
            message: action === 'LOCK' ? 'Đã khóa điểm bảo vệ và chuyển sang chờ phê duyệt kết quả.' : 'Đã mở khóa điểm bảo vệ.',
            data: updated,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const approveDefenseResultAction = async (req, res, next) => {
    try {
        const result = await approveDefenseResult({
            registrationId: parsePositiveInt(req.params.id),
            actorId: req.user.id,
            outcome: req.body.outcome,
            reason: req.body.reason,
            notes: req.body.notes,
            idempotencyKey: getIdempotencyKey(req),
        });
        return res.status(201).json({ success: true, message: 'Đã phê duyệt kết quả bảo vệ.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const getDefenseResultApprovalAction = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.id);
        if (!registrationId) return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        const approval = await getDefenseResultApproval(registrationId);
        if (!approval) return res.status(404).json({ success: false, message: 'Chưa có quyết định phê duyệt kết quả bảo vệ.' });
        return res.json({ success: true, data: approval });
    } catch (error) {
        next(error);
    }
};

const correctDefenseResultAction = async (req, res, next) => {
    try {
        const result = await approveDefenseResult({
            registrationId: parsePositiveInt(req.params.id), actorId: req.user.id, outcome: req.body.outcome,
            reason: req.body.reason, notes: req.body.notes, idempotencyKey: getIdempotencyKey(req), correction: true,
        });
        return res.status(201).json({ success: true, message: 'Đã tạo quyết định điều chỉnh kết quả.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const previewResultPublication = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.params.semesterId);
        if (!semesterId) return res.status(400).json({ success: false, message: 'semesterId không hợp lệ.' });
        const approvals = await getEligibleApprovals(prisma, semesterId);
        const published = await prisma.resultPublicationItem.findMany({ where: { registration: { semesterId } }, select: { registrationId: true } });
        const publishedIds = new Set(published.map((item) => item.registrationId));
        return res.json({
            success: true,
            data: {
                eligible: approvals.filter((approval) => !publishedIds.has(approval.registrationId)),
                correctionEligible: approvals.filter((approval) => publishedIds.has(approval.registrationId)),
                alreadyPublishedRegistrationIds: [...publishedIds],
            },
        });
    } catch (error) {
        next(error);
    }
};

const publishDefenseResults = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.params.semesterId);
        if (!semesterId) return res.status(400).json({ success: false, message: 'semesterId không hợp lệ.' });
        const result = await createResultPublication({
            semesterId,
            actorId: req.user.id,
            actor: req.user,
            type: req.body.type || req.body.publicationType,
            publicationType: req.body.publicationType || req.body.type,
            title: req.body.title,
            notes: req.body.notes,
            reason: req.body.reason,
            previousPublicationId: req.body.previousPublicationId,
            correctionItems: req.body.correctionItems,
            idempotencyKey: getIdempotencyKey(req),
        });
        return res.status(result.idempotent ? 200 : 201).json({ success: true, message: 'Đã công bố kết quả theo snapshot.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const getResultPublicationHistory = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.params.semesterId);
        if (!semesterId) return res.status(400).json({ success: false, message: 'semesterId không hợp lệ.' });
        return res.json({ success: true, data: await listResultPublications(semesterId) });
    } catch (error) { next(error); }
};

const getMyPublishedDefenseResult = async (req, res, next) => {
    try {
        const item = await getStudentPublishedResult(req.user.id);
        return res.json({ success: true, data: item || null });
    } catch (error) { next(error); }
};
const exportScoreSheetPdf = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const requestedEvaluatorId = parsePositiveInt(req.body?.evaluatorId || req.query?.evaluatorId);

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                student: { select: { fullName: true, code: true, department: true } },
                topic: { select: { title: true } },
                defenseCouncil: {
                    select: {
                        name: true,
                        defenseDate: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                isActive: true,
                                lecturer: { select: { fullName: true } },
                            },
                        },
                    },
                },
                council: {
                    select: {
                        name: true,
                        defenseDate: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                isActive: true,
                                lecturer: { select: { fullName: true } },
                            },
                        },
                    },
                },
                defenseResult: true,
                memberScores: {
                    include: {
                        criterionScores: true,
                        evaluator: { select: { fullName: true } },
                        lockedByUser: { select: { fullName: true } },
                    },
                },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký đề tài.' });
        }

        const effectiveCouncil = registration.defenseCouncil || registration.council;
        const effectiveMembers = effectiveCouncil?.members || [];
        const adminFallbackEvaluatorId = registration.memberScores?.[0]?.evaluatorId || null;
        const canExportOtherEvaluator = hasAnyCapability(req.user, [
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.DEFENSE_RESULT_APPROVE,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);

        if (!canExportOtherEvaluator) {
            const isActiveCouncilMember = effectiveMembers.some(
                (m) => m.lecturerId === req.user.id && m.isActive === true,
            );
            if (!isActiveCouncilMember) {
                return res.status(403).json({
                    success: false,
                    message: 'Bạn không phải thành viên đang hoạt động của hội đồng bảo vệ được gán cho hồ sơ này.',
                });
            }
            if (requestedEvaluatorId && requestedEvaluatorId !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    message: 'Bạn không có quyền xuất phiếu điểm của giám khảo khác.',
                });
            }
        }

        const evaluatorId = canExportOtherEvaluator
            ? (requestedEvaluatorId || adminFallbackEvaluatorId)
            : req.user.id;
        const effectiveScores = (registration.memberScores || []).filter((row) => row.isEffective !== false);
        const memberScore = effectiveScores.find((row) => row.evaluatorId === evaluatorId);
        if (!memberScore || memberScore.finalScore === null || memberScore.finalScore === undefined) {
            return res.status(400).json({ success: false, message: 'Bạn chưa có phiếu chấm hợp lệ để xuất PDF.' });
        }

        const roleInCouncil = effectiveCouncil?.members?.find((m) => m.lecturerId === evaluatorId)?.roleInCouncil || null;
        const aggregateFinalScore = registration.defenseResult?.finalScore ?? computeRegistrationFinalScore(effectiveScores);

        const pdfBuffer = await generateScoreSheetPdfBuffer({
            registration: { ...registration, council: effectiveCouncil },
            defenseResult: memberScore,
            rubricVersion: memberScore.scoreRubricVersion || RUBRIC_V1.version,
            scorerInfo: {
                name: memberScore.evaluator?.fullName || req.user.fullName || 'N/A',
                roleInCouncil,
            },
            aggregateFinalScore,
        });

        const uploadResult = await UploadService.uploadBuffer(
            pdfBuffer,
            'scoresheets',
            'application/pdf',
            `scoresheet_registration_${registrationId}_evaluator_${evaluatorId}.pdf`,
        );
        const pdfUrl = uploadResult.secure_url;

        const updated = await prisma.defenseMemberScore.update({
            where: { id: memberScore.id },
            data: {
                pdfUrl,
                pdfGeneratedAt: new Date(),
            },
            select: {
                id: true,
                pdfUrl: true,
                pdfGeneratedAt: true,
            },
        });

        const isLockedOrPublished = Boolean(registration.scoreLocked || registration.defenseResult?.isLocked);
        if (isLockedOrPublished) {
            await prisma.defenseResult.updateMany({
                where: { registrationId },
                data: {
                    pdfUrl,
                    pdfGeneratedAt: new Date(),
                },
            });
        } else {
            await prisma.defenseResult.upsert({
                where: { registrationId },
                update: {
                    finalScore: aggregateFinalScore,
                    pdfUrl,
                    pdfGeneratedAt: new Date(),
                    evaluatorId,
                    scoreRubricVersion: memberScore.scoreRubricVersion || RUBRIC_V1.version,
                },
                create: {
                    registrationId,
                    finalScore: aggregateFinalScore,
                    comments: '',
                    evaluatorId,
                    pdfUrl,
                    pdfGeneratedAt: new Date(),
                    scoreRubricVersion: memberScore.scoreRubricVersion || RUBRIC_V1.version,
                },
            });
        }

        await auditLog(
            req.user.id,
            'EXPORT_SCORE_SHEET_PDF',
            'DefenseMemberScore',
            memberScore.id,
            {
                registrationId,
                rubricVersion: memberScore.scoreRubricVersion || RUBRIC_V1.version,
                finalScore: memberScore.finalScore,
                aggregateFinalScore,
                pdfUrl: updated.pdfUrl,
                mode: 'generated_html_puppeteer_with_fallback',
            },
            getRequestIp(req),
        );

        res.json({
            success: true,
            message: 'Da xuat bang diem PDF thanh cong.',
            data: updated,
        });
    } catch (error) {
        next(error);
    }
};
/**
 * POST /api/evaluations/bm01-resubmit/:registrationId
 * Sinh viên nộp lại đề cương BM01 đã chỉnh sửa sau khi Hội đồng đánh giá Chưa đạt hoặc Vắng
 */
const resubmitBM01 = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.registrationId, 10);
        const { content, fileUrl, fileName } = req.body;
        const studentId = req.user.id;

        if (!Number.isInteger(registrationId) || registrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: { topic: true, student: true },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const result = await submitBM01Revision({
            registrationId,
            studentId,
            content,
            fileUrl,
            fileName,
            idempotencyKey: getIdempotencyKey(req),
        });

        if (!result.idempotent && registration.topic?.mentorId) {
            await safeNotify(
                {
                    userId: registration.topic.mentorId,
                    title: 'Đề cương BM01 đã được sinh viên nộp lại',
                    content: `Sinh viên ${registration.student?.fullName || ''} đã nộp lại đề cương chỉnh sửa cho đề tài "${registration.topic.title}". Vui lòng thẩm định lại.`,
                    type: 'SUBMISSION',
                },
                'resubmitBM01',
            );
        }

        if (!result.idempotent) {
            await auditLog(
                studentId,
                'RESUBMIT_BM01',
                'TopicRegistration',
                registrationId,
                { submissionId: result.submission.id, evaluationId: result.evaluation.id },
                getRequestIp(req),
            );
        }

        res.json({
            success: true,
            message: 'Đã nộp lại đề cương BM01 thành công. Đề cương đang chờ GVHD thẩm định lại.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const submitBM01 = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.registrationId, 10);
        const { content, fileUrl, fileName } = req.body;
        const result = await submitBM01Initial({
            registrationId,
            studentId: req.user.id,
            content,
            fileUrl,
            fileName,
            idempotencyKey: getIdempotencyKey(req),
        });
        if (!result.idempotent) {
            await auditLog(
                req.user.id,
                'SUBMIT_BM01',
                'TopicRegistration',
                registrationId,
                { submissionId: result.submission.id },
                getRequestIp(req),
            );
        }
        return res.status(201).json({
            success: true,
            message: 'Đã nộp đề cương BM01 và chuyển hồ sơ sang chờ Hội đồng thẩm định.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/evaluations/bm01-gvhd-approve/:registrationId
 * GVHD thẩm định lần hai; đạt thì mở BM02, không đạt thì dừng hồ sơ.
 */
const approveResubmittedBM01 = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.registrationId, 10);
        const { feedback, outcome = 'PASSED' } = req.body;
        const userId = req.user.id;

        if (!Number.isInteger(registrationId) || registrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: { topic: true, student: true },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const isMentor = registration.topic?.mentorId === userId;
        if (!isMentor) {
            return res.status(403).json({
                success: false,
                message: 'Chỉ giảng viên hướng dẫn hiện hành mới có quyền duyệt lại đề cương.',
            });
        }

        const result = await reviewBM01({
            registrationId,
            reviewerId: userId,
            attemptNo: 2,
            outcome,
            feedback,
            idempotencyKey: getIdempotencyKey(req),
        });

        if (!result.idempotent) await safeNotify(
            {
                userId: registration.studentId,
                title: outcome === 'PASSED'
                    ? 'Đề cương BM01 đã được GVHD duyệt ĐẠT'
                    : 'Đề cương BM01 không đạt sau lần chỉnh sửa',
                content: outcome === 'PASSED'
                    ? `GVHD đã duyệt ĐẠT đề cương chỉnh sửa cho đề tài "${registration.topic.title}". Bạn hiện đã đủ điều kiện để nộp BM02 (Phiếu đăng ký đề tài chính thức).`
                    : `GVHD kết luận đề cương chỉnh sửa của đề tài "${registration.topic.title}" không đạt. Hồ sơ đã dừng theo quy định BM01.`,
                type: 'APPROVAL',
            },
            'approveResubmittedBM01',
        );

        if (!result.idempotent) {
            await auditLog(
                userId,
                'APPROVE_RESUBMITTED_BM01',
                'TopicRegistration',
                registrationId,
                { feedback: feedback || null, outcome, evaluationId: result.evaluation.id },
                getRequestIp(req),
            );
        }

        res.json({
            success: true,
            message: outcome === 'PASSED'
                ? 'Đã thẩm định và duyệt ĐẠT đề cương BM01 thành công. Sinh viên đã được mở khóa nộp BM02.'
                : 'Đã ghi nhận BM01 không đạt lần hai. Hồ sơ chuyển sang TERMINATED_BM01.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/evaluations/bm04-submit
 * GVHD trực tiếp khởi tạo, chấm 4 tiêu chí, tick Đồng ý/Không đồng ý và ký khóa vĩnh viễn phiếu BM04
 * Ủy quyền chuyển trạng thái và tăng stateVersion nguyên tử cho bm04WorkflowService.submitBM04
 */
const submitBM04Evaluation = async (req, res, next) => {
    try {
        const {
            registrationId,
            thesisFormatScore,
            researchContentScore,
            applicabilityScore,
            attitudeScore,
            advisorScore,
            conclusion,
            generalNotes,
            lecturerSignature,
        } = req.body;
        const userId = req.user.id;
        const role = req.user.role;

        const parsedRegistrationId = parseInt(registrationId, 10);
        if (!Number.isInteger(parsedRegistrationId) || parsedRegistrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        if (role !== 'LECTURER') {
            return res.status(403).json({
                success: false,
                message: 'Chỉ giảng viên hướng dẫn của đề tài này mới có quyền lập và ký phiếu BM04.',
            });
        }

        const idempotencyKey = getIdempotencyKey(req) || req.body?.idempotencyKey;

        const result = await submitBM04({
            registrationId: parsedRegistrationId,
            actorId: userId,
            thesisFormatScore,
            researchContentScore,
            applicabilityScore,
            attitudeScore,
            advisorScore,
            conclusion,
            generalNotes,
            lecturerSignature,
            idempotencyKey,
        });

        const isAgreed = conclusion === 'AGREED_FOR_DEFENSE';

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: parsedRegistrationId },
            include: { topic: true },
        });

        if (!result.idempotent && registration?.studentId) {
            await safeNotify(
                {
                    userId: registration.studentId,
                    title: isAgreed ? 'GVHD đã đồng ý cho bạn ra bảo vệ' : 'Kết quả thẩm định BM04: Không đồng ý bảo vệ',
                    content: isAgreed
                        ? `GVHD đã hoàn tất phiếu nhận xét BM04 và ĐỒNG Ý cho bạn ra bảo vệ đề tài "${registration.topic?.title || ''}". Trạng thái: Sẵn sàng bảo vệ.`
                        : `GVHD đã hoàn tất phiếu nhận xét BM04 với kết luận KHÔNG ĐỒNG Ý cho bảo vệ đề tài "${registration.topic?.title || ''}".`,
                    type: 'APPROVAL',
                },
                'submitBM04Evaluation',
            );
        }

        if (!result.idempotent) {
            await auditLog(
                userId,
                'SUBMIT_BM04_EVALUATION',
                'BM04Evaluation',
                result.id || result.evaluationId,
                { registrationId: parsedRegistrationId, conclusion, isLocked: true },
                getRequestIp(req),
            );
        }

        res.json({
            success: true,
            message: isAgreed
                ? 'Đã lập phiếu BM04 và ký khóa thành công. Sinh viên đã tự động chuyển sang trạng thái Sẵn sàng bảo vệ (DEFENSE_READY).'
                : 'Đã lập phiếu BM04 và ghi nhận kết luận không cho phép bảo vệ.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * GET /api/evaluations/bm04/:registrationId
 * Xem chi tiết phiếu BM04 ở chế độ chỉ đọc
 */
const getBM04Evaluation = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.registrationId, 10);
        if (!Number.isInteger(registrationId) || registrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const evaluation = await prisma.bM04Evaluation.findUnique({
            where: { registrationId },
            include: {
                student: { select: { id: true, fullName: true, code: true, email: true } },
                lecturer: { select: { id: true, fullName: true, code: true, email: true, academicTitle: true } },
                registration: {
                    include: {
                        topic: { select: { id: true, title: true } },
                        semester: { select: { id: true, name: true } },
                    },
                },
            },
        });

        if (!evaluation) {
            return res.status(404).json({ success: false, message: 'Chưa có phiếu đánh giá BM04 cho đề tài này.' });
        }

        const canView = hasAnyCapability(req.user, [
            PERMISSIONS.BM04_REVIEW,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        ])
            || (req.user.role === 'STUDENT' && evaluation.studentId === req.user.id)
            || (req.user.role === 'LECTURER' && evaluation.lecturerId === req.user.id);

        if (!canView) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền xem phiếu đánh giá BM04 này.',
            });
        }

        let responseData = evaluation;
        if (req.user.role === 'STUDENT') {
            let isPublished = false;
            if (typeof prisma.resultPublicationItem?.findFirst === 'function') {
                const pubItem = await prisma.resultPublicationItem.findFirst({
                    where: {
                        registrationId,
                        publication: { type: { in: ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'] } },
                    },
                    select: { id: true },
                });
                isPublished = Boolean(pubItem);
            }
            if (!isPublished) {
                responseData = {
                    ...evaluation,
                    advisorScore: null,
                    advisorScoreUpdatedAt: null,
                    advisorScoreUpdatedById: null,
                };
            }
        }

        res.json({
            success: true,
            data: responseData,
        });
    } catch (error) {
        next(error);
    }
};

const issueCheckpointEvaluation = async (req, res, next) => {
    try {
        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Yêu cầu Idempotency-Key header.' });
        }
        const { registrationId, checkpointNo, conclusion, comments, evidenceUrl, evidenceName, mentorSignature } = req.body;
        const result = await issueCheckpoint({
            registrationId: parseInt(registrationId, 10),
            checkpointNo: parseInt(checkpointNo, 10),
            conclusion,
            comments,
            evidenceUrl,
            evidenceName,
            mentorSignature,
            actorId: req.user.id,
            idempotencyKey,
        });
        res.json({ success: true, message: 'Đã phát hành biên bản BM03 Checkpoint thành công.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const signCheckpointEvaluation = async (req, res, next) => {
    try {
        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Yêu cầu Idempotency-Key header.' });
        }
        const { checkpointEvaluationId, studentSignature } = req.body;
        const result = await signCheckpoint({
            checkpointEvaluationId: parseInt(checkpointEvaluationId, 10),
            studentSignature,
            actorId: req.user.id,
            idempotencyKey,
        });
        res.json({ success: true, message: 'Đã ký xác nhận biên bản BM03 Checkpoint thành công.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const handleCheckpointOverdue = async (req, res, next) => {
    try {
        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Yêu cầu Idempotency-Key header.' });
        }
        const { checkpointEvaluationId } = req.body;
        const allowOversight = hasAnyCapability(req.user, [
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.BM03_STOP_REVIEW,
        ]);
        const result = await handleSignatureOverdue({
            checkpointEvaluationId: parseInt(checkpointEvaluationId, 10),
            actorId: req.user.id,
            idempotencyKey,
        }, { allowOversight });
        res.json({ success: true, message: 'Đã chuyển sang trạng thái quá hạn ký Checkpoint.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const submitCheckpointAppeal = async (req, res, next) => {
    try {
        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Yêu cầu Idempotency-Key header.' });
        }
        const { checkpointEvaluationId, reason, evidenceUrl, evidenceName } = req.body;
        const result = await submitSignatureAppeal({
            checkpointEvaluationId: parseInt(checkpointEvaluationId, 10),
            reason,
            evidenceUrl,
            evidenceName,
            actorId: req.user.id,
            idempotencyKey,
        });
        res.json({ success: true, message: 'Đã nộp đơn khiếu nại chữ ký Checkpoint thành công.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const reviewCheckpointAppeal = async (req, res, next) => {
    try {
        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Yêu cầu Idempotency-Key header.' });
        }
        const { appealId, decision, reviewNotes, resolutionDecision } = req.body;
        const result = await reviewSignatureAppeal({
            appealId: parseInt(appealId, 10),
            decision,
            reviewNotes,
            resolutionDecision,
            actorId: req.user.id,
            idempotencyKey,
        });
        res.json({ success: true, message: 'Đã hoàn tất thẩm định khiếu nại chữ ký Checkpoint.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const getCheckpointAppeals = async (req, res, next) => {
    try {
        const { status, semesterId } = req.query;
        const where = {};
        if (status && status !== 'ALL') {
            where.status = status;
        }
        if (semesterId) {
            where.registration = { semesterId: parseInt(semesterId, 10) };
        }
        const appeals = await prisma.checkpointSignatureAppeal.findMany({
            where,
            include: {
                student: { select: { id: true, fullName: true, code: true, email: true } },
                registration: {
                    select: {
                        id: true,
                        status: true,
                        stateVersion: true,
                        semesterId: true,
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
                checkpointEvaluation: {
                    select: {
                        id: true,
                        checkpointNo: true,
                        attemptNo: true,
                        conclusion: true,
                        studentSignDeadlineAt: true,
                        isAppealed: true,
                    },
                },
                reviewedBy: { select: { id: true, fullName: true, code: true } },
            },
            orderBy: { createdAt: 'desc' },
        });
        res.json({ success: true, data: appeals });
    } catch (error) {
        next(error);
    }
};

const getCheckpointEvaluations = async (req, res, next) => {
    try {
        const targetRegistrationId = parsePositiveInt(req.params.registrationId);
        if (!targetRegistrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: targetRegistrationId },
            select: {
                id: true,
                studentId: true,
                topic: { select: { mentorId: true } },
                outlineCouncil: { select: { members: { where: { isActive: true }, select: { lecturerId: true } } } },
                defenseCouncil: { select: { members: { where: { isActive: true }, select: { lecturerId: true } } } },
                council: { select: { members: { where: { isActive: true }, select: { lecturerId: true } } } },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký.' });
        }

        const userId = req.user?.id || req.user?.userId;
        const isAdminOrManager = hasAnyCapability(req.user, [
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
        ]);
        const isOwnerStudent = registration.studentId === userId;
        const isMentor = registration.topic?.mentorId === userId;
        const isCouncilMember = [
            registration.outlineCouncil,
            registration.defenseCouncil,
            registration.council,
        ].some((c) => Array.isArray(c?.members) && c.members.some((m) => m.lecturerId === userId));

        if (!isAdminOrManager && !isOwnerStudent && !isMentor && !isCouncilMember) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền xem tiến độ của hồ sơ này.',
            });
        }

        const evaluations = await prisma.checkpointEvaluation.findMany({
            where: { registrationId: targetRegistrationId },
            include: {
                mentorSignedBy: { select: { id: true, fullName: true, code: true } },
                studentSignedBy: { select: { id: true, fullName: true, code: true } },
                appeal: {
                    include: {
                        reviewedBy: { select: { id: true, fullName: true } },
                    },
                },
            },
            orderBy: [{ checkpointNo: 'asc' }, { attemptNo: 'asc' }],
        });
        res.json({ success: true, data: evaluations });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/evaluations/councils/:id/return-logs
 * Lấy danh sách lịch sử hoàn trả sổ điểm của hội đồng (DefenseScoreBookReturnLog)
 */
const getScoreBookReturnLogs = async (req, res, next) => {
    try {
        const councilId = Number(req.params.id);
        if (!Number.isInteger(councilId) || councilId <= 0) {
            return res.status(400).json({ success: false, message: 'councilId không hợp lệ.' });
        }

        const council = await prisma.council.findUnique({
            where: { id: councilId },
            include: {
                members: { where: { isActive: true }, select: { lecturerId: true } },
            },
        });

        if (!council) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hội đồng.' });
        }

        const userId = req.user?.userId || req.user?.id;
        const isMember = council.members?.some((m) => m.lecturerId === userId);
        const hasPermission = isMember || hasAnyCapability(req.user, [
            PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS,
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.VIEW_RESULT_LOCKS,
        ]);

        if (!hasPermission) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền xem nhật ký hoàn trả sổ điểm của hội đồng này.',
            });
        }

        const returnLogs = await prisma.defenseScoreBookReturnLog.findMany({
            where: { councilId },
            orderBy: { returnedAt: 'desc' },
            include: {
                returnedByAdmin: {
                    select: { id: true, fullName: true, email: true },
                },
                registration: {
                    include: {
                        student: { select: { fullName: true, code: true } },
                        topic: { select: { title: true } },
                    },
                },
            },
        });

        const formattedReturnLogs = returnLogs.map((log) => ({
            ...log,
            registration: log.registration ? {
                ...log.registration,
                student: log.registration.student ? {
                    ...log.registration.student,
                    studentCode: log.registration.student.studentCode || log.registration.student.code,
                } : null,
            } : null,
        }));

        return res.json({ success: true, data: formattedReturnLogs });
    } catch (error) {
        next(error);
    }
};

const computePostDefenseRevisionWindow = (defenseDateInput) => {
    const base = defenseDateInput ? new Date(defenseDateInput) : new Date();
    const validBase = Number.isNaN(base.getTime()) ? new Date() : base;
    // Extract calendar date in Vietnam timezone (UTC+7)
    const vnDate = new Date(validBase.getTime() + 7 * 60 * 60 * 1000);
    const y = vnDate.getUTCFullYear();
    const m = vnDate.getUTCMonth();
    const d = vnDate.getUTCDate();

    // Start at 00:00:00.000+07:00 of the day AFTER defense date
    const startUtcMs = Date.UTC(y, m, d + 1, 0, 0, 0, 0) - 7 * 60 * 60 * 1000;
    // 7 calendar days: ends at 23:59:59.999+07:00 of day (d + 7)
    const endUtcMs = Date.UTC(y, m, d + 8, 0, 0, 0, 0) - 7 * 60 * 60 * 1000 - 1;

    const formatVnDate = (utcMs) => {
        const shifted = new Date(utcMs + 7 * 60 * 60 * 1000);
        const dd = String(shifted.getUTCDate()).padStart(2, '0');
        const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
        const yyyy = shifted.getUTCFullYear();
        return `${dd}/${mm}/${yyyy}`;
    };

    return {
        startIso: new Date(startUtcMs).toISOString(),
        endIso: new Date(endUtcMs).toISOString(),
        startLabel: formatVnDate(startUtcMs),
        endLabel: formatVnDate(endUtcMs),
    };
};

const loadRegistrationForDefenseMinutes = async (registrationId) => {
    return prisma.topicRegistration.findUnique({
        where: { id: registrationId },
        include: {
            student: {
                select: {
                    id: true,
                    fullName: true,
                    code: true,
                    email: true,
                    department: true,
                    studentProfile: { select: { className: true, major: true } },
                },
            },
            topic: {
                select: {
                    id: true,
                    title: true,
                    semester: { select: { id: true, status: true } },
                    mentor: { select: { id: true, fullName: true } },
                },
            },
            semester: { select: { id: true, status: true } },
            defenseCouncil: {
                include: {
                    members: {
                        where: { isActive: true },
                        select: {
                            lecturerId: true,
                            roleInCouncil: true,
                            isActive: true,
                            lecturer: { select: { id: true, fullName: true } },
                        },
                    },
                },
            },
            council: {
                include: {
                    members: {
                        where: { isActive: true },
                        select: {
                            lecturerId: true,
                            roleInCouncil: true,
                            isActive: true,
                            lecturer: { select: { id: true, fullName: true } },
                        },
                    },
                },
            },
            defenseResult: true,
            bm04Evaluation: { select: { advisorScore: true } },
            memberScores: {
                where: { isEffective: true },
                include: {
                    evaluator: { select: { id: true, fullName: true } },
                },
            },
        },
    });
};

const getStudentDefenseMinutes = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await loadRegistrationForDefenseMinutes(registrationId);
        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const effectiveCouncil = registration.defenseCouncil || registration.council;
        const councilMembers = effectiveCouncil?.members || [];
        const myMembership = councilMembers.find((m) => m.lecturerId === req.user.id);
        const roleInCouncil = myMembership?.roleInCouncil || null;
        const hasOversight = hasAnyCapability(req.user, [
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.VIEW_DEFENSE_LOCK_LEDGER,
        ]);

        if (!roleInCouncil && !hasOversight) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không thuộc Hội đồng bảo vệ của sinh viên này.',
            });
        }

        const rawMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
            ? registration.defenseResult.defenseMinutes
            : null;
        const isScoreBookLocked = Boolean(registration.defenseResult?.scoreLocked);
        const isSemesterCompleted = (registration.semester?.status || registration.topic?.semester?.status) === 'COMPLETED';

        return res.json({
            success: true,
            data: {
                registration: {
                    id: registration.id,
                    adjustedTitle: registration.adjustedTitle || null,
                    decisionNumber: registration.decisionNumber || null,
                    student: registration.student,
                    topic: registration.topic,
                    mentor: registration.topic?.mentor || null,
                    council: effectiveCouncil || null,
                    defenseResult: registration.defenseResult || null,
                    bm04Evaluation: registration.bm04Evaluation || null,
                    memberScores: registration.memberScores || [],
                },
                minutes: rawMinutes,
                permissions: {
                    roleInCouncil,
                    isScoreBookLocked,
                    isSemesterCompleted,
                    canEdit: roleInCouncil === 'SECRETARY' && !rawMinutes?.secretaryConfirmedAt && !rawMinutes?.chairApprovedAt && !isScoreBookLocked && !isSemesterCompleted,
                    canApprove: roleInCouncil === 'CHAIRMAN' && Boolean(rawMinutes?.secretaryConfirmedAt) && !rawMinutes?.chairApprovedAt && !isSemesterCompleted,
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

const saveStudentDefenseMinutes = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await loadRegistrationForDefenseMinutes(registrationId);
        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const effectiveCouncil = registration.defenseCouncil || registration.council;
        const councilMembers = effectiveCouncil?.members || [];
        const secretary = councilMembers.find((m) => m.roleInCouncil === 'SECRETARY' && m.lecturerId === req.user.id);
        if (!secretary) {
            return res.status(403).json({
                success: false,
                message: 'Chỉ Thư ký Hội đồng mới được phép lập và chỉnh sửa biên bản bảo vệ của sinh viên.',
            });
        }

        if ((registration.semester?.status || registration.topic?.semester?.status) === 'COMPLETED') {
            return res.status(409).json({
                success: false,
                error: 'SEMESTER_COMPLETED',
                message: 'Đợt đồ án đã kết thúc, không thể chỉnh sửa biên bản bảo vệ.',
            });
        }

        if (registration.defenseResult?.scoreLocked) {
            return res.status(409).json({
                success: false,
                message: 'Bảng điểm hội đồng đã được khóa, không thể chỉnh sửa biên bản bảo vệ.',
            });
        }

        const existingMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
            ? registration.defenseResult.defenseMinutes
            : null;
        if (existingMinutes?.chairApprovedAt) {
            return res.status(409).json({
                success: false,
                message: 'Biên bản bảo vệ đã được Chủ tịch Hội đồng ký duyệt, không thể chỉnh sửa.',
            });
        }
        if (existingMinutes?.secretaryConfirmedAt) {
            return res.status(409).json({
                success: false,
                message: 'Biên bản bảo vệ đã được gửi Chủ tịch Hội đồng duyệt, không thể chỉnh sửa thêm.',
            });
        }

        const rawQaItems = Array.isArray(req.body?.qaItems) ? req.body.qaItems : [];
        const qaItems = rawQaItems
            .map((item) => ({
                asker: String(item?.asker || '').trim().slice(0, 120),
                question: String(item?.question || '').trim().slice(0, 1500),
                answerSummary: String(item?.answerSummary || '').trim().slice(0, 2000),
            }))
            .filter((item) => item.question.length > 0 || item.answerSummary.length > 0);

        const councilComments = String(req.body?.councilComments || '').trim().slice(0, 4000);
        const revisionRequirements = String(req.body?.revisionRequirements || '').trim().slice(0, 4000);

        if (!councilComments && qaItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng nhập ít nhất một câu hỏi phản biện hoặc nhận xét chung của Hội đồng.',
            });
        }

        const nowIso = new Date().toISOString();
        const revisionWindow = revisionRequirements
            ? computePostDefenseRevisionWindow(effectiveCouncil?.defenseDate || new Date())
            : null;
        const minutesPayload = {
            qaItems,
            councilComments,
            revisionRequirements,
            ...(revisionWindow
                ? {
                    revisionWindowStart: revisionWindow.startIso,
                    revisionWindowEnd: revisionWindow.endIso,
                    revisionNotifiedAt: nowIso,
                }
                : {}),
            secretaryConfirmedAt: nowIso,
            secretaryConfirmedById: req.user.id,
            secretaryConfirmedByName: req.user.fullName || 'Thư ký Hội đồng',
            updatedAt: nowIso,
        };

        const upserted = await prisma.defenseResult.upsert({
            where: { registrationId },
            create: {
                registrationId,
                evaluatorId: req.user.id,
                comments: councilComments || null,
                defenseMinutes: minutesPayload,
            },
            update: {
                defenseMinutes: minutesPayload,
                ...(councilComments ? { comments: councilComments } : {}),
            },
        });

        await auditLog(
            req.user.id,
            'SAVE_STUDENT_DEFENSE_MINUTES',
            'DefenseResult',
            upserted.id,
            { registrationId, qaCount: qaItems.length, hasRevisionRequirements: Boolean(revisionRequirements) },
            getRequestIp(req),
        );

        if (revisionRequirements && revisionWindow && registration.studentId) {
            const topicTitle = registration.adjustedTitle || registration.topic?.title || '';
            await safeNotify(
                {
                    userId: registration.studentId,
                    title: 'Yêu cầu chỉnh sửa đồ án sau bảo vệ (hạn 7 ngày)',
                    content: `Hội đồng bảo vệ đã ghi nhận yêu cầu chỉnh sửa cho đề tài "${topicTitle}". Thời hạn thực hiện trong vòng 7 ngày, bắt đầu từ 00:00 ngày ${revisionWindow.startLabel} đến 23:59 ngày ${revisionWindow.endLabel}. Nội dung yêu cầu: ${revisionRequirements}`,
                    type: 'DEFENSE_REVISION_REQUIRED',
                    relatedEntityType: 'TopicRegistration',
                    relatedEntityId: registrationId,
                    link: '/student/work-hub',
                },
                'saveStudentDefenseMinutes',
            );
        }

        return res.json({
            success: true,
            message: 'Đã lưu biên bản bảo vệ của sinh viên.',
            data: { minutes: upserted.defenseMinutes },
        });
    } catch (error) {
        next(error);
    }
};

const approveStudentDefenseMinutes = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await loadRegistrationForDefenseMinutes(registrationId);
        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const effectiveCouncil = registration.defenseCouncil || registration.council;
        const councilMembers = effectiveCouncil?.members || [];
        const chairman = councilMembers.find((m) => m.roleInCouncil === 'CHAIRMAN' && m.lecturerId === req.user.id);
        if (!chairman) {
            return res.status(403).json({
                success: false,
                message: 'Chỉ Chủ tịch Hội đồng mới được phép ký duyệt biên bản bảo vệ.',
            });
        }

        if ((registration.semester?.status || registration.topic?.semester?.status) === 'COMPLETED') {
            return res.status(409).json({
                success: false,
                error: 'SEMESTER_COMPLETED',
                message: 'Đợt đồ án đã kết thúc, không thể ký duyệt biên bản bảo vệ.',
            });
        }

        const existingMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
            ? registration.defenseResult.defenseMinutes
            : null;
        if (!existingMinutes?.secretaryConfirmedAt) {
            return res.status(400).json({
                success: false,
                message: 'Thư ký Hội đồng chưa lập biên bản bảo vệ cho sinh viên này.',
            });
        }

        if (existingMinutes.chairApprovedAt) {
            return res.status(409).json({
                success: false,
                message: 'Biên bản bảo vệ đã được Chủ tịch Hội đồng ký duyệt trước đó.',
            });
        }

        const nowIso = new Date().toISOString();
        const hasRevision = Boolean(String(existingMinutes.revisionRequirements || '').trim());
        const fallbackWindow = hasRevision && (!existingMinutes.revisionWindowStart || !existingMinutes.revisionWindowEnd)
            ? computePostDefenseRevisionWindow(effectiveCouncil?.defenseDate || new Date())
            : null;
        const approvedMinutes = {
            ...existingMinutes,
            ...(fallbackWindow
                ? {
                    revisionWindowStart: fallbackWindow.startIso,
                    revisionWindowEnd: fallbackWindow.endIso,
                }
                : {}),
            chairApprovedAt: nowIso,
            chairApprovedById: req.user.id,
            chairApprovedByName: req.user.fullName || 'Chủ tịch Hội đồng',
            updatedAt: nowIso,
        };

        const updated = await prisma.defenseResult.update({
            where: { registrationId },
            data: { defenseMinutes: approvedMinutes },
        });

        await auditLog(
            req.user.id,
            'APPROVE_STUDENT_DEFENSE_MINUTES',
            'DefenseResult',
            updated.id,
            { registrationId },
            getRequestIp(req),
        );

        if (hasRevision && registration.studentId) {
            const win = fallbackWindow || computePostDefenseRevisionWindow(effectiveCouncil?.defenseDate || new Date());
            const topicTitle = registration.adjustedTitle || registration.topic?.title || '';
            await safeNotify(
                {
                    userId: registration.studentId,
                    title: 'Biên bản bảo vệ đã được ký duyệt — Yêu cầu chỉnh sửa (hạn 7 ngày)',
                    content: `Chủ tịch Hội đồng đã ký duyệt biên bản bảo vệ cho đề tài "${topicTitle}". Bạn cần hoàn thành chỉnh sửa trong vòng 7 ngày, bắt đầu từ 00:00 ngày ${win.startLabel} đến 23:59 ngày ${win.endLabel}. Nội dung yêu cầu: ${existingMinutes.revisionRequirements}`,
                    type: 'DEFENSE_REVISION_REQUIRED',
                    relatedEntityType: 'TopicRegistration',
                    relatedEntityId: registrationId,
                    link: '/student/work-hub',
                },
                'approveStudentDefenseMinutes',
            );
        }

        return res.json({
            success: true,
            message: 'Chủ tịch Hội đồng đã ký duyệt biên bản bảo vệ.',
            data: { minutes: updated.defenseMinutes },
        });
    } catch (error) {
        next(error);
    }
};

const returnStudentDefenseMinutes = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.params.id);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await loadRegistrationForDefenseMinutes(registrationId);
        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const effectiveCouncil = registration.defenseCouncil || registration.council;
        const councilMembers = effectiveCouncil?.members || [];
        const chairman = councilMembers.find((m) => m.roleInCouncil === 'CHAIRMAN' && m.lecturerId === req.user.id);
        if (!chairman) {
            return res.status(403).json({
                success: false,
                message: 'Chỉ Chủ tịch Hội đồng mới được phép trả lại biên bản bảo vệ.',
            });
        }

        if ((registration.semester?.status || registration.topic?.semester?.status) === 'COMPLETED') {
            return res.status(409).json({
                success: false,
                error: 'SEMESTER_COMPLETED',
                message: 'Đợt đồ án đã kết thúc, không thể trả lại biên bản bảo vệ.',
            });
        }

        if (registration.defenseResult?.scoreLocked) {
            return res.status(409).json({
                success: false,
                message: 'Bảng điểm hội đồng đã được khóa, không thể trả lại biên bản bảo vệ.',
            });
        }

        const existingMinutes = registration.defenseResult?.defenseMinutes && typeof registration.defenseResult.defenseMinutes === 'object'
            ? registration.defenseResult.defenseMinutes
            : null;
        if (!existingMinutes?.secretaryConfirmedAt) {
            return res.status(400).json({
                success: false,
                message: 'Biên bản chưa được Thư ký gửi duyệt.',
            });
        }
        if (existingMinutes.chairApprovedAt) {
            return res.status(409).json({
                success: false,
                message: 'Biên bản bảo vệ đã được Chủ tịch Hội đồng ký duyệt, không thể trả lại.',
            });
        }

        const reason = String(req.body?.reason || '').trim().slice(0, 1000);
        if (reason.length < 3) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng nhập lý do trả lại biên bản (tối thiểu 3 ký tự).',
            });
        }

        const nowIso = new Date().toISOString();
        const returnedMinutes = {
            ...existingMinutes,
            secretaryConfirmedAt: null,
            returnedAt: nowIso,
            returnedById: req.user.id,
            returnedByName: req.user.fullName || 'Chủ tịch Hội đồng',
            returnReason: reason,
            updatedAt: nowIso,
        };

        const updated = await prisma.defenseResult.update({
            where: { registrationId },
            data: { defenseMinutes: returnedMinutes },
        });

        await auditLog(
            req.user.id,
            'RETURN_STUDENT_DEFENSE_MINUTES',
            'DefenseResult',
            updated.id,
            { registrationId, reason },
            getRequestIp(req),
        );

        const secretary = councilMembers.find((m) => m.roleInCouncil === 'SECRETARY');
        if (secretary?.lecturerId) {
            const studentName = registration.student?.fullName || `HS #${registrationId}`;
            await safeNotify(
                {
                    userId: secretary.lecturerId,
                    title: 'Biên bản bảo vệ được Chủ tịch trả lại để chỉnh sửa',
                    content: `Chủ tịch Hội đồng đã trả lại biên bản bảo vệ của sinh viên ${studentName}. Lý do: ${reason}`,
                    type: 'DEFENSE_MINUTES_RETURNED',
                    relatedEntityType: 'TopicRegistration',
                    relatedEntityId: registrationId,
                    link: `/lecturer/grading/sheet/${registrationId}`,
                },
                'returnStudentDefenseMinutes',
            );
        }

        return res.json({
            success: true,
            message: 'Đã trả lại biên bản cho Thư ký chỉnh sửa.',
            data: { minutes: updated.defenseMinutes },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getMyGrades,
    getGradingStudents,
    getAdminDefenseCenter,
    getScoreSheet,
    saveScoreSheet,
    lockMemberScore,
    remindDefenseGrading,
    setDefenseScoreLock,
    markStudentAbsentAction,
    lockDefenseScoreBookAction,
    returnScoreBookAction,
    getDefenseResultApprovalAction,
    approveDefenseResultAction,
    correctDefenseResultAction,
    previewResultPublication,
    publishDefenseResults,
    getResultPublicationHistory,
    getMyPublishedDefenseResult,
    exportScoreSheetPdf,
    submitBM01,
    resubmitBM01,
    approveResubmittedBM01,
    submitBM04Evaluation,
    getBM04Evaluation,
    issueCheckpointEvaluation,
    signCheckpointEvaluation,
    handleCheckpointOverdue,
    submitCheckpointAppeal,
    reviewCheckpointAppeal,
    getCheckpointEvaluations,
    getCheckpointAppeals,
    getScoreBookReturnLogs,
    getStudentDefenseMinutes,
    saveStudentDefenseMinutes,
    approveStudentDefenseMinutes,
    returnStudentDefenseMinutes,
    computeScoreDiscrepancy,
};




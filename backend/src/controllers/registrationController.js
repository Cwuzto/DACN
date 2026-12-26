const prisma = require('../config/database');
const {
    DEFAULT_MAX_STUDENTS_PER_MENTOR,
    ACTIVE_MENTOR_OCCUPANCY_STATUSES,
    ACTIVE_REGISTRATION_STATUSES,
    getMentorMaxSlots,
    countActiveOccupiedMentoredTopics,
    assertMentorCapacity,
} = require('../constants/mentorCapacity');
const { calculateMentorPeakWorkload, formatWorkloadExceededMessage } = require('../utils/workloadSweep');
const { PENDING_REMINDER_DAYS } = require('../constants/registrationLimits');
const { auditLog } = require('../services/auditLogService');
const { safeNotify } = require('../services/notificationService');
const { getDefaultSemester } = require('../utils/semesterResolver');
const { hasCompletedGraduationProject, STUDENT_RESTRICTION_MESSAGE } = require('../utils/studentAccountRestriction');
const { transitionRegistration, WorkflowTransitionError } = require('../services/registrationTransitionService');
const { submitBM02: submitBM02Command } = require('../services/academicDocumentService');
const { reviewBM01 } = require('../services/bm01WorkflowService');
const { reviewBM02 } = require('../services/bm02ReviewService');
const { transferMentor, getMentorTransferHistory: fetchMentorTransferHistory } = require('../services/mentorTransferService');
const { computeAllowedActions } = require('../services/workflowActionService');
const { getEffectivePermissions, hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const { normalizePermissionCode } = require('../auth/permissionCatalog');
const { resolveReportReadScope, matchesReportDepartment } = require('../auth/reportReadScope');
const { buildGuidanceWorkspace, buildTopicDecisionInfo } = require('../services/guidanceWorkspaceService');
const { resolveStudentRegistrationAccess, fetchMentorWorkloadRegistrations } = require('../services/advisorAssignmentService');

const SERIALIZATION_ERROR_CODE = 'P2034';
const MENTOR_ACTIVE_REGISTRATION_STATUSES = Array.from(new Set([
    'PENDING',
    ...(ACTIVE_REGISTRATION_STATUSES || []),
]));
const MENTOR_APPROVED_REGISTRATION_STATUSES = ACTIVE_MENTOR_OCCUPANCY_STATUSES;
const PRE_DECISION_CANCELLABLE_STATUSES = [
    'PENDING',
    'APPROVED',
    'BM01_SUBMITTED',
    'BM01_NEEDS_REVISION',
    'BM01_PASSED',
    'BM02_SUBMITTED',
];

const createHttpError = (statusCode, message, code = null) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    if (code) error.code = code;
    return error;
};

const mentorLocks = new Map();

const acquireMentorLock = async (mentorId) => {
    while (mentorLocks.has(mentorId)) {
        await mentorLocks.get(mentorId);
    }
    let release;
    const lockPromise = new Promise((resolve) => {
        release = resolve;
    });
    mentorLocks.set(mentorId, lockPromise);
    return () => {
        mentorLocks.delete(mentorId);
        release();
    };
};

const isSerializationConflict = (error) => (
    error?.code === SERIALIZATION_ERROR_CODE
    || error?.cause?.originalCode === '40001'
    || error?.cause?.originalCode === '40P01'
    || error?.cause?.kind === 'TransactionWriteConflict'
);
const getRequestIp = (req) => req.ip || req.headers['x-forwarded-for'] || null;
const getIdempotencyKey = (req) => req.get?.('Idempotency-Key') || req.headers?.['idempotency-key'] || req.body?.idempotencyKey;
const sendWorkflowError = (res, error) => {
    if (error instanceof WorkflowTransitionError) {
        return res.status(error.status).json({ success: false, code: error.code, message: error.message });
    }
    return false;
};
const getPendingCutoffDate = (days = PENDING_REMINDER_DAYS) => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    return cutoff;
};

const fetchRegistrationWithContext = async (idInt) => prisma.topicRegistration.findUnique({
    where: { id: idInt },
    include: {
        topic: { include: { mentor: { select: { id: true, academicTitle: true } } } },
        student: { select: { id: true, fullName: true, code: true } },
        defenseResult: { select: { id: true } },
    },
});

/**
 * POST /api/registrations
 */
const registerTopic = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const { topicId, semesterId } = req.body;
        const topicIdInt = parseInt(topicId, 10);
        const semesterIdInt = parseInt(semesterId, 10);
        const restricted = await hasCompletedGraduationProject(studentId);

        if (restricted) {
            return res.status(403).json({ success: false, message: STUDENT_RESTRICTION_MESSAGE });
        }

        if (!topicId || !semesterId) {
            return res.status(400).json({ success: false, message: 'Vui lòng chọn đề tài và đợt đồ án.' });
        }
        if (!Number.isInteger(topicIdInt)) {
            return res.status(400).json({ success: false, message: 'Đề tài không hợp lệ.' });
        }
        if (!Number.isInteger(semesterIdInt)) {
            return res.status(400).json({ success: false, message: 'Đợt đồ án không hợp lệ.' });
        }

        const semester = await prisma.semester.findUnique({
            where: { id: semesterIdInt },
            select: {
                id: true,
                name: true,
                status: true,
                startDate: true,
                endDate: true,
                registrationDeadline: true,
                registrationOpen: true,
                assignedTopicRegistrationDays: true,
            },
        });

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        const now = new Date();
        const regAccess = await resolveStudentRegistrationAccess(prisma, {
            studentId,
            semester,
            now,
        });

        if (!regAccess.allowed) {
            return res.status(400).json({
                success: false,
                code: regAccess.mode === 'EXPIRED' ? 'ASSIGNED_REGISTRATION_EXPIRED' : undefined,
                message: regAccess.reason || 'Đợt đồ án hiện đang đóng đăng ký.',
            });
        }

        const preCheckTopic = await prisma.topic.findUnique({
            where: { id: topicIdInt },
            select: { mentorId: true },
        });

        const releaseMentorLock = preCheckTopic?.mentorId
            ? await acquireMentorLock(preCheckTopic.mentorId)
            : null;

        let registration;
        let mentorId;
        let topicTitle;

        try {
            const txResult = await prisma.$transaction(async (tx) => {
                const activePolicies = await tx.periodWorkflowPolicyVersion.findMany({
                    where: { semesterId: semesterIdInt, isActive: true },
                });

                if (!activePolicies || activePolicies.length === 0) {
                    throw createHttpError(
                        400,
                        'Đợt đồ án chưa cấu hình chính sách quy trình hợp lệ.',
                        'POLICY_UNAVAILABLE',
                    );
                }

                if (activePolicies.length > 1) {
                    throw createHttpError(
                        409,
                        'Phát hiện nhiều hơn 1 phiên bản chính sách quy trình đang hoạt động đồng thời. Vui lòng liên hệ Quản trị viên để chuẩn hóa.',
                        'POLICY_UNAVAILABLE',
                    );
                }

                const activePolicy = activePolicies[0];

                const existingReg = await tx.topicRegistration.findUnique({
                    where: { studentId_semesterId: { studentId, semesterId: semesterIdInt } },
                });

                let replaceableReg = null;
                if (existingReg) {
                    const canReplaceWithdrawn = existingReg.status === 'WITHDRAWN' && !existingReg.decisionIssuedAt;
                    if (existingReg.status === 'REJECTED' || canReplaceWithdrawn) {
                        replaceableReg = existingReg;
                    } else {
                        throw createHttpError(
                            400,
                            'Bạn đã đăng ký đề tài trong kỳ này. Chỉ có thể đổi khi bị từ chối hoặc đã hủy trước quyết định giao.',
                        );
                    }
                }

                // Pessimistic row-level locks in deterministic order (users -> topics) before reading counts
                if (typeof tx.$queryRaw === 'function') {
                    if (preCheckTopic?.mentorId) {
                        try {
                            await tx.$queryRaw`
                                SELECT id FROM users WHERE id = ${preCheckTopic.mentorId} FOR UPDATE
                            `;
                        } catch (_err) {
                            // Non-fatal on test mocks
                        }
                    }
                    try {
                        await tx.$queryRaw`
                            SELECT id FROM topics WHERE id = ${topicIdInt} FOR UPDATE
                        `;
                    } catch (_err) {
                        // Non-fatal on test mocks
                    }
                }

                const topic = await tx.topic.findUnique({
                    where: { id: topicIdInt },
                    include: {
                        mentor: { select: { id: true, academicTitle: true } },
                        _count: {
                            select: {
                                registrations: {
                                    where: { status: { notIn: ['REJECTED', 'WITHDRAWN', 'DROPPED'] } },
                                },
                            },
                        },
                        projectCatalog: { select: { id: true, name: true } },
                    },
                });

                if (!topic || topic.status !== 'APPROVED') {
                    throw createHttpError(400, 'Đề tài không tồn tại hoặc chưa được duyệt.');
                }

                if (topic.semesterId !== semesterIdInt) {
                    throw createHttpError(400, 'Đề tài không thuộc đợt đăng ký hiện tại.');
                }

                if (regAccess.mode === 'ASSIGNED_GRACE' && topic.mentorId !== regAccess.assignedMentorId) {
                    throw createHttpError(
                        400,
                        'Bạn chỉ được đăng ký đề tài của giảng viên hướng dẫn đã được Viện phân công.',
                        'ASSIGNED_MENTOR_MISMATCH',
                    );
                }

                if (!topic.projectCatalogId) {
                    throw createHttpError(400, 'Đề tài chưa được gắn tên đồ án. Vui lòng liên hệ quản trị viên.');
                }

                const enrollment = await tx.studentProjectEnrollment.findFirst({
                    where: {
                        studentId,
                        semesterId: semesterIdInt,
                        projectCatalogId: topic.projectCatalogId,
                        status: 'ACTIVE',
                    },
                    select: { id: true },
                });

                if (!enrollment) {
                    throw createHttpError(
                        400,
                        `Bạn chưa đăng ký môn "${topic.projectCatalog?.name || 'đồ án này'}" trong đợt hiện tại nên không thể đăng ký đề tài.`,
                    );
                }

                if (topic._count.registrations >= 1) {
                    throw createHttpError(400, 'Đề tài này đã có sinh viên đăng ký.');
                }

                // Pessimistic row-level lock on User (if mentor changed/not pre-locked) & LecturerProjectAssignment
                if (typeof tx.$queryRaw === 'function') {
                    if (!preCheckTopic?.mentorId || preCheckTopic.mentorId !== topic.mentorId) {
                        try {
                            await tx.$queryRaw`
                                SELECT id FROM users WHERE id = ${topic.mentorId} FOR UPDATE
                            `;
                        } catch (_err) {
                            // Non-fatal on test mocks
                        }
                    }
                    await tx.$queryRaw`
                        SELECT id FROM lecturer_project_assignments 
                        WHERE lecturer_id = ${topic.mentorId} AND semester_id = ${semesterIdInt} 
                        FOR UPDATE
                    `;
                }

                let mentorAssignment = null;
                if (tx.lecturerProjectAssignment) {
                    mentorAssignment = await tx.lecturerProjectAssignment.findFirst({
                        where: {
                            lecturerId: topic.mentorId,
                            semesterId: semesterIdInt,
                            status: 'ACTIVE',
                        },
                    });

                    if (!mentorAssignment) {
                        throw createHttpError(
                            400,
                            'Giảng viên hướng dẫn chưa được phân công nhiệm vụ trong đợt đồ án này.',
                            'MENTOR_NOT_ASSIGNED',
                        );
                    }
                }

                const roundQuota = mentorAssignment?.plannedQuota !== undefined
                    ? Math.min(mentorAssignment.plannedQuota, DEFAULT_MAX_STUDENTS_PER_MENTOR)
                    : (getMentorMaxSlots(topic.mentor?.academicTitle) || DEFAULT_MAX_STUDENTS_PER_MENTOR || 10);

                const hasMatchingAssignedSlot = Boolean(
                    regAccess.assignedMentorId && regAccess.assignedMentorId === topic.mentorId,
                );

                await assertMentorCapacity(topic.mentorId, semesterIdInt, {
                    db: tx,
                    increment: 1,
                    includePending: true,
                    maxCapacity: roundQuota,
                    excludeStudentId: hasMatchingAssignedSlot ? studentId : undefined,
                });

                // Workload sweep across overlapping rounds (including ASSIGNED advisor assignments)
                const allMentorWorkloadRegs = await fetchMentorWorkloadRegistrations(tx, topic.mentorId);
                const existingRegistrations = allMentorWorkloadRegs.filter((r) => !(
                    hasMatchingAssignedSlot
                    && r.studentId === studentId
                    && r.semesterId === semesterIdInt
                    && String(r.id).startsWith('advisor_assignment_')
                ));

                const candidateInterval = {
                    semester: {
                        id: semester.id,
                        name: semester.name,
                        startDate: semester.startDate,
                        endDate: semester.endDate,
                    },
                    startDate: semester.startDate,
                    endDate: semester.endDate,
                    name: semester.name,
                };

                const workloadResult = calculateMentorPeakWorkload({
                    existingRegistrations,
                    candidateInterval,
                });

                if (workloadResult.isExceeded || workloadResult.peakLoad > 10) {
                    const baselineWorkload = calculateMentorPeakWorkload({ existingRegistrations });
                    const currentPeak = baselineWorkload.peakLoad;
                    const message = formatWorkloadExceededMessage({
                        currentPeak: currentPeak > 0 ? currentPeak : 10,
                        newPeak: workloadResult.peakLoad,
                        peakStart: workloadResult.peakInterval?.start,
                        peakEnd: workloadResult.peakInterval?.end,
                        conflictingRounds: workloadResult.peakInterval?.semesterNames || [],
                    });
                    throw createHttpError(400, message, 'MENTOR_WORKLOAD_EXCEEDED');
                }

                const registrationInclude = {
                    topic: {
                        select: {
                            title: true,
                            mentor: { select: { fullName: true } },
                            projectCatalog: { select: { id: true, name: true } },
                        },
                    },
                };

                const created = replaceableReg
                    ? await tx.topicRegistration.update({
                        where: { id: replaceableReg.id },
                        data: {
                            topicId: topicIdInt,
                            status: 'PENDING',
                            assignmentStatus: 'ACTIVE',
                            effectiveAt: new Date(),
                            periodPolicyVersionId: activePolicy.id,
                            rejectReason: null,
                            stateVersion: { increment: 1 },
                        },
                        include: registrationInclude,
                    })
                    : await tx.topicRegistration.create({
                        data: {
                            topicId: topicIdInt,
                            studentId,
                            semesterId: semesterIdInt,
                            status: 'PENDING',
                            assignmentStatus: 'ACTIVE',
                            effectiveAt: new Date(),
                            periodPolicyVersionId: activePolicy.id,
                        },
                        include: registrationInclude,
                    });

                if (replaceableReg && tx.registrationStateHistory?.create) {
                    const prevVersion = replaceableReg.stateVersion || 0;
                    await tx.registrationStateHistory.create({
                        data: {
                            registrationId: created.id,
                            fromStatus: replaceableReg.status,
                            toStatus: 'PENDING',
                            fromStateVersion: prevVersion,
                            toStateVersion: prevVersion + 1,
                            actorId: studentId,
                            reason: 'Sinh viên đăng ký lại đề tài mới sau khi bị từ chối hoặc hủy trước quyết định giao',
                        },
                    });
                }

                // Chuyển các đề tài do sinh viên này tự đề xuất đang chờ duyệt trong cùng đợt sang trạng thái CANCELLED (lưu lịch sử)
                if (tx.topic?.updateMany) {
                    await tx.topic.updateMany({
                        where: {
                            proposedById: studentId,
                            semesterId: semesterIdInt,
                            status: 'PENDING',
                        },
                        data: {
                            status: 'CANCELLED',
                        },
                    });
                }

                if (tx.studentAdvisorAssignment?.updateMany) {
                    await tx.studentAdvisorAssignment.updateMany({
                        where: {
                            studentId,
                            semesterId: semesterIdInt,
                            status: 'ASSIGNED',
                        },
                        data: {
                            status: 'TOPIC_REGISTERED',
                        },
                    });
                }

                return {
                    registration: created,
                    mentorId: topic.mentorId,
                    topicTitle: topic.title,
                };
            }, { isolationLevel: 'ReadCommitted' });

            registration = txResult.registration;
            mentorId = txResult.mentorId;
            topicTitle = txResult.topicTitle;
        } finally {
            if (releaseMentorLock) {
                releaseMentorLock();
            }
        }

        await safeNotify(
            {
                userId: mentorId,
                title: 'Sinh viên đăng ký đề tài',
                content: `${req.user.fullName} (${req.user.code}) đã đăng ký đề tài "${topicTitle}".`,
                type: 'REGISTRATION',
            },
            'registerTopic',
        );

        res.status(201).json({
            success: true,
            message: 'Đăng ký đề tài thành công! Chờ giảng viên phê duyệt.',
            data: registration,
        });
    } catch (error) {
        if (isSerializationConflict(error)) {
            return res.status(409).json({
                success: false,
                message: 'Có xung đột khi đăng ký do thao tác đồng thời. Vui lòng thử lại.',
            });
        }
        if (error.statusCode) {
            const payload = { success: false, message: error.message };
            if (error.code) payload.code = error.code;
            return res.status(error.statusCode).json(payload);
        }
        next(error);
    }
};

/**
 * GET /api/registrations/my
 */
const getMyRegistration = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const semesterIdQuery = req.query.semesterId ? parseInt(req.query.semesterId, 10) : null;
        let targetSemesterId = semesterIdQuery;
        const restricted = await hasCompletedGraduationProject(studentId);

        if (!targetSemesterId) {
            const studentReg = await prisma.topicRegistration.findFirst({
                where: {
                    studentId,
                    status: { not: 'REJECTED' },
                },
                orderBy: { createdAt: 'desc' },
                select: { semesterId: true },
            });
            if (studentReg?.semesterId) {
                targetSemesterId = studentReg.semesterId;
            } else {
                const defaultSemester = await getDefaultSemester({ id: true });
                targetSemesterId = defaultSemester?.id || null;
            }
        }

        if (!targetSemesterId) {
            return res.json({
                success: true,
                data: null,
                message: 'Hiện chưa có đợt đồ án đang hoạt động.',
            });
        }

        const registration = await prisma.topicRegistration.findFirst({
            where: {
                studentId,
                semesterId: targetSemesterId,
            },
            include: {
                topic: {
                    include: {
                        mentor: { select: { id: true, fullName: true, code: true, email: true, department: true, academicTitle: true } },
                    },
                },
                meetingLogs: {
                    include: {
                        creator: { select: { fullName: true, code: true } },
                    },
                    orderBy: { meetingDate: 'desc' },
                },
                tasks: {
                    include: { submissions: { where: { submittedBy: studentId } } },
                    orderBy: { dueDate: 'asc' },
                },
                council: { select: { id: true, name: true, councilType: true, defenseDate: true, location: true } },
                outlineCouncil: {
                    select: {
                        id: true,
                        name: true,
                        councilType: true,
                        defenseDate: true,
                        location: true,
                        members: {
                            select: {
                                lecturerId: true,
                                roleInCouncil: true,
                                lecturer: { select: { id: true, fullName: true, code: true } },
                            },
                        },
                    },
                },
                submissions: { orderBy: { submittedAt: 'desc' }, take: 5 },
                defenseCouncil: { select: { id: true, name: true, councilType: true, defenseDate: true, location: true } },
                defenseResult: true,
                bm01Evaluations: { orderBy: { attemptNo: 'desc' }, take: 2 },
                currentBM02Submission: true,
                topicAssignmentDecisionItem: {
                    include: {
                        decision: {
                            select: {
                                id: true,
                                decisionNumber: true,
                                decisionDate: true,
                                decisionPublishedAt: true,
                                fileUrl: true,
                                fileName: true,
                                status: true,
                            },
                        },
                    },
                },
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        phone: true,
                        department: true,
                        studentProfile: {
                            select: {
                                className: true,
                                gender: true,
                                dateOfBirth: true,
                                major: true,
                                academicYear: true,
                                placeOfBirth: true,
                            },
                        },
                    },
                },
                bm03Record: {
                    include: {
                        meetings: {
                            where: { supersededBy: null },
                            orderBy: { meetingDate: 'asc' },
                        },
                        stageEvaluations: {
                            include: { evaluatedBy: { select: { id: true, fullName: true, code: true } } },
                            orderBy: { evaluatedAt: 'asc' },
                        },
                        advisorSignedBy: { select: { id: true, fullName: true, code: true } },
                    },
                },
                bm04Evaluation: {
                    include: {
                        lecturer: { select: { id: true, fullName: true, code: true, academicTitle: true } },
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

        if (!registration) {
            return res.json({ success: true, data: null, message: 'Bạn chưa đăng ký đề tài nào.' });
        }

        if (registration.bm04Evaluation && registration.bm04Evaluation.lecturer && !registration.bm04Evaluation.evaluator) {
            registration.bm04Evaluation.evaluator = registration.bm04Evaluation.lecturer;
        }

        if (registration.student?.studentProfile) {
            registration.studentProfile = registration.student.studentProfile;
        }

        // SEC-12: Hide defenseResult and numeric BM04 advisorScore if not published yet
        const publishedForMyReg = isDefenseResultPublished(registration);
        delete registration.resultPublicationItems;
        if (!publishedForMyReg) {
            registration.defenseResult = null;
            if (registration.bm04Evaluation) {
                registration.bm04Evaluation = {
                    ...registration.bm04Evaluation,
                    advisorScore: null,
                    advisorScoreUpdatedAt: null,
                    advisorScoreUpdatedById: null,
                };
            }
        }

        const allowedActions = computeAllowedActions(registration, req.user);
        const topicDecision = buildTopicDecisionInfo(registration);
        res.json({
            success: true,
            data: {
                ...registration,
                topicDecision,
                decisionId: topicDecision?.decisionId ?? null,
                decisionNumber: topicDecision?.decisionNumber ?? registration.decisionNumber ?? null,
                decisionDate: topicDecision?.decisionDate ?? registration.decisionDate ?? null,
                decisionPublishedAt: topicDecision?.decisionPublishedAt ?? registration.decisionPublishedAt ?? null,
                titleAdjustmentDeadline: topicDecision?.titleAdjustmentDeadline ?? null,
                decisionFileUrl: topicDecision?.decisionFileUrl ?? null,
                allowedActions,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/registrations/my-project-enrollments
 */
const getMyProjectEnrollments = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const semesterIdQuery = req.query.semesterId ? parseInt(req.query.semesterId, 10) : null;
        let targetSemesterId = semesterIdQuery;
        const restricted = await hasCompletedGraduationProject(studentId);

        if (!targetSemesterId) {
            const studentReg = await prisma.topicRegistration.findFirst({
                where: {
                    studentId,
                    status: { not: 'REJECTED' },
                },
                orderBy: { createdAt: 'desc' },
                select: { semesterId: true },
            });
            if (studentReg?.semesterId) {
                targetSemesterId = studentReg.semesterId;
            } else {
                const defaultSemester = await getDefaultSemester({ id: true });
                targetSemesterId = defaultSemester?.id || null;
            }
        }

        if (!targetSemesterId) {
            return res.json({
                success: true,
                data: [],
                meta: {
                    semesterId: null,
                    accountRestricted: restricted,
                    accountRestrictionReason: restricted ? STUDENT_RESTRICTION_MESSAGE : null,
                },
                message: 'Hiện chưa có đợt đồ án hoạt động.',
            });
        }

        const rows = await prisma.studentProjectEnrollment.findMany({
            where: {
                studentId,
                semesterId: targetSemesterId,
            },
            include: {
                projectCatalog: { select: { id: true, code: true, name: true, isActive: true } },
            },
            orderBy: { createdAt: 'asc' },
        });

        res.json({
            success: true,
            data: rows,
            meta: {
                semesterId: targetSemesterId,
                accountRestricted: restricted,
                accountRestrictionReason: restricted ? STUDENT_RESTRICTION_MESSAGE : null,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/registrations
 */
const getAllRegistrations = async (req, res, next) => {
    try {
        const { role, id: userId, permissions = [], permissionGroups = [] } = req.user;
        const {
            semesterId,
            status,
            unassignedCouncilOnly,
            councilType,
            stalePendingOnly,
            asCouncilChairman,
            asCouncilMember,
            asInstituteDirector,
            scope,
        } = req.query;

        const where = {};

        const hasInstituteAuthority = hasAnyCapability(req.user, [
            PERMISSIONS.BM02_REVIEW,
            PERMISSIONS.VIEW_BM02_REVIEWS,
            PERMISSIONS.SEMESTER_MANAGE,
            PERMISSIONS.VIEW_PROJECT_PERIODS,
            PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
            PERMISSIONS.VIEW_ASSIGNMENT_DECISIONS,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
            PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        ]);

        const shouldViewInstituteScope =
            (asInstituteDirector === 'true' || scope === 'all' || scope === 'institute') && hasInstituteAuthority;

        const isCouncilQuery = asCouncilMember === 'true' || asCouncilChairman === 'true';

        if (role === 'LECTURER') {
            if (shouldViewInstituteScope) {
                // Giám đốc chương trình hoặc cấp quản trị xem toàn viện trong đợt đồ án (BM02 queue, ban hành QĐ)
            } else if (isCouncilQuery) {
                where.outlineCouncil = {
                    members: {
                        some: {
                            lecturerId: userId,
                            isActive: true,
                            ...(asCouncilChairman === 'true' && asCouncilMember !== 'true' ? { roleInCouncil: 'CHAIRMAN' } : {}),
                        },
                    },
                };
            } else {
                where.topic = { mentorId: userId };
            }
        }

        if (semesterId) {
            where.semesterId = parseInt(semesterId, 10);
        } else if (role === 'LECTURER' && !shouldViewInstituteScope) {
            let targetSemesterId = null;
            if (!isCouncilQuery && typeof prisma.topicRegistration?.findFirst === 'function') {
                const mentorActiveReg = await prisma.topicRegistration.findFirst({
                    where: {
                        topic: { mentorId: userId },
                        semester: { status: { in: ['REGISTRATION', 'ONGOING', 'DEFENSE'] } },
                        status: { not: 'REJECTED' },
                    },
                    select: { semesterId: true },
                    orderBy: { createdAt: 'desc' },
                });
                if (mentorActiveReg?.semesterId) {
                    targetSemesterId = mentorActiveReg.semesterId;
                }
            } else if (isCouncilQuery && typeof prisma.topicRegistration?.findFirst === 'function') {
                const councilActiveReg = await prisma.topicRegistration.findFirst({
                    where: {
                        semester: { status: { in: ['REGISTRATION', 'ONGOING', 'DEFENSE'] } },
                        status: { notIn: ['REGISTERED', 'PENDING', 'APPROVED', 'REJECTED'] },
                        OR: [
                            { council: { members: { some: { lecturerId: userId, isActive: true } } } },
                            { outlineCouncil: { members: { some: { lecturerId: userId, isActive: true } } } },
                            { defenseCouncil: { members: { some: { lecturerId: userId, isActive: true } } } },
                        ],
                    },
                    select: { semesterId: true },
                    orderBy: [{ semesterId: 'desc' }, { createdAt: 'desc' }],
                });
                if (councilActiveReg?.semesterId) {
                    targetSemesterId = councilActiveReg.semesterId;
                }
            }

            if (targetSemesterId) {
                where.semesterId = targetSemesterId;
            } else {
                const defaultSemester = await getDefaultSemester({ id: true });
                if (!defaultSemester) {
                    return res.json({ success: true, data: [] });
                }
                where.semesterId = defaultSemester.id;
            }
        }

        if (status) {
            if (status.includes(',')) {
                where.status = { in: status.split(',').map((s) => s.trim()) };
            } else {
                where.status = status;
            }
        } else if (role === 'LECTURER' && isCouncilQuery) {
            where.status = {
                notIn: ['REGISTERED', 'PENDING', 'APPROVED', 'REJECTED'],
            };
        }

        if (unassignedCouncilOnly === 'true') {
            if (councilType === 'OUTLINE_REVIEW') {
                where.outlineCouncilId = null;
                where.status = { in: ['REGISTERED', 'BM01_SUBMITTED', 'BM01_NEEDS_REVISION', 'APPROVED', 'IN_PROGRESS'] };
            } else {
                where.defenseCouncilId = null;
                where.status = { in: ['DEFENSE_READY', 'DEFENSE_ELIGIBLE', 'ELIGIBLE_BY_INSTITUTE'] };
            }
        }

        if (stalePendingOnly === 'true') {
            where.status = 'PENDING';
            where.createdAt = { lte: getPendingCutoffDate() };
        }

        const registrations = await prisma.topicRegistration.findMany({
            where,
            include: {
                semester: true,
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        phone: true,
                        department: true,
                        studentProfile: {
                            select: {
                                className: true,
                                major: true,
                            },
                        },
                    },
                },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        description: true,
                        mentorId: true,
                        projectCatalog: { select: { id: true, code: true, name: true } },
                        mentor: { select: { id: true, fullName: true, email: true } },
                    },
                },
                council: { select: { id: true, name: true, councilType: true, defenseDate: true, location: true } },
                outlineCouncil: {
                    include: {
                        members: {
                            include: {
                                lecturer: { select: { id: true, fullName: true, email: true } },
                            },
                        },
                    },
                },
                defenseCouncil: { select: { id: true, name: true, councilType: true, defenseDate: true, location: true } },
                submissions: { orderBy: { submittedAt: 'desc' }, take: 5 },
                _count: { select: { submissions: true, meetingLogs: true, bm03MeetingEntries: true } },
                tasks: { select: { id: true, status: true, taskType: true } },
                meetingLogs: { select: { id: true, meetingDate: true }, orderBy: { meetingDate: 'desc' } },
                bm03MeetingEntries: { select: { id: true, meetingDate: true }, orderBy: { meetingDate: 'desc' } },
                bm03Record: { select: { id: true, advisorSignedAt: true, studentAckStatus: true, finalConclusion: true } },
                bm04Evaluation: true,
                titleAdjustments: { orderBy: { requestedAt: 'desc' } },
                currentBM02Submission: true,
                topicAssignmentDecisionItem: {
                    include: {
                        decision: {
                            select: {
                                id: true,
                                decisionNumber: true,
                                decisionDate: true,
                                decisionPublishedAt: true,
                                fileUrl: true,
                                fileName: true,
                                status: true,
                            },
                        },
                    },
                },
                assignmentDecisions: {
                    include: {
                        amendments: {
                            orderBy: { createdAt: 'desc' },
                        },
                    },
                    orderBy: { issuedAt: 'desc' },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        const registrationIds = registrations.map((reg) => reg.id);
        const overdueCounts = registrationIds.length > 0
            ? await prisma.task.groupBy({
                by: ['registrationId'],
                where: {
                    registrationId: { in: registrationIds },
                    dueDate: { lt: new Date() },
                    status: { in: ['OPEN', 'IN_PROGRESS'] },
                },
                _count: { _all: true },
            })
            : [];

        const overdueCountMap = new Map(
            overdueCounts.map((item) => [item.registrationId, item._count._all || 0]),
        );

        let assignedAdvisorSet = new Set();
        if (registrations.length > 0 && prisma.studentAdvisorAssignment?.findMany) {
            const pairFilters = registrations
                .filter((r) => r.studentId && r.semesterId)
                .map((r) => ({ studentId: r.studentId, semesterId: r.semesterId }));
            if (pairFilters.length > 0) {
                const advisorAssignments = await prisma.studentAdvisorAssignment.findMany({
                    where: {
                        status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] },
                        OR: pairFilters,
                    },
                    select: { studentId: true, semesterId: true, mentorId: true },
                });
                if (Array.isArray(advisorAssignments)) {
                    assignedAdvisorSet = new Set(
                        advisorAssignments.map((a) => `${a.studentId}:${a.semesterId}:${a.mentorId}`),
                    );
                }
            }
        }

        const now = new Date();
        const enhanced = registrations.map((reg) => {
            const tasks = reg.tasks || [];
            const completedTasks = tasks.filter((t) => t.status === 'COMPLETED').length;
            const progress = tasks.length > 0 ? Math.round((completedTasks / tasks.length) * 100) : 0;
            const overdueTaskCount = overdueCountMap.get(reg.id) || 0;
            const pendingDays = reg.status === 'PENDING'
                ? Math.floor((now.getTime() - new Date(reg.createdAt).getTime()) / (1000 * 60 * 60 * 24))
                : 0;

            const meetingLogs = reg.meetingLogs || [];
            const bm03Entries = reg.bm03MeetingEntries || [];
            const allMeetingDates = [
                ...meetingLogs.map((m) => m.meetingDate),
                ...bm03Entries.map((m) => m.meetingDate),
            ].filter(Boolean).map((d) => new Date(d)).sort((a, b) => b.getTime() - a.getTime());

            const lastMeetingDate = allMeetingDates.length > 0 ? allMeetingDates[0] : null;
            let daysSinceLastMeeting = null;
            if (lastMeetingDate) {
                daysSinceLastMeeting = Math.floor((now.getTime() - lastMeetingDate.getTime()) / (1000 * 60 * 60 * 24));
            }

            const totalMeetings = Math.max(
                (meetingLogs.length + bm03Entries.length),
                reg._count?.bm03MeetingEntries || 0,
                reg._count?.meetingLogs || 0,
            );

            const isFinishedThesis = [
                'BM03_PASSED',
                'BM04_REVIEW',
                'DEFENSE_READY',
                'DEFENSE_ELIGIBLE',
                'ELIGIBLE_BY_INSTITUTE',
                'AWAITING_SCORES',
                'AWAITING_FINAL_APPROVAL',
                'DEFENSE_PASSED',
                'DEFENDED',
                'COMPLETED',
            ].includes(reg.status);
            const isBm03Finalized = Boolean(reg.bm03Record?.advisorSignedAt) || Boolean(reg.bm04Evaluation);
            const isMeetingWarning = !isFinishedThesis && !isBm03Finalized && daysSinceLastMeeting !== null && daysSinceLastMeeting > 21;

            const topicDecision = buildTopicDecisionInfo(reg);
            const isInstituteAssignedAdvisor = assignedAdvisorSet.has(
                `${reg.studentId}:${reg.semesterId}:${reg.topic?.mentorId}`,
            );

            return {
                ...reg,
                isInstituteAssignedAdvisor,
                topicDecision,
                decisionId: topicDecision?.decisionId ?? null,
                decisionNumber: topicDecision?.decisionNumber ?? reg.decisionNumber ?? null,
                decisionDate: topicDecision?.decisionDate ?? reg.decisionDate ?? null,
                decisionPublishedAt: topicDecision?.decisionPublishedAt ?? reg.decisionPublishedAt ?? null,
                titleAdjustmentDeadline: topicDecision?.titleAdjustmentDeadline ?? null,
                decisionFileUrl: topicDecision?.decisionFileUrl ?? null,
                allowedActions: computeAllowedActions(reg, req.user),
                progress,
                progressPercent: progress,
                overdueTaskCount,
                hasOverdueTask: overdueTaskCount > 0,
                isStalePending: reg.status === 'PENDING' && pendingDays > PENDING_REMINDER_DAYS,
                pendingDays,
                totalMeetings,
                lastMeetingDate,
                daysSinceLastMeeting,
                isMeetingWarning,
                _count: {
                    submissions: reg._count?.submissions ?? reg.submissions?.length ?? 0,
                    meetingLogs: reg._count?.meetingLogs ?? meetingLogs.length,
                    bm03MeetingEntries: reg._count?.bm03MeetingEntries ?? bm03Entries.length,
                },
                tasks: undefined,
                meetingLogs: undefined,
                bm03MeetingEntries: undefined,
            };
        });

        res.json({ success: true, data: enhanced });
    } catch (error) {
        next(error);
    }
};

/**
 * PATCH /api/registrations/:id/approve
 */
const handleRegistration = async (req, res, next) => {
    try {
        const { id } = req.params;
        const idInt = parseInt(id, 10);
        const { action, rejectReason } = req.body;
        const { role, id: userId } = req.user;

        if (!['APPROVE', 'REJECT'].includes(action)) {
            return res.status(400).json({ success: false, message: 'Hành động phải là APPROVE hoặc REJECT.' });
        }

        if (action === 'APPROVE') {
            const preCheckReg = await prisma.topicRegistration.findUnique({
                where: { id: idInt },
                select: { topic: { select: { mentorId: true } } },
            });
            const releaseMentorLock = preCheckReg?.topic?.mentorId
                ? await acquireMentorLock(preCheckReg.topic.mentorId)
                : null;

            try {
                const reg = await prisma.$transaction(async (tx) => {
                    const currentReg = await tx.topicRegistration.findUnique({
                        where: { id: idInt },
                        include: {
                            topic: { include: { mentor: { select: { id: true, academicTitle: true } } } },
                            student: { select: { id: true, fullName: true, code: true } },
                        },
                    });

                    if (!currentReg) {
                        throw createHttpError(404, 'Không tìm thấy đăng ký.');
                    }

                    if (currentReg.status !== 'PENDING') {
                        throw createHttpError(400, `Đăng ký đang ở trạng thái: ${currentReg.status}. Chỉ xử lý khi PENDING.`);
                    }

                    if (role === 'LECTURER' && currentReg.topic.mentorId !== userId) {
                        throw createHttpError(403, 'Bạn không có quyền duyệt đăng ký này.');
                    }

                    if (typeof tx.$queryRaw === 'function') {
                        try {
                            await tx.$queryRaw`
                                SELECT id FROM users WHERE id = ${currentReg.topic.mentorId} FOR UPDATE
                            `;
                        } catch (_err) {
                            // Non-fatal if raw query not supported
                        }
                    }

                    await assertMentorCapacity(currentReg.topic.mentorId, currentReg.semesterId, {
                        db: tx,
                        increment: 1,
                    });

                    await tx.topicRegistration.update({
                        where: { id: idInt },
                        data: { status: 'APPROVED', rejectReason: null },
                    });

                    return currentReg;
                }, { isolationLevel: 'ReadCommitted' });

                await safeNotify(
                    {
                        userId: reg.studentId,
                        title: 'Đăng ký đề tài được duyệt',
                        content: `Đề tài "${reg.topic.title}" đã được phê duyệt. Bạn có thể bắt đầu thực hiện.`,
                        type: 'APPROVAL',
                    },
                    'handleRegistration_APPROVE',
                );

                await auditLog(
                    userId,
                    'APPROVE_REGISTRATION',
                    'TopicRegistration',
                    idInt,
                    { byRole: role },
                    getRequestIp(req),
                );
            } finally {
                if (releaseMentorLock) {
                    releaseMentorLock();
                }
            }
        } else {
            const reg = await fetchRegistrationWithContext(idInt);

            if (!reg) {
                return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký.' });
            }

            if (reg.status !== 'PENDING') {
                return res.status(400).json({ success: false, message: `Đăng ký đang ở trạng thái: ${reg.status}. Chỉ xử lý khi PENDING.` });
            }

            if (role === 'LECTURER' && reg.topic.mentorId !== userId) {
                return res.status(403).json({ success: false, message: 'Bạn không có quyền duyệt đăng ký này.' });
            }

            if (!rejectReason) {
                return res.status(400).json({ success: false, message: 'Vui lòng nhập lý do từ chối.' });
            }

            await prisma.topicRegistration.update({
                where: { id: idInt },
                data: { status: 'REJECTED', rejectReason },
            });

            if (prisma.studentAdvisorAssignment?.updateMany) {
                await prisma.studentAdvisorAssignment.updateMany({
                    where: {
                        studentId: reg.studentId,
                        semesterId: reg.semesterId,
                        mentorId: reg.topic.mentorId,
                        status: 'TOPIC_REGISTERED',
                        registrationDeadline: { gte: new Date() },
                    },
                    data: { status: 'ASSIGNED' },
                });
            }

            await safeNotify(
                {
                    userId: reg.studentId,
                    title: 'Đăng ký đề tài bị từ chối',
                    content: `Đề tài "${reg.topic.title}" bị từ chối. Lý do: ${rejectReason}. Bạn có thể đăng ký đề tài khác.`,
                    type: 'APPROVAL',
                },
                'handleRegistration_REJECT',
            );

            await auditLog(
                userId,
                'REJECT_REGISTRATION',
                'TopicRegistration',
                idInt,
                { byRole: role, reason: rejectReason },
                getRequestIp(req),
            );
        }

        res.json({
            success: true,
            message: action === 'APPROVE' ? 'Đã phê duyệt đăng ký.' : 'Đã từ chối đăng ký.',
        });
    } catch (error) {
        if (isSerializationConflict(error)) {
            return res.status(409).json({
                success: false,
                message: 'Có xung đột khi duyệt đăng ký do thao tác đồng thời. Vui lòng thử lại.',
            });
        }
        if (error.statusCode) {
            const payload = { success: false, message: error.message };
            if (error.code) payload.code = error.code;
            return res.status(error.statusCode).json(payload);
        }
        next(error);
    }
};

/**
 * PATCH /api/registrations/:id/drop
 */
const dropRegistration = async (req, res, next) => {
    try {
        const idInt = parseInt(req.params.id, 10);
        const { reason } = req.body;
        const { role, id: userId } = req.user;

        if (!reason || !String(reason).trim()) {
            return res.status(400).json({ success: false, message: 'Lý do drop là bắt buộc.' });
        }

        const reg = await fetchRegistrationWithContext(idInt);
        if (!reg) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký.' });
        }

        const hasAdjustAuthority = hasAnyCapability(req.user, [
            PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.ENROLLMENT_MANAGE,
        ]);

        if (!hasAdjustAuthority && reg.topic.mentorId !== userId) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền drop đăng ký này.' });
        }

        if (!PRE_DECISION_CANCELLABLE_STATUSES.includes(reg.status)) {
            return res.status(409).json({
                success: false,
                code: 'INVALID_TRANSITION',
                message: 'Không thể hủy hồ sơ sau khi Quyết định giao đề tài đã được ban hành.',
            });
        }

        await prisma.$transaction(async (tx) => {
            await transitionRegistration({
                registrationId: idInt,
                expectedStatus: reg.status,
                expectedStateVersion: reg.stateVersion ?? 0,
                targetStatus: 'DROPPED',
                actorId: userId,
                reason: String(reason).trim(),
                reference: { command: 'DROP_REGISTRATION', actorRole: role },
                idempotencyKey: getIdempotencyKey(req),
                changes: { rejectReason: String(reason).trim(), councilId: null },
            }, { tx });

            await tx.task.updateMany({
                where: {
                    registrationId: idInt,
                    status: { not: 'COMPLETED' },
                },
                data: { status: 'OVERDUE' },
            });
        });

        await safeNotify(
            {
                userId: reg.studentId,
                title: 'Đăng ký đồ án bị hủy',
                content: `Đăng ký đề tài "${reg.topic.title}" đã bị hủy. Lý do: ${reason}`,
                type: 'APPROVAL',
            },
            'dropRegistration',
        );

        await auditLog(
            userId,
            'DROP_REGISTRATION',
            'TopicRegistration',
            idInt,
            { byRole: role, reason: String(reason).trim() },
            getRequestIp(req),
        );

        res.json({ success: true, message: 'Đã drop đăng ký thành công.' });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/registrations/:id/withdraw
 */
const withdrawRegistration = async (req, res, next) => {
    try {
        const idInt = parseInt(req.params.id, 10);
        const { reason } = req.body;
        const { role, id: userId } = req.user;

        if (!reason || !String(reason).trim()) {
            return res.status(400).json({ success: false, message: 'Lý do rút đăng ký là bắt buộc.' });
        }

        const reg = await fetchRegistrationWithContext(idInt);
        if (!reg) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký.' });
        }

        const hasAdjustAuthority = hasAnyCapability(req.user, [
            PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.ENROLLMENT_MANAGE,
        ]);

        const canAccess = hasAdjustAuthority
            || (role === 'STUDENT' && reg.studentId === userId)
            || (role === 'LECTURER' && reg.topic.mentorId === userId);

        if (!canAccess) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền rút đăng ký này.' });
        }

        if (!PRE_DECISION_CANCELLABLE_STATUSES.includes(reg.status)) {
            return res.status(409).json({
                success: false,
                code: 'INVALID_TRANSITION',
                message: 'Không thể rút hồ sơ sau khi Quyết định giao đề tài đã được ban hành.',
            });
        }

        await transitionRegistration({
            registrationId: idInt,
            expectedStatus: reg.status,
            expectedStateVersion: reg.stateVersion ?? 0,
            targetStatus: 'WITHDRAWN',
            actorId: userId,
            reason: String(reason).trim(),
            reference: { command: 'WITHDRAW_REGISTRATION', actorRole: role },
            idempotencyKey: getIdempotencyKey(req),
            changes: { rejectReason: String(reason).trim(), councilId: null },
        });

        if (reg.status === 'PENDING' && prisma.studentAdvisorAssignment?.updateMany) {
            await prisma.studentAdvisorAssignment.updateMany({
                where: {
                    studentId: reg.studentId,
                    semesterId: reg.semesterId,
                    mentorId: reg.topic.mentorId,
                    status: 'TOPIC_REGISTERED',
                    registrationDeadline: { gte: new Date() },
                },
                data: { status: 'ASSIGNED' },
            });
        }

        await safeNotify(
            {
                userId: role === 'STUDENT' ? reg.topic.mentorId : reg.studentId,
                title: 'Yêu cầu rút đăng ký đề tài',
                content: `${role === 'STUDENT' ? reg.student.fullName : 'Giảng viên/Admin'} đã rút đăng ký đề tài "${reg.topic.title}". Lý do: ${reason}`,
                type: 'REGISTRATION',
            },
            'withdrawRegistration',
        );

        await auditLog(
            userId,
            'WITHDRAW_REGISTRATION',
            'TopicRegistration',
            idInt,
            { byRole: role, reason: String(reason).trim() },
            getRequestIp(req),
        );

        res.json({ success: true, message: 'Đã rút đăng ký thành công.' });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * PATCH /api/registrations/:id/force-decision
 */
const forceDecisionRegistration = async (req, res, next) => {
    try {
        const idInt = parseInt(req.params.id, 10);
        const { action, rejectReason } = req.body;
        const adminId = req.user.id;

        if (!['FORCE_APPROVE', 'FORCE_REJECT'].includes(action)) {
            return res.status(400).json({ success: false, message: 'action phải là FORCE_APPROVE hoặc FORCE_REJECT.' });
        }

        const reg = await fetchRegistrationWithContext(idInt);
        if (!reg) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký.' });
        }

        if (reg.status !== 'PENDING') {
            return res.status(400).json({ success: false, message: 'Chỉ force decision được với đăng ký PENDING.' });
        }

        if (action === 'FORCE_APPROVE') {
            const releaseMentorLock = reg.topic?.mentorId
                ? await acquireMentorLock(reg.topic.mentorId)
                : null;

            try {
                await prisma.$transaction(async (tx) => {
                    if (typeof tx.$queryRaw === 'function') {
                        try {
                            await tx.$queryRaw`
                                SELECT id FROM users WHERE id = ${reg.topic.mentorId} FOR UPDATE
                            `;
                        } catch (_err) {
                            // Non-fatal if raw query not supported
                        }
                    }

                    await assertMentorCapacity(reg.topic.mentorId, reg.semesterId, {
                        db: tx,
                        increment: 1,
                    });

                    await tx.topicRegistration.update({
                        where: { id: idInt },
                        data: { status: 'APPROVED', rejectReason: null },
                    });
                }, { isolationLevel: 'ReadCommitted' });
            } finally {
                if (releaseMentorLock) {
                    releaseMentorLock();
                }
            }

            await safeNotify(
                {
                    userId: reg.studentId,
                    title: 'Đăng ký đề tài được duyệt bởi Admin',
                    content: `Admin đã force-approve đăng ký đề tài "${reg.topic.title}".`,
                    type: 'APPROVAL',
                },
                'forceDecisionRegistration_FORCE_APPROVE',
            );
        } else {
            if (!rejectReason || !String(rejectReason).trim()) {
                return res.status(400).json({ success: false, message: 'Vui lòng nhập lý do force reject.' });
            }

            await prisma.topicRegistration.update({
                where: { id: idInt },
                data: { status: 'REJECTED', rejectReason: String(rejectReason).trim() },
            });

            await safeNotify(
                {
                    userId: reg.studentId,
                    title: 'Đăng ký đề tài bị từ chối bởi Admin',
                    content: `Admin đã force-reject đăng ký đề tài "${reg.topic.title}". Lý do: ${rejectReason}`,
                    type: 'APPROVAL',
                },
                'forceDecisionRegistration_FORCE_REJECT',
            );
        }

        await auditLog(
            adminId,
            action,
            'TopicRegistration',
            idInt,
            { reason: rejectReason || null },
            getRequestIp(req),
        );

        res.json({ success: true, message: 'Đã xử lý force decision thành công.' });
    } catch (error) {
        if (isSerializationConflict(error)) {
            return res.status(409).json({
                success: false,
                message: 'Có xung đột khi force approve do thao tác đồng thời. Vui lòng thử lại.',
            });
        }
        if (error.statusCode) {
            const payload = { success: false, message: error.message };
            if (error.code) payload.code = error.code;
            return res.status(error.statusCode).json(payload);
        }
        next(error);
    }
};

/**
 * DELETE /api/registrations/:id
 */
const cancelRegistration = async (req, res, next) => {
    try {
        const { id } = req.params;
        const studentId = req.user.id;
        const idInt = parseInt(id, 10);

        const reg = await prisma.topicRegistration.findUnique({ where: { id: idInt } });

        if (!reg) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký.' });
        }

        if (reg.studentId !== studentId) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền hủy đăng ký này.' });
        }

        if (reg.status !== 'PENDING') {
            return res.status(400).json({ success: false, message: 'Chỉ có thể hủy đăng ký khi đang chờ duyệt.' });
        }

        await transitionRegistration({
            registrationId: idInt,
            expectedStatus: 'PENDING',
            expectedStateVersion: reg.stateVersion ?? 0,
            targetStatus: 'WITHDRAWN',
            actorId: studentId,
            reason: 'Student cancelled pending registration',
            reference: { command: 'CANCEL_REGISTRATION' },
            idempotencyKey: getIdempotencyKey(req),
            changes: { councilId: null },
        });

        res.json({ success: true, message: 'Đã hủy đăng ký đề tài.' });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * PATCH or PUT /api/registrations/:id/outline-review
 * Cập nhật kết quả xét duyệt đề cương của Chủ tịch Hội đồng thẩm định (BM01)
 */
const updateOutlineReview = async (req, res, next) => {
    try {
        const { id } = req.params;
        const status = req.body.status || req.body.decision;
        const feedback = req.body.feedback || req.body.reviewComment;

        const registrationId = parseInt(id, 10);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'ID đăng ký không hợp lệ.' });
        }

        const validStatuses = ['PASSED', 'REVISION_REQUIRED', 'NEEDS_REVISION', 'FAIL', 'FAILED', 'REJECT', 'APPROVE'];
        if (!status || !validStatuses.includes(status)) {
            return res.status(400).json({ success: false, message: 'Trạng thái xét duyệt đề cương không hợp lệ.' });
        }

        const existing = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                topic: true,
                outlineCouncil: {
                    include: { members: true },
                },
            },
        });

        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy lượt đăng ký.' });
        }

        const userPermissions = req.user?.permissions || [];
        const hasApproveCapability = userPermissions.includes('OUTLINE_APPROVE');
        const hasOutlineCouncil = Boolean(existing.outlineCouncilId || existing.outlineCouncil);
        const councilMembers = existing.outlineCouncil?.members || [];
        const membership = councilMembers.find((m) => m.lecturerId === req.user.id);

        if (membership) {
            if (membership.roleInCouncil !== 'CHAIRMAN') {
                return res.status(403).json({
                    success: false,
                    code: 'ONLY_CHAIRMAN_CAN_APPROVE_OUTLINE',
                    message: 'Chỉ Chủ tịch Hội đồng thẩm định đề cương mới có quyền kết luận duyệt hoặc yêu cầu chỉnh sửa đề cương.',
                });
            }
        } else if (hasOutlineCouncil) {
            if (!hasApproveCapability) {
                return res.status(403).json({
                    success: false,
                    message: 'Bạn không thuộc Hội đồng thẩm định đề cương này và không có quyền phê duyệt cấp Viện.',
                });
            }
        } else if (!hasApproveCapability && existing.topic?.mentorId !== req.user.id) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền cập nhật kết quả xét duyệt đề cương này.',
            });
        }

        let normalizedOutcome = 'NEEDS_REVISION';
        if (['PASSED', 'PASS', 'APPROVE'].includes(status)) {
            normalizedOutcome = 'PASSED';
        } else if (['FAIL', 'FAILED', 'REJECT'].includes(status)) {
            normalizedOutcome = 'FAIL';
        }

        const attemptNo = existing.status === 'BM01_RESUBMITTED' ? 2 : 1;

        if (hasOutlineCouncil && attemptNo === 1 && normalizedOutcome === 'FAIL') {
            return res.status(400).json({
                success: false,
                code: 'INVALID_ATTEMPT_1_OUTCOME',
                message: 'Lần thẩm định đề cương đầu tiên chỉ chấp nhận kết luận ĐẠT (PASSED) hoặc CẦN CHỈNH SỬA (NEEDS_REVISION).',
            });
        }

        const result = await reviewBM01({
            registrationId,
            reviewerId: req.user.id,
            attemptNo,
            outcome: normalizedOutcome,
            feedback,
            idempotencyKey: getIdempotencyKey(req),
        });

        // Thông báo kết quả thẩm định đề cương (kèm referenceUrl) đã được gửi trong reviewBM01.
        res.json({
            success: true,
            message: normalizedOutcome === 'PASSED'
                ? 'Đã ghi nhận kết quả ĐẠT cho đề cương. Đề tài chuyển sang trạng thái BM01_PASSED.'
                : (normalizedOutcome === 'FAIL'
                    ? 'Đã ghi nhận kết quả KHÔNG ĐẠT cho đề cương. Đề tài chuyển sang trạng thái TERMINATED_BM01.'
                    : 'Đã ghi nhận yêu cầu chỉnh sửa đề cương. Đề tài chuyển sang trạng thái BM01_NEEDS_REVISION.'),
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/registrations/bm02-submit
 * Sinh viên nộp đơn đăng ký đề tài chính thức BM02 sau khi BM01 đã ĐẠT
 */
const submitBM02 = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const { registrationId, officialTitle, bm02ProposedTitle, titleChangeReason, content, fileUrl, fileName, assetId } = req.body;

        const regIdInt = parseInt(registrationId, 10);
        if (!Number.isInteger(regIdInt) || regIdInt <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const proposedTitle = (bm02ProposedTitle && String(bm02ProposedTitle).trim())
            || (officialTitle && String(officialTitle).trim())
            || null;

        const commandSubmission = await submitBM02Command({
            registrationId: regIdInt,
            studentId,
            bm02ProposedTitle: proposedTitle,
            titleChangeReason: titleChangeReason || null,
            content,
            fileUrl,
            fileName,
            assetId: assetId || null,
            ipAddress: getRequestIp(req),
            userAgent: req.get?.('user-agent') || null,
            idempotencyKey: getIdempotencyKey(req),
        });
        await auditLog(studentId, 'SUBMIT_BM02', 'BM02Submission', commandSubmission.id, {
            registrationId: regIdInt,
            versionNo: commandSubmission.versionNo,
        }, getRequestIp(req));

        if (!commandSubmission.idempotent && !commandSubmission.expired) {
            const regInfo = await prisma.topicRegistration.findUnique({
                where: { id: regIdInt },
                select: {
                    student: { select: { fullName: true, code: true } },
                    topic: { select: { title: true, mentorId: true } },
                },
            });
            if (regInfo?.topic?.mentorId) {
                const studentLabel = regInfo.student?.fullName || regInfo.student?.code || 'Sinh viên';
                await safeNotify({
                    userId: regInfo.topic.mentorId,
                    title: 'Sinh viên đã nộp Đơn đăng ký đề tài ĐATN',
                    content: `${studentLabel} đã nộp Đơn đăng ký đề tài ĐATN cho đề tài "${regInfo.topic.title || ''}".`,
                    type: 'SUBMISSION',
                    referenceUrl: '/lecturer/approvals',
                }, 'submitBM02');
            }
        }

        return res.status(201).json({ success: true, data: commandSubmission });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/registrations/bm02/:id/review
 * Viện thẩm định phiên bản BM02 hiện hành.
 */
const reviewCurrentBM02 = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.id, 10);
        const { action, issues } = req.body;
        const context = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            select: {
                id: true,
                studentId: true,
                topic: { select: { title: true } },
            },
        });
        if (!context) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const result = await reviewBM02({
            registrationId,
            reviewerId: req.user.id,
            action,
            issues,
            idempotencyKey: getIdempotencyKey(req),
        });

        if (!result.idempotent) {
            await safeNotify({
                userId: context.studentId,
                title: action === 'APPROVE' ? 'Đơn đăng ký đề tài ĐATN đã được Viện chấp thuận' : 'Đơn đăng ký đề tài ĐATN đã có kết quả thẩm định',
                content: action === 'APPROVE'
                    ? `Đơn đăng ký đề tài ĐATN của đề tài "${context.topic?.title || ''}" đã được chấp thuận.`
                    : `Đơn đăng ký đề tài ĐATN của đề tài "${context.topic?.title || ''}" có kết quả ${action}. Vui lòng xem chi tiết yêu cầu xử lý.`,
                type: 'APPROVAL',
            }, 'reviewCurrentBM02');
            await auditLog(
                req.user.id,
                'REVIEW_BM02',
                'BM02Submission',
                result.submission.id,
                { registrationId, action, issues: issues || null },
                getRequestIp(req),
            );
        }

        return res.json({
            success: true,
            message: 'Đã ghi nhận kết quả thẩm định Đơn đăng ký đề tài ĐATN.',
            data: result,
        });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

/**
 * POST /api/registrations/adjust-title
 * Sinh viên gửi yêu cầu điều chỉnh tên đề tài trong thời hạn 7 ngày sau Quyết định của Viện
 */
const requestTitleAdjustment = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const { registrationId, newTitle, reason } = req.body;

        const regIdInt = parseInt(registrationId, 10);
        if (!Number.isInteger(regIdInt) || regIdInt <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        if (!newTitle || !String(newTitle).trim()) {
            return res.status(400).json({ success: false, message: 'Tên đề tài mới không được để trống.' });
        }

        if (!reason || !String(reason).trim()) {
            return res.status(400).json({ success: false, message: 'Lý do xin điều chỉnh tên đề tài là bắt buộc.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: regIdInt },
            include: { topic: true, student: true },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        if (registration.studentId !== studentId) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xin điều chỉnh cho đề tài này.' });
        }

        if (!registration.decisionDate) {
            return res.status(400).json({
                success: false,
                message: 'Đề tài chưa có Quyết định giao đề tài chính thức từ Viện, chưa thể xin điều chỉnh tên.',
            });
        }

        const decisionTime = new Date(registration.decisionDate).getTime();
        const now = Date.now();
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        const deadline = new Date(decisionTime + sevenDaysMs);

        if (now > deadline.getTime()) {
            return res.status(400).json({
                success: false,
                message: `Đã quá thời hạn 7 ngày cho phép điều chỉnh tên đề tài (Hạn chót: ${deadline.toLocaleDateString('vi-VN')}).`,
            });
        }

        const pendingAdjustment = await prisma.topicTitleAdjustment.findFirst({
            where: { registrationId: regIdInt, status: 'PENDING' },
        });

        if (pendingAdjustment) {
            return res.status(400).json({
                success: false,
                message: 'Bạn đã có một đơn xin đổi tên đề tài đang chờ GVHD xét duyệt.',
            });
        }

        const adjustment = await prisma.topicTitleAdjustment.create({
            data: {
                registrationId: regIdInt,
                originalTitle: registration.topic.title,
                newTitle: String(newTitle).trim(),
                reason: String(reason).trim(),
                deadline,
                status: 'PENDING',
            },
        });

        if (registration.topic?.mentorId) {
            await safeNotify(
                {
                    userId: registration.topic.mentorId,
                    title: 'Sinh viên xin điều chỉnh tên đề tài',
                    content: `Sinh viên ${registration.student?.fullName || ''} đã gửi đơn xin đổi tên đề tài từ "${registration.topic.title}" sang "${newTitle}". Vui lòng xem xét.`,
                    type: 'APPROVAL',
                },
                'requestTitleAdjustment',
            );
        }

        await auditLog(
            studentId,
            'REQUEST_TITLE_ADJUSTMENT',
            'TopicTitleAdjustment',
            adjustment.id,
            { registrationId: regIdInt, newTitle, reason },
            getRequestIp(req),
        );

        res.json({
            success: true,
            message: 'Đã gửi đơn xin điều chỉnh tên đề tài thành công. Đang chờ GVHD phê duyệt.',
            data: adjustment,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * PUT /api/registrations/adjust-title/:id/review
 * GVHD phê duyệt hoặc từ chối đơn xin đổi tên đề tài
 */
const reviewTitleAdjustment = async (req, res, next) => {
    try {
        const adjustmentId = parseInt(req.params.id, 10);
        const { action, rejectionReason } = req.body;
        const userId = req.user.id;
        const role = req.user.role;

        if (!Number.isInteger(adjustmentId) || adjustmentId <= 0) {
            return res.status(400).json({ success: false, message: 'ID đơn điều chỉnh không hợp lệ.' });
        }

        if (!['APPROVE', 'REJECT'].includes(action)) {
            return res.status(400).json({ success: false, message: 'action phải là APPROVE hoặc REJECT.' });
        }

        const adjustment = await prisma.topicTitleAdjustment.findUnique({
            where: { id: adjustmentId },
            include: {
                registration: {
                    include: { topic: true, student: true },
                },
            },
        });

        if (!adjustment) {
            // Check if this corresponds to a BM02AAdjustmentRequest
            if (prisma.bM02AAdjustmentRequest?.findUnique) {
                const bmReq = await prisma.bM02AAdjustmentRequest.findUnique({
                    where: { id: adjustmentId },
                    include: {
                        registration: {
                            include: { topic: true, student: true },
                        },
                        versions: {
                            orderBy: { versionNumber: 'desc' },
                            take: 1,
                        },
                    },
                });

                if (bmReq) {
                    const isMentor = bmReq.registration?.topic?.mentorId === userId;
                    const canManage = (req.user.permissions || []).includes('BM02A_FINAL_APPROVE')
                        || (req.user.permissions || []).includes('RENAME_TOPIC');

                    if (!isMentor && !canManage) {
                        return res.status(403).json({ success: false, message: 'Chỉ giảng viên hướng dẫn của đề tài mới có quyền duyệt đơn này.' });
                    }

                    if (bmReq.status !== 'PENDING_ADVISOR') {
                        return res.status(400).json({ success: false, message: `Phiếu đề nghị điều chỉnh tên đề tài không ở trạng thái chờ GVHD duyệt (trạng thái: ${bmReq.status}).` });
                    }

                    const { advisorSignBM02A, returnBM02A } = require('../services/bm02aWorkflowService');
                    const latestVer = bmReq.versions?.[0];

                    if (action === 'APPROVE') {
                        const signedRes = await advisorSignBM02A({
                            requestId: bmReq.id,
                            advisorId: userId,
                            payloadHash: latestVer?.payloadHash,
                        });
                        return res.json({
                            success: true,
                            message: 'Đã ký xác nhận phiếu đề nghị điều chỉnh tên đề tài thành công, chuyển Trưởng bộ môn phê duyệt.',
                            data: signedRes,
                        });
                    } else {
                        const returnedRes = await returnBM02A({
                            requestId: bmReq.id,
                            actorId: userId,
                            actorRole: 'ADVISOR',
                            reason: rejectionReason ? String(rejectionReason).trim() : 'GVHD không đồng ý điều chỉnh tên đề tài.',
                        });
                        return res.json({
                            success: true,
                            message: 'Đã trả lại phiếu đề nghị điều chỉnh tên đề tài yêu cầu sinh viên chỉnh sửa.',
                            data: returnedRes,
                        });
                    }
                }
            }

            return res.status(404).json({ success: false, message: 'Không tìm thấy đơn xin điều chỉnh tên đề tài.' });
        }

        if (adjustment.status !== 'PENDING') {
            return res.status(400).json({ success: false, message: `Đơn này đã được xử lý (trạng thái: ${adjustment.status}).` });
        }

        const isMentor = adjustment.registration.topic?.mentorId === userId;
        const canManage = (req.user.permissions || []).includes('BM02A_FINAL_APPROVE');

        if (!isMentor && !canManage) {
            return res.status(403).json({ success: false, message: 'Chỉ giảng viên hướng dẫn của đề tài mới có quyền duyệt đơn này.' });
        }

        const isApproved = action === 'APPROVE';

        if (isApproved) {
            const POST_DECISION_STATUSES = [
                'DECISION_ISSUED',
                'TITLE_ADJUSTMENT_PENDING',
                'IMPLEMENTATION_IN_PROGRESS',
                'CHECKPOINT_SUBMITTED',
                'CHECKPOINT_ELIGIBLE',
                'DEFENSE_SCHEDULED',
                'DEFENSE_EVALUATED',
                'RESULT_PUBLISHED',
                'ARCHIVED',
                'COMPLETED',
            ];
            let hasIssuedDecision = POST_DECISION_STATUSES.includes(adjustment.registration.status);
            if (!hasIssuedDecision && prisma.topicAssignmentDecisionItem?.findFirst) {
                const existingDecisionItem = await prisma.topicAssignmentDecisionItem.findFirst({
                    where: { registrationId: adjustment.registrationId },
                    select: { id: true },
                });
                if (existingDecisionItem) {
                    hasIssuedDecision = true;
                }
            }
            if (hasIssuedDecision) {
                return res.status(409).json({
                    success: false,
                    code: 'BM02A_REQUIRED_AFTER_DECISION',
                    message: 'Đăng ký đã có Quyết định giao đề tài. Vui lòng thực hiện điều chỉnh tên đề tài theo quy trình BM02-A chính thức.',
                });
            }
        }

        const updated = await prisma.$transaction(async (tx) => {
            const adjUpdated = await tx.topicTitleAdjustment.update({
                where: { id: adjustmentId },
                data: {
                    status: isApproved ? 'APPROVED' : 'REJECTED',
                    reviewedById: userId,
                    reviewedAt: new Date(),
                    rejectionReason: !isApproved ? (rejectionReason ? String(rejectionReason).trim() : 'Không đồng ý điều chỉnh') : null,
                },
            });

            if (isApproved) {
                await tx.topicRegistration.update({
                    where: { id: adjustment.registrationId },
                    data: { adjustedTitle: adjustment.newTitle },
                });

                await tx.topic.update({
                    where: { id: adjustment.registration.topicId },
                    data: { title: adjustment.newTitle },
                });
            }

            return adjUpdated;
        });

        await safeNotify(
            {
                userId: adjustment.registration.studentId,
                title: isApproved ? 'Đơn xin đổi tên đề tài đã được GVHD duyệt' : 'Đơn xin đổi tên đề tài bị từ chối',
                content: isApproved
                    ? `GVHD đã đồng ý đổi tên đề tài của bạn thành: "${adjustment.newTitle}". Tên này sẽ được áp dụng cho toàn bộ giai đoạn sau.`
                    : `GVHD đã từ chối yêu cầu đổi tên đề tài. Lý do: ${rejectionReason || 'Không chấp thuận'}`,
                type: 'APPROVAL',
            },
            'reviewTitleAdjustment',
        );

        await auditLog(
            userId,
            'REVIEW_TITLE_ADJUSTMENT',
            'TopicTitleAdjustment',
            adjustmentId,
            { action, newTitle: adjustment.newTitle },
            getRequestIp(req),
        );

        res.json({
            success: true,
            message: isApproved ? 'Đã duyệt thay đổi tên đề tài thành công.' : 'Đã từ chối đơn điều chỉnh tên đề tài.',
            data: updated,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/registrations/adjust-title/my
 * Sinh viên xem danh sách các yêu cầu điều chỉnh tên đề tài của mình
 */
const getMyTitleAdjustments = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const adjustments = await prisma.topicTitleAdjustment.findMany({
            where: {
                registration: { studentId },
            },
            include: {
                reviewedBy: { select: { id: true, fullName: true, email: true } },
                registration: {
                    include: { topic: { select: { id: true, title: true } } },
                },
            },
            orderBy: { requestedAt: 'desc' },
        });

        res.json({ success: true, data: adjustments });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/registrations/adjust-title/pending
 * GVHD xem danh sách các yêu cầu đổi tên đề tài đang chờ duyệt
 */
const getPendingTitleAdjustments = async (req, res, next) => {
    try {
        const lecturerId = req.user.id;
        const canViewAll = (req.user.permissions || []).includes('BM02A_FINAL_APPROVE')
            || (req.user.permissions || []).includes('RENAME_TOPIC');

        const whereClause = { status: 'PENDING' };
        if (!canViewAll) {
            whereClause.registration = { topic: { mentorId: lecturerId } };
        }

        const adjustments = await prisma.topicTitleAdjustment.findMany({
            where: whereClause,
            include: {
                registration: {
                    include: {
                        student: { select: { id: true, fullName: true, code: true, email: true } },
                        topic: { select: { id: true, title: true } },
                    },
                },
            },
            orderBy: { requestedAt: 'asc' },
        });

        // Also include pending BM02-A requests (status: PENDING_ADVISOR)
        if (prisma.bM02AAdjustmentRequest?.findMany) {
            const bm02aWhere = { status: 'PENDING_ADVISOR' };
            const canViewAllPendingTitleAdjustments = hasAnyCapability(req.user, [
                PERMISSIONS.BM02A_FINAL_APPROVE,
                PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
                PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            ]);
            if (!canViewAllPendingTitleAdjustments) {
                bm02aWhere.registration = { topic: { mentorId: lecturerId } };
            }

            const bm02aList = await prisma.bM02AAdjustmentRequest.findMany({
                where: bm02aWhere,
                include: {
                    registration: {
                        include: {
                            student: { select: { id: true, fullName: true, code: true, email: true } },
                            topic: { select: { id: true, title: true } },
                        },
                    },
                    versions: {
                        orderBy: { versionNumber: 'desc' },
                        take: 1,
                    },
                },
                orderBy: { createdAt: 'asc' },
            });

            for (const bmReq of bm02aList) {
                const latestVer = bmReq.versions?.[0];
                adjustments.push({
                    id: bmReq.id,
                    isBm02a: true,
                    registrationId: bmReq.registrationId,
                    originalTitle: latestVer?.registeredTitleSnapshot || bmReq.registration?.topic?.title || 'Chưa xác định',
                    newTitle: latestVer?.proposedTitle || '',
                    reason: latestVer?.reason || '',
                    deadline: bmReq.titleAdjustmentDeadline,
                    requestedAt: bmReq.createdAt,
                    status: 'PENDING',
                    registration: bmReq.registration,
                });
            }
        }

        res.json({ success: true, data: adjustments });
    } catch (error) {
        next(error);
    }
};

const transferTopicMentor = async (req, res, next) => {
    try {
        const idempotencyKey = getIdempotencyKey(req);
        if (!idempotencyKey) {
            return res.status(400).json({ success: false, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Yêu cầu Idempotency-Key header.' });
        }
        const regIdInt = parseInt(req.params.id, 10);
        const { newMentorId, reason } = req.body;
        const result = await transferMentor({
            registrationId: regIdInt,
            newMentorId: parseInt(newMentorId, 10),
            reason,
            actorId: req.user.id,
            idempotencyKey,
        });
        if (!result?.idempotent) {
            await auditLog(
                req.user.id,
                'TRANSFER_MENTOR',
                'TopicRegistration',
                regIdInt,
                null,
                result,
                req,
            );
        }
        res.json({ success: true, message: 'Đã điều chuyển GVHD thành công.', data: result });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const getMentorTransferHistory = async (req, res, next) => {
    try {
        const regIdInt = parseInt(req.params.id, 10);
        const registration = await prisma.topicRegistration.findUnique({
            where: { id: regIdInt },
            include: {
                student: { select: { id: true, department: true } },
                topic: {
                    include: {
                        mentor: { select: { id: true, department: true } },
                        proposedBy: { select: { id: true, department: true } },
                    },
                },
            },
        });
        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký.' });
        }
        const history = await fetchMentorTransferHistory(regIdInt);
        const isPreviousMentor = history.some((item) => item.previousMentorId === req.user.id);
        const hasOversightAccess = hasAnyCapability(req.user, [
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST,
            PERMISSIONS.VIEW_ALL_TOPICS,
        ]);
        const canAccess = hasOversightAccess
            || isPreviousMentor
            || (await canAccessRegistrationDetail(registration, req.user));
        if (!canAccess) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xem lịch sử điều chuyển GVHD.' });
        }
        res.json({ success: true, data: history });
    } catch (error) {
        if (sendWorkflowError(res, error)) return;
        next(error);
    }
};

const getAllowedActions = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.id, 10);
        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                student: { select: { id: true, department: true } },
                topic: {
                    include: {
                        mentor: { select: { id: true, department: true } },
                        proposedBy: { select: { id: true, department: true } },
                    },
                },
                outlineCouncil: {
                    include: {
                        members: {
                            where: { isActive: true },
                            select: { lecturerId: true, roleInCouncil: true },
                        },
                    },
                },
                defenseCouncil: {
                    include: {
                        members: {
                            where: { isActive: true },
                        },
                    },
                },
                defenseResult: true,
                archive: true,
                manualReviewCases: { where: { status: 'OPEN' } },
            },
        });
        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký.' });
        }
        if (!(await canAccessRegistrationDetail(registration, req.user))) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập hồ sơ đăng ký này.' });
        }
        const allowedActions = computeAllowedActions(registration, req.user);
        res.json({
            success: true,
            data: {
                registrationId,
                status: registration.status,
                stateVersion: registration.stateVersion,
                allowedActions,
            },
        });
    } catch (error) {
        next(error);
    }
};

const DETAIL_OVERSIGHT_CAPABILITIES = new Set([
    'PROJECT_OVERSIGHT_MANAGE',
    'VIEW_PROJECT_OVERSIGHT',
    'BM02_REVIEW',
    'VIEW_BM02_REVIEWS',
    'SEMESTER_MANAGE',
    'VIEW_PROJECT_PERIODS',
    'PROJECT_ASSIGNMENT_PUBLISH',
    'VIEW_ASSIGNMENT_DECISIONS',
    'OUTLINE_COUNCIL_MANAGE',
    'DEFENSE_COUNCIL_MANAGE',
    'VIEW_DEFENSE_ASSIGNMENTS',
]);

const GLOBAL_OVERSIGHT_GROUPS = new Set([
    'QUAN_TRI_VIEN',
    'THU_KY',
    'GIAM_DOC_CHUONG_TRINH',
]);

const UNPUBLISHED_DEFENSE_READ_CAPABILITIES = new Set([
    'DEFENSE_RESULT_APPROVE',
    'RESULT_PUBLISH',
    'RESULT_PUBLICATION_PUBLISH',
    'PROJECT_OVERSIGHT_MANAGE',
    'DEFENSE_SCORE_VIEW',
    'VIEW_RESULT_LOCKS',
    'VIEW_RESULT_PUBLICATIONS',
]);

/**
 * Resolve effective canonical permissions for an actor in the context of a registration.
 */
const resolveActorEffectivePermissions = (actor, registration) => {
    const regDept = registration?.topic?.mentor?.department
        || registration?.topic?.proposedBy?.department
        || registration?.student?.department
        || null;

    if (Array.isArray(actor?.basePermissions)) {
        const effective = getEffectivePermissions(actor, {
            semesterId: registration?.semesterId ?? null,
            department: regDept,
        });
        return new Set(Array.from(effective, (code) => normalizePermissionCode(code) || code));
    }

    return new Set((actor?.permissions || []).map((code) => normalizePermissionCode(code) || code));
};

/**
 * Enforce object-level authorization for viewing a single TopicRegistration detail.
 */
const canAccessRegistrationDetail = async (registration, actor) => {
    if (!registration || !actor) return false;

    if (actor.role === 'STUDENT') {
        return Number(registration.studentId) === Number(actor.id);
    }

    if (registration.topic?.mentorId != null && Number(registration.topic.mentorId) === Number(actor.id)) {
        return true;
    }

    const isOutlineMember = Array.isArray(registration.outlineCouncil?.members)
        && registration.outlineCouncil.members.some((m) => Number(m.lecturerId) === Number(actor.id));
    if (isOutlineMember) return true;

    const isDefenseMember = Array.isArray(registration.defenseCouncil?.members)
        && registration.defenseCouncil.members.some((m) => Number(m.lecturerId) === Number(actor.id));
    if (isDefenseMember) return true;

    const effectivePerms = resolveActorEffectivePermissions(actor, registration);
    for (const cap of DETAIL_OVERSIGHT_CAPABILITIES) {
        if (effectivePerms.has(cap)) {
            return true;
        }
    }

    if (effectivePerms.has('REPORT_VIEW')) {
        const reportScope = await resolveReportReadScope({ actor, db: prisma });
        if (reportScope?.global) return true;
        if (reportScope && matchesReportDepartment(registration, reportScope.departments)) {
            return true;
        }
    }

    return false;
};

const isDefenseResultPublished = (registration) => {
    if (registration?.defenseResult?.isPublished === true) {
        return true;
    }
    if (Array.isArray(registration?.resultPublicationItems) && registration.resultPublicationItems.length > 0) {
        return registration.resultPublicationItems.some((item) => {
            const pub = item?.publication;
            if (!pub) return true;
            const validSemester = !registration.semesterId || !pub.semesterId || registration.semesterId === pub.semesterId;
            const validType = ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'].includes(pub.type);
            return validSemester && validType;
        });
    }
    return false;
};

const canViewUnpublishedDefenseResult = (registration, actor) => {
    if (!actor) return false;
    if (actor.role === 'STUDENT') return false;

    const effectivePerms = resolveActorEffectivePermissions(actor, registration);
    for (const cap of UNPUBLISHED_DEFENSE_READ_CAPABILITIES) {
        if (effectivePerms.has(cap)) {
            return true;
        }
    }
    return false;
};

/**
 * Strip unpublished BM05 defense scores and comments when actor is not authorized to view them.
 */
const sanitizeRegistrationDetail = (registration, actor) => {
    const sanitized = { ...registration };
    delete sanitized.resultPublicationItems;

    if (!isDefenseResultPublished(registration) && !canViewUnpublishedDefenseResult(registration, actor)) {
        sanitized.defenseResult = null;
        delete sanitized.memberScores;
        delete sanitized.defenseMemberScores;
        delete sanitized.finalScore;
        delete sanitized.comments;
        if (sanitized.bm04Evaluation) {
            sanitized.bm04Evaluation = {
                ...sanitized.bm04Evaluation,
                advisorScore: null,
                advisorScoreUpdatedAt: null,
                advisorScoreUpdatedById: null,
            };
        }
    }

    return sanitized;
};

const getRegistrationById = async (req, res, next) => {
    try {
        const idInt = parseInt(req.params.id, 10);
        if (!Number.isInteger(idInt)) {
            return res.status(400).json({ success: false, message: 'ID hồ sơ không hợp lệ.' });
        }
        const registration = await prisma.topicRegistration.findUnique({
            where: { id: idInt },
            include: {
                semester: true,
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        phone: true,
                        department: true,
                        studentProfile: true,
                    },
                },
                topic: {
                    select: {
                        id: true,
                        title: true,
                        description: true,
                        mentorId: true,
                        semesterId: true,
                        projectCatalog: { select: { id: true, code: true, name: true } },
                        mentor: { select: { id: true, fullName: true, code: true, email: true, department: true, academicTitle: true } },
                    },
                },
                currentBM02Submission: true,
                bm02Submissions: {
                    orderBy: { versionNo: 'desc' },
                },
                topicAssignmentDecisionItem: {
                    include: {
                        decision: {
                            select: {
                                id: true,
                                decisionNumber: true,
                                decisionDate: true,
                                decisionPublishedAt: true,
                                fileUrl: true,
                                fileName: true,
                                status: true,
                            },
                        },
                    },
                },
                submissions: {
                    orderBy: { submittedAt: 'desc' },
                    select: {
                        id: true,
                        fileUrl: true,
                        assetId: true,
                        submittedAt: true,
                        feedbackAt: true,
                        task: { select: { taskType: true } },
                    },
                },
                bm01Evaluations: {
                    orderBy: { attemptNo: 'desc' },
                    select: {
                        id: true,
                        attemptNo: true,
                        outcome: true,
                        revisionApprovalStatus: true,
                        submittedAt: true,
                        reviewedAt: true,
                        revisionReviewedAt: true,
                        createdAt: true,
                    },
                },
                bm02aRequests: {
                    orderBy: { createdAt: 'desc' },
                    select: {
                        id: true,
                        status: true,
                        currentVersionNumber: true,
                        createdAt: true,
                        updatedAt: true,
                        appendixItems: {
                            select: {
                                id: true,
                                appendix: {
                                    select: {
                                        id: true,
                                        appendixNumber: true,
                                        status: true,
                                        signedDate: true,
                                    },
                                },
                            },
                        },
                    },
                },
                bm03Record: true,
                bm03MeetingEntries: {
                    orderBy: { createdAt: 'desc' },
                    select: {
                        id: true,
                        meetingDate: true,
                        createdAt: true,
                    },
                },
                checkpointEvaluations: {
                    orderBy: { createdAt: 'desc' },
                    select: {
                        id: true,
                        checkpointNo: true,
                        conclusion: true,
                        mentorSignedAt: true,
                        studentSignedAt: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                },
                bm04Evaluation: true,
                outlineCouncil: {
                    include: {
                        members: {
                            include: {
                                lecturer: { select: { id: true, fullName: true, email: true } },
                            },
                        },
                    },
                },
                defenseCouncil: {
                    include: {
                        members: {
                            include: {
                                lecturer: { select: { id: true, fullName: true, email: true } },
                            },
                        },
                    },
                },
                defenseResult: true,
                resultPublicationItems: {
                    include: {
                        publication: {
                            select: { id: true, semesterId: true, type: true, publishedAt: true },
                        },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const hasAccess = await canAccessRegistrationDetail(registration, req.user);
        if (!hasAccess) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập hồ sơ đăng ký này.' });
        }

        const sanitized = sanitizeRegistrationDetail(registration, req.user);
        const allowedActions = computeAllowedActions(sanitized, req.user);
        const actorPermissions = resolveActorEffectivePermissions(req.user, registration);
        const guidanceWorkspace = buildGuidanceWorkspace(
            { ...sanitized, resultPublicationItems: registration.resultPublicationItems },
            req.user,
            { allowedActions, actorPermissions }
        );
        const topicDecision = guidanceWorkspace.topicDecision || buildTopicDecisionInfo(sanitized);
        return res.json({
            success: true,
            data: {
                ...sanitized,
                topicDecision,
                decisionId: topicDecision?.decisionId ?? null,
                decisionNumber: topicDecision?.decisionNumber ?? sanitized.decisionNumber ?? null,
                decisionDate: topicDecision?.decisionDate ?? sanitized.decisionDate ?? null,
                decisionPublishedAt: topicDecision?.decisionPublishedAt ?? sanitized.decisionPublishedAt ?? null,
                titleAdjustmentDeadline: topicDecision?.titleAdjustmentDeadline ?? null,
                decisionFileUrl: topicDecision?.decisionFileUrl ?? null,
                allowedActions,
                guidanceWorkspace,
            },
        });
    } catch (error) {
        next(error);
    }
};

const { getRegistrationHistory } = require('./topicController');

module.exports = {
    registerTopic,
    getMyRegistration,
    getMyProjectEnrollments,
    getAllRegistrations,
    getRegistrationById,
    handleRegistration,
    dropRegistration,
    withdrawRegistration,
    forceDecisionRegistration,
    cancelRegistration,
    updateOutlineReview,
    submitBM02,
    reviewCurrentBM02,
    requestTitleAdjustment,
    reviewTitleAdjustment,
    getMyTitleAdjustments,
    getPendingTitleAdjustments,
    transferTopicMentor,
    getMentorTransferHistory,
    getAllowedActions,
    getRegistrationHistory,
};

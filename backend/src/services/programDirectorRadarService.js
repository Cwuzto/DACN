const prisma = require('../config/database');
const { normalizeLecturerDepartment } = require('../constants/academicUnits');

const ACTIVE_SEMESTER_STATUSES = ['REGISTRATION', 'ONGOING', 'DEFENSE'];

const INACTIVE_REGISTRATION_STATUSES = [
    'REJECTED',
    'WITHDRAWN',
    'DROPPED',
];

const EXECUTION_PHASE_STATUSES = new Set([
    'APPROVED',
    'BM01_PASSED',
    'BM02_APPROVED',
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
    'NOT_ELIGIBLE_FOR_DEFENSE',
    'ELIGIBLE_BY_INSTITUTE',
    'AUTO_NOT_ELIGIBLE',
    'STOP_REVIEW_PENDING',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'SUBMITTED',
    'DEFENDED',
    'COMPLETED',
]);

const COMPLETED_OR_TERMINATED_STATUSES = new Set([
    'DEFENDED',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'COMPLETED',
    'AUTO_TERMINATED',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_BM04',
]);

const BM04_FINAL_STAGE_STATUSES = new Set([
    'BM03_PASSED',
    'BM04_REVIEW',
    'SUBMITTED',
]);

const BM04_ALREADY_RESOLVED_STATUSES = new Set([
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
    'NOT_ELIGIBLE_FOR_DEFENSE',
    'AUTO_NOT_ELIGIBLE',
    'AWAITING_SCORES',
    'AWAITING_FINAL_APPROVAL',
    'DEFENSE_PASSED',
    'DEFENSE_FAILED',
    'PENDING_INSTITUTE_SIGNATURE',
    'ARCHIVE_INCOMPLETE',
    'ARCHIVE_REJECTED',
    'DEFENDED',
    'COMPLETED',
    'AUTO_TERMINATED',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_BM04',
]);

const ACTIVE_STOP_REVIEW_STATUSES = new Set([
    'STOP_REVIEW_PENDING',
    'MORE_INFO_REQUIRED',
    'STOP_APPROVED',
    'AUTO_TERMINATED',
]);

const DEFAULT_MAX_STUDENTS_PER_MENTOR = 10;

const createHttpError = (status, code, message) => {
    const error = new Error(message);
    error.status = status;
    error.code = code;
    return error;
};

/**
 * Chuẩn hóa tên ngành / bộ môn để so khớp nhất quán (trim, bỏ dấu, thường hóa, bỏ tiền tố "bộ môn").
 */
const normalizeDepartmentKey = (value) => {
    if (typeof value !== 'string') return '';
    const canonical = normalizeLecturerDepartment(value);
    const source = canonical || value;
    return String(source)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase()
        .replace(/^bo mon\s+/, '')
        .trim();
};

const extractGroupCodes = (user) => {
    const groups = Array.isArray(user?.permissionGroups) ? user.permissionGroups : [];
    return groups
        .map((entry) => (typeof entry === 'string'
            ? entry
            : (entry?.permissionGroup?.code || entry?.code || null)))
        .filter(Boolean);
};

const resolveRadarScope = ({ user, scopeMode }) => {
    const groupCodes = extractGroupCodes(user);
    const isAdmin = groupCodes.includes('QUAN_TRI_VIEN');
    const isProgramDirector = groupCodes.includes('GIAM_DOC_CHUONG_TRINH');
    const rawUserDepartment = typeof user?.department === 'string' && user.department.trim()
        ? user.department.trim()
        : null;
    const userDepartment = rawUserDepartment
        ? (normalizeLecturerDepartment(rawUserDepartment) || rawUserDepartment)
        : null;
    const userDepartmentKey = normalizeDepartmentKey(userDepartment);
    const requestedMode = String(scopeMode || '').trim().toUpperCase();

    if (isAdmin) {
        if (requestedMode === 'MY_DEPARTMENT' && userDepartmentKey) {
            return {
                effectiveScope: 'MY_DEPARTMENT',
                isReadOnlyScope: false,
                userDepartment,
                userDepartmentKey,
            };
        }
        return {
            effectiveScope: 'ALL',
            isReadOnlyScope: false,
            userDepartment,
            userDepartmentKey,
        };
    }

    if (isProgramDirector) {
        const isInstituteWide = ['vien cong nghe so', 'vien cong nghe thong tin', 'vien cntt'].includes(userDepartmentKey);
        if (isInstituteWide) {
            return {
                effectiveScope: 'ALL',
                isReadOnlyScope: false,
                userDepartment,
                userDepartmentKey,
            };
        }
        if (requestedMode === 'ALL' || !userDepartmentKey) {
            return {
                effectiveScope: 'ALL',
                isReadOnlyScope: true,
                userDepartment,
                userDepartmentKey,
            };
        }
        return {
            effectiveScope: 'MY_DEPARTMENT',
            isReadOnlyScope: false,
            userDepartment,
            userDepartmentKey,
        };
    }

    // Các vai trò quản lý khác (Thư ký, v.v.)
    if (requestedMode === 'MY_DEPARTMENT' && userDepartmentKey) {
        return {
            effectiveScope: 'MY_DEPARTMENT',
            isReadOnlyScope: true,
            userDepartment,
            userDepartmentKey,
        };
    }
    return {
        effectiveScope: 'ALL',
        isReadOnlyScope: true,
        userDepartment,
        userDepartmentKey,
    };
};

const resolveRadarSemester = async (semesterIdParam, db = prisma) => {
    const select = { id: true, code: true, name: true, status: true };

    if (semesterIdParam !== undefined && semesterIdParam !== null && String(semesterIdParam).trim() !== '') {
        const parsed = Number(semesterIdParam);
        if (!Number.isInteger(parsed) || parsed <= 0) {
            throw createHttpError(400, 'INVALID_SEMESTER_ID', 'semesterId không hợp lệ.');
        }
        return db.semester.findUnique({
            where: { id: parsed },
            select,
        });
    }

    const activeSemester = await db.semester.findFirst({
        where: { status: { in: ACTIVE_SEMESTER_STATUSES } },
        orderBy: { id: 'desc' },
        select,
    });
    if (activeSemester) return activeSemester;

    return db.semester.findFirst({
        orderBy: { id: 'desc' },
        select,
    });
};

const resolveRegistrationDepartment = (reg) => (
    reg?.topic?.mentor?.department
    || reg?.topic?.proposedBy?.department
    || reg?.student?.department
    || reg?.student?.studentProfile?.major
    || null
);

const resolveEnrollmentDepartment = (enrollment) => (
    enrollment?.student?.department
    || enrollment?.student?.studentProfile?.major
    || null
);

const hasBm03WarningConclusion = (finalConclusion) => {
    if (!finalConclusion || typeof finalConclusion !== 'string') return false;
    const normalized = finalConclusion
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toUpperCase();
    return (
        normalized.includes('STOP')
        || normalized.includes('DUNG')
        || normalized.includes('FAIL')
        || normalized.includes('KHONG DAT')
        || normalized.includes('CANH BAO')
        || normalized.includes('WARNING')
    );
};

const buildEmptyRadar = (scopeInfo) => ({
    semester: null,
    effectiveScope: scopeInfo.effectiveScope,
    userDepartment: scopeInfo.userDepartment,
    isReadOnlyScope: scopeInfo.isReadOnlyScope,
    summary: {
        totalLecturers: 0,
        overloadedLecturers: 0,
        nearFullLecturers: 0,
        availableLecturers: 0,
        slowEvaluationLecturers: 0,
        totalActiveStudents: 0,
        totalEnrolledStudents: 0,
        atRiskTotal: 0,
        highRiskCount: 0,
        mediumRiskCount: 0,
        noTopicCount: 0,
        bm01RiskCount: 0,
        bm03RiskCount: 0,
        bm04NotRecommendedCount: 0,
        bm04PendingCount: 0,
    },
    mentorWorkload: [],
    atRiskStudents: [],
});

const getProgramDirectorRadar = async ({ semesterId, scopeMode, user, db = prisma } = {}) => {
    const scopeInfo = resolveRadarScope({ user, scopeMode });
    const semester = await resolveRadarSemester(semesterId, db);

    if (!semester) {
        return buildEmptyRadar(scopeInfo);
    }

    const semId = semester.id;

    const [lecturers, lecturerAssignments, registrations, activeEnrollments] = await Promise.all([
        db.user.findMany({
            where: {
                role: 'LECTURER',
                isActive: true,
                // Tài khoản Thư ký thuần (chỉ nhóm THU_KY, không kiêm GVHD) không tính vào tải GVHD
                NOT: {
                    AND: [
                        { permissionGroups: { some: { permissionGroup: { code: 'THU_KY' } } } },
                        { permissionGroups: { none: { permissionGroup: { code: 'GVHD' } } } },
                    ],
                },
            },
            select: {
                id: true,
                code: true,
                fullName: true,
                email: true,
                department: true,
                academicTitle: true,
            },
            orderBy: { fullName: 'asc' },
        }),
        db.lecturerProjectAssignment.findMany({
            where: {
                semesterId: semId,
                status: 'ACTIVE',
            },
            select: {
                lecturerId: true,
                plannedQuota: true,
            },
        }),
        db.topicRegistration.findMany({
            where: {
                semesterId: semId,
                status: { notIn: INACTIVE_REGISTRATION_STATUSES },
            },
            select: {
                id: true,
                studentId: true,
                status: true,
                outlineReviewStatus: true,
                outlineFeedback: true,
                createdAt: true,
                updatedAt: true,
                student: {
                    select: {
                        id: true,
                        code: true,
                        fullName: true,
                        email: true,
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
                        mentorId: true,
                        mentor: {
                            select: {
                                id: true,
                                code: true,
                                fullName: true,
                                department: true,
                            },
                        },
                        proposedBy: {
                            select: {
                                id: true,
                                department: true,
                            },
                        },
                    },
                },
                bm03Record: {
                    select: {
                        id: true,
                        isClosedEarly: true,
                        finalConclusion: true,
                        advisorSignedAt: true,
                        midtermStageEvaluation: {
                            select: { decision: true },
                        },
                        finalStageEvaluation: {
                            select: { decision: true },
                        },
                    },
                },
                bm04Evaluation: {
                    select: {
                        id: true,
                        isLocked: true,
                        conclusion: true,
                        defenseRecommendation: true,
                        status: true,
                    },
                },
                instituteStopReviews: {
                    select: {
                        id: true,
                        status: true,
                    },
                },
            },
        }),
        db.studentProjectEnrollment.findMany({
            where: {
                semesterId: semId,
                status: 'ACTIVE',
            },
            select: {
                id: true,
                studentId: true,
                student: {
                    select: {
                        id: true,
                        code: true,
                        fullName: true,
                        email: true,
                        department: true,
                        studentProfile: {
                            select: {
                                className: true,
                                major: true,
                            },
                        },
                    },
                },
            },
        }),
    ]);

    const filterByMyDepartment = scopeInfo.effectiveScope === 'MY_DEPARTMENT' && Boolean(scopeInfo.userDepartmentKey);

    const scopedLecturers = filterByMyDepartment
        ? (lecturers || []).filter((l) => normalizeDepartmentKey(l.department) === scopeInfo.userDepartmentKey)
        : (lecturers || []);

    const scopedRegistrations = filterByMyDepartment
        ? (registrations || []).filter((reg) => normalizeDepartmentKey(resolveRegistrationDepartment(reg)) === scopeInfo.userDepartmentKey)
        : (registrations || []);

    const scopedEnrollments = filterByMyDepartment
        ? (activeEnrollments || []).filter((enr) => normalizeDepartmentKey(resolveEnrollmentDepartment(enr)) === scopeInfo.userDepartmentKey)
        : (activeEnrollments || []);

    // Map hạn mức sinh viên theo giảng viên từ LecturerProjectAssignment (mặc định 10)
    const lecturerQuotaMap = new Map();
    for (const assignment of (lecturerAssignments || [])) {
        const quota = Number(assignment.plannedQuota);
        if (!Number.isFinite(quota) || quota <= 0) continue;
        const prev = lecturerQuotaMap.get(assignment.lecturerId);
        if (prev === undefined || quota > prev) {
            lecturerQuotaMap.set(assignment.lecturerId, quota);
        }
    }

    // Gom các TopicRegistration theo mentorId (tính toàn học kỳ của giảng viên)
    const regsByMentorId = new Map();
    for (const reg of (registrations || [])) {
        const mentorId = reg?.topic?.mentorId;
        if (!mentorId) continue;
        if (!regsByMentorId.has(mentorId)) {
            regsByMentorId.set(mentorId, []);
        }
        regsByMentorId.get(mentorId).push(reg);
    }

    const mentorWorkload = scopedLecturers.map((lecturer) => {
        const mentorRegs = regsByMentorId.get(lecturer.id) || [];
        const currentStudents = mentorRegs.length;
        const maxStudents = lecturerQuotaMap.get(lecturer.id) || DEFAULT_MAX_STUDENTS_PER_MENTOR;
        const remainingSlots = Math.max(0, maxStudents - currentStudents);
        const loadRatio = maxStudents > 0 ? Math.round((currentStudents / maxStudents) * 100) : 0;

        let loadStatus = 'AVAILABLE';
        if (currentStudents >= maxStudents) {
            loadStatus = 'OVERLOADED';
        } else if (currentStudents >= Math.ceil(maxStudents * 0.8)) {
            loadStatus = 'NEAR_FULL';
        } else if (currentStudents > 0) {
            loadStatus = 'NORMAL';
        }

        let pendingBm03Count = 0;
        let pendingBm04Count = 0;

        for (const reg of mentorRegs) {
            const isInExecution = EXECUTION_PHASE_STATUSES.has(reg.status);
            const isCompletedOrTerminated = COMPLETED_OR_TERMINATED_STATUSES.has(reg.status);

            if (isInExecution && !isCompletedOrTerminated && !reg.bm03Record?.advisorSignedAt) {
                pendingBm03Count += 1;
            }
            if (isInExecution && !isCompletedOrTerminated && !reg.bm04Evaluation?.isLocked) {
                pendingBm04Count += 1;
            }
        }

        const slowEvaluation = currentStudents > 0 && (pendingBm03Count > 0 || pendingBm04Count > 0);

        return {
            lecturerId: lecturer.id,
            code: lecturer.code,
            fullName: lecturer.fullName,
            email: lecturer.email,
            department: lecturer.department,
            academicTitle: lecturer.academicTitle,
            currentStudents,
            maxStudents,
            remainingSlots,
            loadRatio,
            loadStatus,
            pendingBm03Count,
            pendingBm04Count,
            slowEvaluation,
        };
    });

    mentorWorkload.sort((a, b) => {
        const aOver = a.loadStatus === 'OVERLOADED' ? 1 : 0;
        const bOver = b.loadStatus === 'OVERLOADED' ? 1 : 0;
        if (aOver !== bOver) return bOver - aOver;

        const aNear = a.loadStatus === 'NEAR_FULL' ? 1 : 0;
        const bNear = b.loadStatus === 'NEAR_FULL' ? 1 : 0;
        if (aNear !== bNear) return bNear - aNear;

        const aSlow = a.slowEvaluation ? 1 : 0;
        const bSlow = b.slowEvaluation ? 1 : 0;
        if (aSlow !== bSlow) return bSlow - aSlow;

        if (a.currentStudents !== b.currentStudents) {
            return b.currentStudents - a.currentStudents;
        }
        return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'vi');
    });

    // Tập studentId đã có đăng ký đề tài hoạt động trong học kỳ
    const activeRegisteredStudentIds = new Set((registrations || []).map((reg) => reg.studentId));

    const atRiskStudents = [];
    const seenEnrolledStudentIds = new Set();

    // 1. Kiểm tra sinh viên đã ghi danh nhưng chưa đăng ký đề tài (NO_TOPIC)
    for (const enrollment of scopedEnrollments) {
        const student = enrollment.student;
        if (!student || seenEnrolledStudentIds.has(student.id)) continue;
        seenEnrolledStudentIds.add(student.id);

        if (!activeRegisteredStudentIds.has(student.id)) {
            const riskReasons = [
                {
                    code: 'NO_TOPIC',
                    level: 'HIGH',
                    label: 'Chưa đăng ký đề tài',
                },
            ];
            atRiskStudents.push({
                studentId: student.id,
                studentCode: student.code,
                studentName: student.fullName,
                studentEmail: student.email,
                className: student.studentProfile?.className || null,
                department: resolveEnrollmentDepartment(enrollment),
                registrationId: null,
                topicTitle: null,
                status: 'NO_TOPIC',
                mentorId: null,
                mentorName: null,
                mentorCode: null,
                riskLevel: 'HIGH',
                riskReasons,
                riskCodes: ['NO_TOPIC'],
            });
        }
    }

    // 2. Kiểm tra sinh viên có đăng ký đề tài nhưng gặp rủi ro ở BM01 / BM03 / BM04
    for (const reg of scopedRegistrations) {
        const riskReasons = [];

        const isBm01Risk = (
            reg.outlineReviewStatus === 'FAILED'
            || reg.outlineReviewStatus === 'REVISION_REQUIRED'
            || reg.status === 'BM01_NEEDS_REVISION'
            || reg.status === 'TERMINATED_BM01'
        );
        if (isBm01Risk) {
            riskReasons.push({
                code: 'BM01_RISK',
                level: 'HIGH',
                label: (reg.outlineReviewStatus === 'FAILED' || reg.status === 'TERMINATED_BM01')
                    ? 'Đề cương BM01 không đạt'
                    : 'Đề cương BM01 cần chỉnh sửa',
            });
        }

        const hasActiveStopReview = (reg.instituteStopReviews || []).some((sr) => ACTIVE_STOP_REVIEW_STATUSES.has(sr.status));
        const isBm03StopOrWarning = (
            reg.bm03Record?.isClosedEarly === true
            || reg.bm03Record?.midtermStageEvaluation?.decision === 'PROPOSE_STOP'
            || reg.bm03Record?.finalStageEvaluation?.decision === 'PROPOSE_STOP'
            || hasBm03WarningConclusion(reg.bm03Record?.finalConclusion)
            || hasActiveStopReview
            || reg.status === 'STOP_REVIEW_PENDING'
            || reg.status === 'TERMINATED_FAILED_PROGRESS'
            || reg.status === 'AUTO_TERMINATED'
        );
        if (isBm03StopOrWarning) {
            riskReasons.push({
                code: 'BM03_STOP_OR_WARNING',
                level: 'HIGH',
                label: 'Cảnh báo tiến độ / Đề nghị dừng BM03',
            });
        }

        const isBm04NotRecommended = (
            reg.bm04Evaluation?.defenseRecommendation === 'NOT_APPROVE_FOR_DEFENSE'
            || reg.bm04Evaluation?.defenseRecommendation === false
            || reg.bm04Evaluation?.conclusion === 'NOT_AGREED'
            || reg.bm04Evaluation?.conclusion === 'NOT_AGREED_FOR_DEFENSE'
            || reg.status === 'NOT_ELIGIBLE_FOR_DEFENSE'
            || reg.status === 'AUTO_NOT_ELIGIBLE'
            || reg.status === 'TERMINATED_BM04'
        );
        if (isBm04NotRecommended) {
            riskReasons.push({
                code: 'BM04_NOT_RECOMMENDED',
                level: 'HIGH',
                label: 'BM04 không đề nghị bảo vệ',
            });
        }

        const isInFinalEvalPhase = (
            BM04_FINAL_STAGE_STATUSES.has(reg.status)
            || (Boolean(reg.bm03Record?.advisorSignedAt) && !BM04_ALREADY_RESOLVED_STATUSES.has(reg.status))
        );
        const isBm04Pending = isInFinalEvalPhase && !reg.bm04Evaluation?.isLocked && !isBm04NotRecommended;
        if (isBm04Pending) {
            riskReasons.push({
                code: 'BM04_PENDING',
                level: 'MEDIUM',
                label: 'Chưa hoàn tất / chưa khóa đánh giá BM04',
            });
        }

        if (riskReasons.length > 0) {
            const riskLevel = riskReasons.some((r) => r.level === 'HIGH') ? 'HIGH' : 'MEDIUM';
            atRiskStudents.push({
                studentId: reg.student?.id || reg.studentId,
                studentCode: reg.student?.code || null,
                studentName: reg.student?.fullName || null,
                studentEmail: reg.student?.email || null,
                className: reg.student?.studentProfile?.className || null,
                department: resolveRegistrationDepartment(reg),
                registrationId: reg.id,
                topicTitle: reg.topic?.title || null,
                status: reg.status,
                mentorId: reg.topic?.mentor?.id || reg.topic?.mentorId || null,
                mentorName: reg.topic?.mentor?.fullName || null,
                mentorCode: reg.topic?.mentor?.code || null,
                riskLevel,
                riskReasons,
                riskCodes: riskReasons.map((r) => r.code),
            });
        }
    }

    atRiskStudents.sort((a, b) => {
        const aRank = a.riskLevel === 'HIGH' ? 0 : 1;
        const bRank = b.riskLevel === 'HIGH' ? 0 : 1;
        if (aRank !== bRank) return aRank - bRank;
        if (a.riskReasons.length !== b.riskReasons.length) {
            return b.riskReasons.length - a.riskReasons.length;
        }
        return String(a.studentName || '').localeCompare(String(b.studentName || ''), 'vi');
    });

    const summary = {
        totalLecturers: mentorWorkload.length,
        overloadedLecturers: mentorWorkload.filter((m) => m.loadStatus === 'OVERLOADED').length,
        nearFullLecturers: mentorWorkload.filter((m) => m.loadStatus === 'NEAR_FULL').length,
        availableLecturers: mentorWorkload.filter((m) => m.loadStatus === 'AVAILABLE').length,
        slowEvaluationLecturers: mentorWorkload.filter((m) => m.slowEvaluation).length,
        totalActiveStudents: scopedRegistrations.length,
        totalEnrolledStudents: seenEnrolledStudentIds.size,
        atRiskTotal: atRiskStudents.length,
        highRiskCount: atRiskStudents.filter((s) => s.riskLevel === 'HIGH').length,
        mediumRiskCount: atRiskStudents.filter((s) => s.riskLevel === 'MEDIUM').length,
        noTopicCount: atRiskStudents.filter((s) => s.riskCodes.includes('NO_TOPIC')).length,
        bm01RiskCount: atRiskStudents.filter((s) => s.riskCodes.includes('BM01_RISK')).length,
        bm03RiskCount: atRiskStudents.filter((s) => s.riskCodes.includes('BM03_STOP_OR_WARNING')).length,
        bm04NotRecommendedCount: atRiskStudents.filter((s) => s.riskCodes.includes('BM04_NOT_RECOMMENDED')).length,
        bm04PendingCount: atRiskStudents.filter((s) => s.riskCodes.includes('BM04_PENDING')).length,
    };

    return {
        semester: {
            id: semester.id,
            code: semester.code,
            name: semester.name,
            status: semester.status,
        },
        effectiveScope: scopeInfo.effectiveScope,
        userDepartment: scopeInfo.userDepartment,
        isReadOnlyScope: scopeInfo.isReadOnlyScope,
        summary,
        mentorWorkload,
        atRiskStudents,
    };
};

module.exports = {
    normalizeDepartmentKey,
    resolveRadarScope,
    resolveRadarSemester,
    getProgramDirectorRadar,
};

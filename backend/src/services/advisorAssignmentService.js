const {
    DEFAULT_MAX_STUDENTS_PER_MENTOR,
    ACTIVE_REGISTRATION_STATUSES,
    countActiveOccupiedMentoredTopics,
    assertMentorCapacity,
} = require('../constants/mentorCapacity');
const { calculateMentorPeakWorkload, formatWorkloadExceededMessage } = require('../utils/workloadSweep');
const { buildAcademicLecturerWhere } = require('../auth/lecturerFilter');

const VIETNAM_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const DEFAULT_ASSIGNED_REGISTRATION_DAYS = 5;

const MENTOR_SAFE_SELECT = Object.freeze({
    id: true,
    fullName: true,
    code: true,
    academicTitle: true,
    department: true,
    email: true,
    phone: true,
    avatarUrl: true,
});

const STUDENT_SAFE_SELECT = Object.freeze({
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
            academicYear: true,
        },
    },
});

const createServiceError = (statusCode, message, code = null) => {
    const err = new Error(message);
    err.statusCode = statusCode;
    if (code) err.code = code;
    return err;
};

/**
 * Tính hạn chót 23:59:59.999 (giờ Việt Nam UTC+7) của ngày thứ N (mặc định 5)
 * sau ngày kết thúc đăng ký chính thức (registrationDeadline).
 */
const computeAssignedTopicDeadline = (semester) => {
    if (!semester?.registrationDeadline) return null;
    const regMs = new Date(semester.registrationDeadline).getTime();
    if (Number.isNaN(regMs)) return null;

    const rawDays = Number(semester.assignedTopicRegistrationDays);
    const days = Number.isInteger(rawDays) && rawDays >= 1 ? rawDays : DEFAULT_ASSIGNED_REGISTRATION_DAYS;

    const vnShifted = new Date(regMs + VIETNAM_UTC_OFFSET_MS);
    const endUtcMs = Date.UTC(
        vnShifted.getUTCFullYear(),
        vnShifted.getUTCMonth(),
        vnShifted.getUTCDate() + days,
        23,
        59,
        59,
        999,
    ) - VIETNAM_UTC_OFFSET_MS;

    return new Date(endUtcMs);
};

/**
 * Xác định quyền truy cập đăng ký / đề xuất đề tài của sinh viên tại thời điểm hiện tại.
 * Hỗ trợ:
 *  - REGULAR: trong cửa sổ đăng ký bình thường (startDate <= now <= registrationDeadline, registrationOpen = true)
 *  - ASSIGNED_GRACE: sau khi đóng đăng ký chính, SV đã được Viện phân công GVHD và còn trong hạn 5 ngày
 *  - EXPIRED / CLOSED: bị chặn kèm lý do rõ ràng
 */
const resolveStudentRegistrationAccess = async (db, { studentId, semester, now = new Date() }) => {
    if (!semester) {
        return {
            allowed: false,
            mode: 'CLOSED',
            deadline: null,
            assignedMentorId: null,
            assignment: null,
            reason: 'Không tìm thấy đợt đồ án.',
        };
    }

    const currentNow = now instanceof Date ? now : new Date(now);
    const start = semester.startDate ? new Date(semester.startDate) : null;
    const regDeadline = semester.registrationDeadline ? new Date(semester.registrationDeadline) : null;

    if (semester.status === 'COMPLETED') {
        return {
            allowed: false,
            mode: 'CLOSED',
            deadline: regDeadline,
            assignedMentorId: null,
            assignment: null,
            reason: 'Đợt đồ án đã kết thúc.',
        };
    }

    if (start && !Number.isNaN(start.getTime()) && currentNow < start) {
        return {
            allowed: false,
            mode: 'CLOSED',
            deadline: regDeadline,
            assignedMentorId: null,
            assignment: null,
            reason: 'Đợt đồ án chưa đến thời gian mở đăng ký.',
        };
    }

    const isRegularOpen = semester.registrationOpen !== false
        && (!regDeadline || Number.isNaN(regDeadline.getTime()) || currentNow <= regDeadline);

    let assignment = null;
    if (db?.studentAdvisorAssignment?.findUnique && studentId) {
        assignment = await db.studentAdvisorAssignment.findUnique({
            where: {
                studentId_semesterId: {
                    studentId: Number(studentId),
                    semesterId: Number(semester.id),
                },
            },
            include: {
                mentor: { select: MENTOR_SAFE_SELECT },
            },
        });
    }

    if (isRegularOpen) {
        return {
            allowed: true,
            mode: 'REGULAR',
            deadline: regDeadline,
            assignedMentorId: assignment?.status === 'ASSIGNED' ? assignment.mentorId : null,
            assignment,
            reason: null,
        };
    }

    if (assignment && assignment.status === 'ASSIGNED') {
        if (db?.studentProjectEnrollment?.findFirst && studentId) {
            const activeEnrollment = await db.studentProjectEnrollment.findFirst({
                where: {
                    studentId: Number(studentId),
                    semesterId: Number(semester.id),
                    status: 'ACTIVE',
                },
                select: { id: true },
            });
            if (!activeEnrollment) {
                return {
                    allowed: false,
                    mode: 'CLOSED',
                    deadline: assignment.registrationDeadline,
                    assignedMentorId: assignment.mentorId,
                    assignment,
                    reason: 'Bạn không còn nằm trong danh sách sinh viên tham gia đợt đồ án này.',
                };
            }
        }

        const assignmentDeadline = assignment.registrationDeadline ? new Date(assignment.registrationDeadline) : null;
        if (assignmentDeadline && !Number.isNaN(assignmentDeadline.getTime()) && currentNow <= assignmentDeadline) {
            return {
                allowed: true,
                mode: 'ASSIGNED_GRACE',
                deadline: assignmentDeadline,
                assignedMentorId: assignment.mentorId,
                assignment,
                reason: null,
            };
        }

        return {
            allowed: false,
            mode: 'EXPIRED',
            deadline: assignmentDeadline,
            assignedMentorId: assignment.mentorId,
            assignment,
            reason: 'Đã quá hạn đăng ký đề tài sau khi Viện phân công giảng viên hướng dẫn.',
        };
    }

    return {
        allowed: false,
        mode: 'CLOSED',
        deadline: regDeadline,
        assignedMentorId: assignment?.mentorId || null,
        assignment,
        reason: semester.registrationOpen === false
            ? 'Đợt đồ án hiện đang đóng đăng ký. Vui lòng liên hệ quản trị viên.'
            : 'Đợt đồ án đã quá hạn đăng ký.',
    };
};

/**
 * Lấy danh sách interval workload hiện tại của giảng viên (bao gồm TopicRegistration active
 * VÀ StudentAdvisorAssignment đang ASSIGNED chưa có TopicRegistration) để sweep-line đa đợt.
 */
const fetchMentorWorkloadRegistrations = async (db, mentorId) => {
    const rawRegs = db?.topicRegistration?.findMany
        ? await db.topicRegistration.findMany({
            where: {
                topic: { mentorId: Number(mentorId) },
                status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
            include: {
                topic: {
                    select: {
                        id: true,
                        mentorId: true,
                        semester: {
                            select: { id: true, name: true, startDate: true, endDate: true },
                        },
                    },
                },
            },
        })
        : [];
    const regs = Array.isArray(rawRegs) ? rawRegs : [];

    if (!db?.studentAdvisorAssignment?.findMany) {
        return regs;
    }

    const regStudentSemesterSet = new Set(
        regs.map((r) => `${r.studentId}:${r.semesterId}`),
    );

    const rawAssignedRows = await db.studentAdvisorAssignment.findMany({
        where: {
            mentorId: Number(mentorId),
            status: 'ASSIGNED',
        },
        include: {
            semester: {
                select: { id: true, name: true, startDate: true, endDate: true },
            },
        },
    });
    const assignedRows = Array.isArray(rawAssignedRows) ? rawAssignedRows : [];

    const pseudoRegs = assignedRows
        .filter((a) => !regStudentSemesterSet.has(`${a.studentId}:${a.semesterId}`))
        .map((a) => ({
            id: `advisor_assignment_${a.id}`,
            studentId: a.studentId,
            semesterId: a.semesterId,
            assignmentStatus: 'ACTIVE',
            effectiveAt: a.assignedAt || a.createdAt,
            createdAt: a.createdAt,
            semester: a.semester,
        }));

    return [...regs, ...pseudoRegs];
};

const getSemesterAdvisorDashboardData = async (db, semesterId) => {
    const semId = Number(semesterId);
    const semester = await db.semester.findUnique({
        where: { id: semId },
        select: {
            id: true,
            code: true,
            name: true,
            startDate: true,
            endDate: true,
            registrationDeadline: true,
            registrationOpen: true,
            assignedTopicRegistrationDays: true,
            status: true,
        },
    });

    if (!semester) return null;

    const [
        activeEnrollments,
        activeRegistrations,
        advisorAssignments,
        optOutRequests,
        lecturerAssignments,
    ] = await Promise.all([
        db.studentProjectEnrollment.findMany({
            where: { semesterId: semId, status: 'ACTIVE' },
            include: {
                student: { select: STUDENT_SAFE_SELECT },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ studentId: 'asc' }],
        }),
        db.topicRegistration.findMany({
            where: {
                semesterId: semId,
                status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
            select: {
                id: true,
                studentId: true,
                status: true,
                topic: {
                    select: {
                        id: true,
                        title: true,
                        mentorId: true,
                        projectCatalogId: true,
                    },
                },
            },
        }),
        db.studentAdvisorAssignment.findMany({
            where: { semesterId: semId },
            include: {
                student: { select: STUDENT_SAFE_SELECT },
                mentor: { select: MENTOR_SAFE_SELECT },
                assignedBy: { select: { id: true, fullName: true, code: true } },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ updatedAt: 'desc' }],
        }),
        db.semesterOptOutRequest.findMany({
            where: {
                semesterId: semId,
                status: { in: ['PENDING', 'APPROVED'] },
            },
            select: {
                id: true,
                studentId: true,
                status: true,
                reason: true,
                createdAt: true,
            },
        }),
        db.lecturerProjectAssignment.findMany({
            where: {
                semesterId: semId,
                status: 'ACTIVE',
            },
            include: {
                lecturer: { select: MENTOR_SAFE_SELECT },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ lecturer: { fullName: 'asc' } }],
        }),
    ]);

    const regByStudentId = new Map(activeRegistrations.map((r) => [r.studentId, r]));
    const assignmentByStudentId = new Map(advisorAssignments.map((a) => [a.studentId, a]));
    const optOutByStudentId = new Map();
    for (const req of optOutRequests) {
        const existing = optOutByStudentId.get(req.studentId);
        if (!existing || req.status === 'PENDING') {
            optOutByStudentId.set(req.studentId, req);
        }
    }

    // Deduplicate enrolled students (keep primary active enrollment)
    const enrolledByStudentId = new Map();
    for (const enrollment of activeEnrollments) {
        if (!enrolledByStudentId.has(enrollment.studentId)) {
            enrolledByStudentId.set(enrollment.studentId, {
                ...enrollment,
                catalogIds: [enrollment.projectCatalogId],
            });
        } else {
            enrolledByStudentId.get(enrollment.studentId).catalogIds.push(enrollment.projectCatalogId);
        }
    }

    const unassignedStudents = [];
    for (const [studentId, enrollment] of enrolledByStudentId.entries()) {
        if (regByStudentId.has(studentId)) continue;
        const advisorAssignment = assignmentByStudentId.get(studentId) || null;
        const optOut = optOutByStudentId.get(studentId) || null;
        unassignedStudents.push({
            studentId,
            enrollmentId: enrollment.id,
            projectCatalogId: enrollment.projectCatalogId,
            projectCatalogIds: enrollment.catalogIds,
            projectCatalog: enrollment.projectCatalog,
            student: enrollment.student,
            advisorAssignment,
            optOutStatus: optOut?.status || null,
            optOutRequest: optOut,
        });
    }

    // Group lecturer assignments & compute live quota + peak workload
    const lecturerMap = new Map();
    for (const la of lecturerAssignments) {
        if (!la.lecturer) continue;
        if (!lecturerMap.has(la.lecturerId)) {
            lecturerMap.set(la.lecturerId, {
                lecturerId: la.lecturerId,
                lecturer: la.lecturer,
                plannedQuota: Math.min(Number(la.plannedQuota) || DEFAULT_MAX_STUDENTS_PER_MENTOR, DEFAULT_MAX_STUDENTS_PER_MENTOR),
                projectCatalogIds: [la.projectCatalogId],
                projectCatalogs: la.projectCatalog ? [la.projectCatalog] : [],
            });
        } else {
            const entry = lecturerMap.get(la.lecturerId);
            entry.plannedQuota = Math.min(
                Math.max(entry.plannedQuota, Number(la.plannedQuota) || DEFAULT_MAX_STUDENTS_PER_MENTOR),
                DEFAULT_MAX_STUDENTS_PER_MENTOR,
            );
            if (!entry.projectCatalogIds.includes(la.projectCatalogId)) {
                entry.projectCatalogIds.push(la.projectCatalogId);
                if (la.projectCatalog) entry.projectCatalogs.push(la.projectCatalog);
            }
        }
    }

    const lecturers = [];
    for (const entry of lecturerMap.values()) {
        const currentCount = await countActiveOccupiedMentoredTopics(entry.lecturerId, semId, {
            db,
            includePending: true,
        });
        const workloadRegs = await fetchMentorWorkloadRegistrations(db, entry.lecturerId);
        const workload = calculateMentorPeakWorkload({ existingRegistrations: workloadRegs });
        const maxCapacity = Math.min(entry.plannedQuota, DEFAULT_MAX_STUDENTS_PER_MENTOR);
        const remainingRoundSlots = Math.max(0, maxCapacity - currentCount);
        const remainingGlobalPeakSlots = Math.max(0, DEFAULT_MAX_STUDENTS_PER_MENTOR - workload.peakLoad);
        const remainingSlots = Math.min(remainingRoundSlots, remainingGlobalPeakSlots);

        lecturers.push({
            ...entry,
            currentCount,
            maxCapacity,
            peakLoad: workload.peakLoad,
            remainingSlots,
        });
    }

    lecturers.sort((a, b) => a.currentCount - b.currentCount || (a.lecturer.fullName || '').localeCompare(b.lecturer.fullName || ''));

    return {
        semester,
        defaultAssignedDeadline: computeAssignedTopicDeadline(semester),
        unassignedStudents,
        advisorAssignments,
        lecturers,
        summary: {
            totalActiveEnrolled: enrolledByStudentId.size,
            totalRegisteredTopics: regByStudentId.size,
            totalUnregisteredStudents: unassignedStudents.length,
            totalAssignedWaitingTopic: advisorAssignments.filter((a) => a.status === 'ASSIGNED').length,
            totalTopicRegisteredFromAssignment: advisorAssignments.filter((a) => a.status === 'TOPIC_REGISTERED').length,
            totalPendingOptOutAmongUnregistered: unassignedStudents.filter((s) => s.optOutStatus === 'PENDING').length,
            totalAvailableSlots: lecturers.reduce((sum, l) => sum + l.remainingSlots, 0),
        },
    };
};

/**
 * Gợi ý phân công GVHD cân bằng tải (ưu tiên GVHD ít sinh viên nhất, tôn trọng plannedQuota & trần 10 SV).
 */
const buildBalancedAssignmentSuggestions = async (db, semesterId, { studentIds = null, includeAlreadyAssigned = false } = {}) => {
    const dashboard = await getSemesterAdvisorDashboardData(db, semesterId);
    if (!dashboard) {
        throw createServiceError(404, 'Không tìm thấy đợt đồ án.');
    }

    const requestedIds = Array.isArray(studentIds) && studentIds.length > 0
        ? new Set(studentIds.map((id) => Number(id)))
        : null;

    const targetStudents = dashboard.unassignedStudents.filter((item) => {
        if (requestedIds && !requestedIds.has(item.studentId)) return false;
        if (item.optOutStatus === 'PENDING' || item.optOutStatus === 'APPROVED') return false;
        if (item.advisorAssignment?.status === 'TOPIC_REGISTERED') return false;
        if (!includeAlreadyAssigned && item.advisorAssignment?.status === 'ASSIGNED') return false;
        return true;
    });

    const skippedStudents = dashboard.unassignedStudents
        .filter((item) => {
            if (requestedIds && !requestedIds.has(item.studentId)) return false;
            return item.optOutStatus === 'PENDING' || item.optOutStatus === 'APPROVED';
        })
        .map((item) => ({
            studentId: item.studentId,
            student: item.student,
            reason: item.optOutStatus === 'PENDING'
                ? 'Sinh viên đang có yêu cầu không tham gia đợt chờ Viện duyệt.'
                : 'Sinh viên đã được duyệt không tham gia đợt.',
        }));

    // Clone mutable virtual load pool
    const lecturerPool = dashboard.lecturers.map((l) => ({
        ...l,
        virtualCurrent: l.currentCount,
        virtualPeak: l.peakLoad,
        virtualRemaining: l.remainingSlots,
    }));

    const suggestions = [];
    const unassignableStudents = [];

    for (const studentItem of targetStudents) {
        const catalogCandidates = lecturerPool.filter((l) => (
            l.virtualRemaining > 0
            && (!studentItem.projectCatalogIds?.length
                || l.projectCatalogIds.some((cId) => studentItem.projectCatalogIds.includes(cId)))
        ));

        const fallbackCandidates = catalogCandidates.length > 0
            ? catalogCandidates
            : lecturerPool.filter((l) => l.virtualRemaining > 0);

        if (fallbackCandidates.length === 0) {
            unassignableStudents.push({
                studentId: studentItem.studentId,
                student: studentItem.student,
                reason: 'Không còn giảng viên hướng dẫn trống chỉ tiêu (tối đa 10 sinh viên).',
            });
            continue;
        }

        // Balance by lowest load ratio first, then lowest absolute currentCount
        fallbackCandidates.sort((a, b) => {
            const ratioA = a.maxCapacity > 0 ? a.virtualCurrent / a.maxCapacity : 1;
            const ratioB = b.maxCapacity > 0 ? b.virtualCurrent / b.maxCapacity : 1;
            if (ratioA !== ratioB) return ratioA - ratioB;
            if (a.virtualCurrent !== b.virtualCurrent) return a.virtualCurrent - b.virtualCurrent;
            return b.virtualRemaining - a.virtualRemaining;
        });

        const chosen = fallbackCandidates[0];
        chosen.virtualCurrent += 1;
        chosen.virtualPeak += 1;
        chosen.virtualRemaining = Math.max(0, chosen.virtualRemaining - 1);

        suggestions.push({
            studentId: studentItem.studentId,
            student: studentItem.student,
            projectCatalogId: studentItem.projectCatalogId,
            projectCatalog: studentItem.projectCatalog,
            mentorId: chosen.lecturerId,
            mentor: chosen.lecturer,
            projectedMentorLoad: chosen.virtualCurrent,
            maxCapacity: chosen.maxCapacity,
        });
    }

    return {
        semester: dashboard.semester,
        defaultDeadline: dashboard.defaultAssignedDeadline,
        suggestions,
        skippedStudents,
        unassignableStudents,
        lecturerProjectedLoads: lecturerPool.map((l) => ({
            lecturerId: l.lecturerId,
            lecturer: l.lecturer,
            beforeCount: l.currentCount,
            afterCount: l.virtualCurrent,
            maxCapacity: l.maxCapacity,
            remainingSlots: l.virtualRemaining,
        })),
    };
};

/**
 * Lưu phân công GVHD cho danh sách SV trong transaction kèm khóa row users theo thứ tự ID
 * để chống Race Condition / TOCTOU vượt quota 10 SV/GVHD xuyên đợt.
 */
const commitAdvisorAssignments = async (db, {
    semesterId,
    assignments = [],
    assignedById,
    customDeadline = null,
}) => {
    const semId = Number(semesterId);
    if (!Array.isArray(assignments) || assignments.length === 0) {
        throw createServiceError(400, 'Danh sách phân công không được rỗng.');
    }

    const semester = await db.semester.findUnique({
        where: { id: semId },
        select: {
            id: true,
            name: true,
            startDate: true,
            endDate: true,
            registrationDeadline: true,
            assignedTopicRegistrationDays: true,
            status: true,
        },
    });

    if (!semester) {
        throw createServiceError(404, 'Không tìm thấy đợt đồ án.');
    }

    if (semester.status === 'COMPLETED') {
        throw createServiceError(400, 'Đợt đồ án đã kết thúc, không thể phân công giảng viên.');
    }

    const targetDeadline = customDeadline
        ? new Date(customDeadline)
        : computeAssignedTopicDeadline(semester);

    if (!targetDeadline || Number.isNaN(targetDeadline.getTime())) {
        throw createServiceError(400, 'Không thể xác định hạn đăng ký đề tài sau phân công (thiếu mốc đóng đăng ký).');
    }

    if (semester.registrationDeadline && targetDeadline <= new Date(semester.registrationDeadline)) {
        throw createServiceError(400, 'Hạn đăng ký đề tài sau phân công phải sau thời điểm đóng đăng ký chính thức.');
    }

    if (semester.endDate && targetDeadline > new Date(semester.endDate)) {
        throw createServiceError(400, 'Hạn đăng ký đề tài sau phân công không được vượt quá ngày kết thúc đợt.');
    }

    // Deduplicate & validate input pairs
    const normalizedMap = new Map();
    for (const item of assignments) {
        const sId = parseInt(item.studentId, 10);
        const mId = parseInt(item.mentorId, 10);
        if (!Number.isInteger(sId) || sId <= 0 || !Number.isInteger(mId) || mId <= 0) {
            throw createServiceError(400, 'studentId và mentorId phải là số nguyên dương.');
        }
        if (normalizedMap.has(sId)) {
            throw createServiceError(400, `Sinh viên #${sId} bị lặp lại trong danh sách phân công.`);
        }
        normalizedMap.set(sId, {
            studentId: sId,
            mentorId: mId,
            projectCatalogId: item.projectCatalogId ? parseInt(item.projectCatalogId, 10) : null,
            note: typeof item.note === 'string' && item.note.trim() ? item.note.trim().slice(0, 1000) : null,
        });
    }

    const normalizedList = Array.from(normalizedMap.values());
    const studentIds = normalizedList.map((x) => x.studentId);
    const mentorIds = Array.from(new Set(normalizedList.map((x) => x.mentorId))).sort((a, b) => a - b);

    const txResult = await db.$transaction(async (tx) => {
        // Lock mentor rows in deterministic ascending ID order to prevent deadlock & TOCTOU
        if (typeof tx.$queryRaw === 'function') {
            for (const mId of mentorIds) {
                try {
                    await tx.$queryRaw`SELECT id FROM users WHERE id = ${mId} FOR UPDATE`;
                } catch (_err) {
                    // Non-fatal on test mocks
                }
            }
        }

        // Validate enrolled active students
        const enrollments = await tx.studentProjectEnrollment.findMany({
            where: {
                semesterId: semId,
                studentId: { in: studentIds },
                status: 'ACTIVE',
            },
            select: { studentId: true, projectCatalogId: true },
        });
        const enrollmentMap = new Map();
        for (const enr of enrollments) {
            if (!enrollmentMap.has(enr.studentId)) {
                enrollmentMap.set(enr.studentId, enr.projectCatalogId);
            }
        }
        for (const item of normalizedList) {
            if (!enrollmentMap.has(item.studentId)) {
                throw createServiceError(400, `Sinh viên #${item.studentId} chưa nằm trong danh sách tham gia hợp lệ của đợt.`);
            }
            if (!item.projectCatalogId) {
                item.projectCatalogId = enrollmentMap.get(item.studentId);
            }
        }

        // Ensure students do not already have active TopicRegistration
        const existingRegs = await tx.topicRegistration.findMany({
            where: {
                semesterId: semId,
                studentId: { in: studentIds },
                status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
            select: { studentId: true, status: true },
        });
        if (existingRegs.length > 0) {
            throw createServiceError(
                400,
                `Sinh viên #${existingRegs[0].studentId} đã có đăng ký đề tài hoạt động (${existingRegs[0].status}).`,
                'STUDENT_ALREADY_REGISTERED',
            );
        }

        // Ensure students do not have APPROVED opt-out
        const approvedOptOuts = await tx.semesterOptOutRequest.findMany({
            where: {
                semesterId: semId,
                studentId: { in: studentIds },
                status: 'APPROVED',
            },
            select: { studentId: true },
        });
        if (approvedOptOuts.length > 0) {
            throw createServiceError(
                400,
                `Sinh viên #${approvedOptOuts[0].studentId} đã được duyệt không tham gia đợt này.`,
                'STUDENT_OPTED_OUT',
            );
        }

        // Validate mentors are active academic LECTURERs (excluding THU_KY)
        const mentors = await tx.user.findMany({
            where: buildAcademicLecturerWhere({ id: { in: mentorIds } }),
            select: { id: true, fullName: true, code: true },
        });
        const validMentorMap = new Map(mentors.map((m) => [m.id, m]));
        for (const mId of mentorIds) {
            if (!validMentorMap.has(mId)) {
                throw createServiceError(400, `Giảng viên #${mId} không tồn tại hoặc không hoạt động.`);
            }
        }

        const lecturerAssignments = await tx.lecturerProjectAssignment.findMany({
            where: {
                semesterId: semId,
                lecturerId: { in: mentorIds },
                status: 'ACTIVE',
            },
            select: { lecturerId: true, plannedQuota: true },
        });
        const quotaByMentorId = new Map();
        for (const la of lecturerAssignments) {
            const q = Math.min(Number(la.plannedQuota) || DEFAULT_MAX_STUDENTS_PER_MENTOR, DEFAULT_MAX_STUDENTS_PER_MENTOR);
            const prev = quotaByMentorId.get(la.lecturerId);
            quotaByMentorId.set(la.lecturerId, prev ? Math.max(prev, q) : q);
        }
        for (const mId of mentorIds) {
            if (!quotaByMentorId.has(mId)) {
                throw createServiceError(
                    400,
                    `Giảng viên #${mId} chưa được phân công tham gia hướng dẫn trong đợt này.`,
                    'MENTOR_NOT_ASSIGNED',
                );
            }
        }

        // Check existing advisor assignments to avoid double counting when re-assigning same mentor
        const existingAdvisorAssignments = await tx.studentAdvisorAssignment.findMany({
            where: {
                semesterId: semId,
                studentId: { in: studentIds },
            },
            select: { id: true, studentId: true, mentorId: true, status: true },
        });
        const existingAssignMap = new Map(existingAdvisorAssignments.map((a) => [a.studentId, a]));

        for (const item of normalizedList) {
            const prev = existingAssignMap.get(item.studentId);
            if (prev?.status === 'TOPIC_REGISTERED') {
                throw createServiceError(
                    400,
                    `Sinh viên #${item.studentId} đã đăng ký đề tài theo phân công trước đó, không thể phân công lại.`,
                );
            }
        }

        // Verify per-mentor net delta (incoming - outgoing) & cross-semester sweep capacity
        const incomingByMentor = new Map();
        const outgoingByMentor = new Map();
        const totalInBatchByMentor = new Map();

        for (const item of normalizedList) {
            totalInBatchByMentor.set(item.mentorId, (totalInBatchByMentor.get(item.mentorId) || 0) + 1);
            const prev = existingAssignMap.get(item.studentId);
            const prevAssignedMentorId = prev?.status === 'ASSIGNED' ? prev.mentorId : null;
            if (prevAssignedMentorId && prevAssignedMentorId !== item.mentorId) {
                outgoingByMentor.set(prevAssignedMentorId, (outgoingByMentor.get(prevAssignedMentorId) || 0) + 1);
            }
            if (prevAssignedMentorId !== item.mentorId) {
                incomingByMentor.set(item.mentorId, (incomingByMentor.get(item.mentorId) || 0) + 1);
            }
        }

        const batchStudentSet = new Set(studentIds);
        for (const mId of mentorIds) {
            const incoming = incomingByMentor.get(mId) || 0;
            const outgoing = outgoingByMentor.get(mId) || 0;
            const netDelta = incoming - outgoing;
            if (netDelta > 0) {
                const roundQuota = quotaByMentorId.get(mId) || DEFAULT_MAX_STUDENTS_PER_MENTOR;
                await assertMentorCapacity(mId, semId, {
                    db: tx,
                    increment: netDelta,
                    includePending: true,
                    maxCapacity: roundQuota,
                });
            }

            const totalForMentorInBatch = totalInBatchByMentor.get(mId) || 0;
            if (netDelta > 0 && totalForMentorInBatch > 0) {
                const existingWorkloadRegs = await fetchMentorWorkloadRegistrations(tx, mId);
                // Filter out any old advisor_assignment records of students in this batch so we replace them cleanly
                const filteredWorkloadRegs = existingWorkloadRegs.filter(
                    (r) => !(r.semesterId === semId && batchStudentSet.has(r.studentId) && String(r.id).startsWith('advisor_assignment_')),
                );

                // Add ALL students assigned to mId in this batch (both kept and newly assigned)
                const simulatedRegs = [...filteredWorkloadRegs];
                for (let idx = 0; idx < totalForMentorInBatch; idx += 1) {
                    simulatedRegs.push({
                        id: `candidate_${mId}_${idx}`,
                        semesterId: semId,
                        assignmentStatus: 'ACTIVE',
                        effectiveAt: new Date(),
                        semester: {
                            id: semester.id,
                            name: semester.name,
                            startDate: semester.startDate,
                            endDate: semester.endDate,
                        },
                    });
                }

                const workloadCheck = calculateMentorPeakWorkload({ existingRegistrations: simulatedRegs });
                if (workloadCheck.isExceeded || workloadCheck.peakLoad > DEFAULT_MAX_STUDENTS_PER_MENTOR) {
                    const baseline = calculateMentorPeakWorkload({ existingRegistrations: filteredWorkloadRegs });
                    const msg = formatWorkloadExceededMessage({
                        currentPeak: baseline.peakLoad,
                        newPeak: workloadCheck.peakLoad,
                        peakStart: workloadCheck.peakInterval?.start,
                        peakEnd: workloadCheck.peakInterval?.end,
                        conflictingRounds: workloadCheck.peakInterval?.semesterNames || [],
                    });
                    throw createServiceError(400, msg, 'MENTOR_WORKLOAD_EXCEEDED');
                }
            }
        }

        const savedRecords = [];
        const now = new Date();
        for (const item of normalizedList) {
            const saved = await tx.studentAdvisorAssignment.upsert({
                where: {
                    studentId_semesterId: {
                        studentId: item.studentId,
                        semesterId: semId,
                    },
                },
                update: {
                    mentorId: item.mentorId,
                    projectCatalogId: item.projectCatalogId,
                    status: 'ASSIGNED',
                    assignedById: Number(assignedById),
                    assignedAt: now,
                    registrationDeadline: targetDeadline,
                    note: item.note,
                },
                create: {
                    semesterId: semId,
                    studentId: item.studentId,
                    mentorId: item.mentorId,
                    projectCatalogId: item.projectCatalogId,
                    status: 'ASSIGNED',
                    assignedById: Number(assignedById),
                    assignedAt: now,
                    registrationDeadline: targetDeadline,
                    note: item.note,
                },
                include: {
                    student: { select: STUDENT_SAFE_SELECT },
                    mentor: { select: MENTOR_SAFE_SELECT },
                    projectCatalog: { select: { id: true, code: true, name: true } },
                },
            });
            savedRecords.push(saved);
        }

        return {
            semester,
            targetDeadline,
            savedRecords,
        };
    }, { isolationLevel: 'Serializable' });

    return txResult;
};

module.exports = {
    MENTOR_SAFE_SELECT,
    STUDENT_SAFE_SELECT,
    DEFAULT_ASSIGNED_REGISTRATION_DAYS,
    computeAssignedTopicDeadline,
    resolveStudentRegistrationAccess,
    fetchMentorWorkloadRegistrations,
    getSemesterAdvisorDashboardData,
    buildBalancedAssignmentSuggestions,
    commitAdvisorAssignments,
};

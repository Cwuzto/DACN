const prisma = require('../config/database');
const { auditLog } = require('../services/auditLogService');
const { safeNotifyMany } = require('../services/notificationService');
const { getDefaultSemester } = require('../utils/semesterResolver');
const { ACTIVE_REGISTRATION_STATUSES } = require('../constants/mentorCapacity');
const {
    MENTOR_SAFE_SELECT,
    computeAssignedTopicDeadline,
    resolveStudentRegistrationAccess,
    getSemesterAdvisorDashboardData,
    buildBalancedAssignmentSuggestions,
    commitAdvisorAssignments,
} = require('../services/advisorAssignmentService');

const getRequestIp = (req) => req.ip || req.headers['x-forwarded-for'] || null;

const formatViDateTime = (date) => {
    if (!date) return '';
    try {
        return new Intl.DateTimeFormat('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(new Date(date));
    } catch (_err) {
        return new Date(date).toISOString();
    }
};

/**
 * GET /api/advisor-assignments/me
 * Sinh viên xem thông tin GVHD được Viện phân công & quyền đăng ký trong cửa sổ gia hạn.
 */
const getMyAdvisorAssignment = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        let semesterId = req.query.semesterId ? parseInt(req.query.semesterId, 10) : null;

        if (!semesterId) {
            const latestAssignment = await prisma.studentAdvisorAssignment.findFirst({
                where: { studentId, status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] } },
                orderBy: { assignedAt: 'desc' },
                select: { semesterId: true },
            });
            if (latestAssignment?.semesterId) {
                semesterId = latestAssignment.semesterId;
            } else {
                const defaultSem = await getDefaultSemester({ id: true });
                semesterId = defaultSem?.id || null;
            }
        }

        if (!semesterId) {
            return res.json({
                success: true,
                data: { assignment: null, access: null, semester: null },
            });
        }

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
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

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        const assignment = await prisma.studentAdvisorAssignment.findUnique({
            where: { studentId_semesterId: { studentId, semesterId } },
            include: {
                mentor: { select: MENTOR_SAFE_SELECT },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
        });

        const access = await resolveStudentRegistrationAccess(prisma, {
            studentId,
            semester,
            now: new Date(),
        });

        return res.json({
            success: true,
            data: {
                semester,
                assignment,
                access,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/advisor-assignments/semester/:semesterId
 * Viện / Admin xem danh sách SV chưa đăng ký, danh sách đã phân công và tải từng GVHD.
 */
const getSemesterAdvisorDashboard = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.semesterId, 10);
        const data = await getSemesterAdvisorDashboardData(prisma, semesterId);
        if (!data) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }
        return res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/advisor-assignments/semester/:semesterId/suggest
 * Sinh gợi ý phân công GVHD cân bằng tải cho các SV chưa đăng ký (xem trước, chưa ghi DB).
 */
const suggestBalancedAssignments = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.semesterId, 10);
        const { studentIds, includeAlreadyAssigned } = req.body || {};
        const data = await buildBalancedAssignmentSuggestions(prisma, semesterId, {
            studentIds,
            includeAlreadyAssigned: Boolean(includeAlreadyAssigned),
        });
        return res.json({ success: true, data });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                code: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

/**
 * POST /api/advisor-assignments/semester/:semesterId/assign
 * Lưu phân công GVHD thủ công hoặc từ bảng gợi ý đã xác nhận.
 */
const assignAdvisorsToStudents = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.semesterId, 10);
        const { assignments, customDeadline } = req.body;

        const result = await commitAdvisorAssignments(prisma, {
            semesterId,
            assignments,
            assignedById: req.user.id,
            customDeadline,
        });

        const deadlineLabel = formatViDateTime(result.targetDeadline);
        const notifications = [];
        const countByMentor = new Map();

        for (const rec of result.savedRecords) {
            notifications.push({
                userId: rec.studentId,
                title: 'Viện đã phân công giảng viên hướng dẫn',
                content: `Bạn đã được Viện phân công GVHD ${rec.mentor?.fullName || ''} (${rec.mentor?.code || ''}) cho đợt ${result.semester.name}. Vui lòng liên hệ GVHD để thống nhất và đăng ký đề tài trước ${deadlineLabel}.`,
                type: 'REGISTRATION',
                referenceUrl: '/student/topics',
            });
            if (!countByMentor.has(rec.mentorId)) {
                countByMentor.set(rec.mentorId, []);
            }
            countByMentor.get(rec.mentorId).push(rec.student?.fullName || `SV #${rec.studentId}`);
        }

        for (const [mId, studentNames] of countByMentor.entries()) {
            notifications.push({
                userId: mId,
                title: 'Phân công hướng dẫn sinh viên mới',
                content: `Viện đã phân công ${studentNames.length} sinh viên (${studentNames.slice(0, 3).join(', ')}${studentNames.length > 3 ? '...' : ''}) cho bạn trong đợt ${result.semester.name}. Hạn SV đăng ký đề tài: ${deadlineLabel}.`,
                type: 'REGISTRATION',
                referenceUrl: '/lecturer/topic-approvals',
            });
        }

        await safeNotifyMany(notifications, 'assignAdvisorsToStudents');

        await auditLog(
            req.user.id,
            'ASSIGN_ADVISORS_BATCH',
            'StudentAdvisorAssignment',
            String(semesterId),
            {
                semesterId,
                count: result.savedRecords.length,
                deadline: result.targetDeadline.toISOString(),
                items: result.savedRecords.map((r) => ({
                    assignmentId: r.id,
                    studentId: r.studentId,
                    mentorId: r.mentorId,
                })),
            },
            getRequestIp(req),
        );

        return res.status(200).json({
            success: true,
            message: `Đã phân công GVHD cho ${result.savedRecords.length} sinh viên (hạn đăng ký đề tài: ${deadlineLabel}).`,
            data: {
                deadline: result.targetDeadline,
                defaultDeadline: computeAssignedTopicDeadline(result.semester),
                records: result.savedRecords,
            },
        });
    } catch (error) {
        if (error?.code === 'P2034') {
            return res.status(409).json({
                success: false,
                message: 'Xung đột thao tác đồng thời khi phân công GVHD. Vui lòng thử lại.',
            });
        }
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                code: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

/**
 * DELETE /api/advisor-assignments/:id
 * Hủy phân công GVHD khi sinh viên chưa đăng ký đề tài.
 */
const cancelAdvisorAssignment = async (req, res, next) => {
    try {
        const assignmentId = parseInt(req.params.id, 10);
        const existing = await prisma.studentAdvisorAssignment.findUnique({
            where: { id: assignmentId },
            include: {
                student: { select: { id: true, fullName: true, code: true } },
                mentor: { select: { id: true, fullName: true } },
            },
        });

        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy bản ghi phân công GVHD.' });
        }

        if (existing.status !== 'ASSIGNED') {
            return res.status(400).json({
                success: false,
                message: `Chỉ có thể hủy phân công ở trạng thái ASSIGNED (hiện tại: ${existing.status}).`,
            });
        }

        const activeReg = await prisma.topicRegistration.findFirst({
            where: {
                semesterId: existing.semesterId,
                studentId: existing.studentId,
                status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
            select: { id: true, status: true },
        });

        if (activeReg) {
            return res.status(400).json({
                success: false,
                message: 'Sinh viên đã có đăng ký đề tài hoạt động, không thể hủy phân công theo cách này.',
            });
        }

        const updated = await prisma.studentAdvisorAssignment.updateMany({
            where: { id: assignmentId, status: 'ASSIGNED' },
            data: { status: 'CANCELLED' },
        });
        if (!updated.count) {
            return res.status(409).json({
                success: false,
                message: 'Phân công GVHD đã thay đổi trạng thái, không thể hủy.',
            });
        }

        await auditLog(
            req.user.id,
            'CANCEL_ADVISOR_ASSIGNMENT',
            'StudentAdvisorAssignment',
            String(assignmentId),
            {
                semesterId: existing.semesterId,
                studentId: existing.studentId,
                mentorId: existing.mentorId,
            },
            getRequestIp(req),
        );

        return res.json({
            success: true,
            message: `Đã hủy phân công GVHD cho sinh viên ${existing.student?.fullName || ''}.`,
            data: updated,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getMyAdvisorAssignment,
    getSemesterAdvisorDashboard,
    suggestBalancedAssignments,
    assignAdvisorsToStudents,
    cancelAdvisorAssignment,
};


const prisma = require('../config/database');
const {
    DEFAULT_MAX_STUDENTS_PER_MENTOR,
    ACTIVE_MENTOR_OCCUPANCY_STATUSES,
    ACTIVE_REGISTRATION_STATUSES,
    getMentorMaxSlots,
    countActiveOccupiedMentoredTopics,
    assertMentorCapacity,
} = require('../constants/mentorCapacity');
const { auditLog } = require('../services/auditLogService');
const { safeNotifyMany } = require('../services/notificationService');
const { hasCompletedGraduationProject, STUDENT_RESTRICTION_MESSAGE } = require('../utils/studentAccountRestriction');
const { getDefaultSemester } = require('../utils/semesterResolver');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const { buildAcademicLecturerWhere } = require('../auth/lecturerFilter');
const { resolveStudentRegistrationAccess } = require('../services/advisorAssignmentService');

const TOPIC_STATUS_VALUES = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
const getRequestIp = (req) => req.ip || req.headers['x-forwarded-for'] || null;
const DEFAULT_PROJECT_CATALOG_CODE = 'DATN';

const resolveProjectCatalogId = async (projectCatalogIdInput) => {
    const parsed = parseInt(projectCatalogIdInput, 10);
    if (Number.isInteger(parsed)) {
        const found = await prisma.projectCatalog.findUnique({
            where: { id: parsed },
            select: { id: true, isActive: true },
        });
        if (!found || !found.isActive) return null;
        return found.id;
    }

    let fallback = await prisma.projectCatalog.findFirst({
        where: { code: DEFAULT_PROJECT_CATALOG_CODE, isActive: true },
        select: { id: true },
    });
    if (!fallback) {
        fallback = await prisma.projectCatalog.upsert({
            where: { code: DEFAULT_PROJECT_CATALOG_CODE },
            update: { name: 'Đồ án tốt nghiệp', isActive: true },
            create: { code: DEFAULT_PROJECT_CATALOG_CODE, name: 'Đồ án tốt nghiệp', isActive: true },
            select: { id: true },
        });
    }
    return fallback?.id || null;
};

const getAllTopics = async (req, res, next) => {
    try {
        const { role, id: userId } = req.user;
        const {
            status, semesterId, mentorId, projectCatalogId, search,
        } = req.query;

        const conditions = [];

        if (role === 'STUDENT') {
            conditions.push({
                OR: [
                    { status: 'APPROVED' },
                    { proposedById: userId },
                ],
            });
        }

        if (role === 'LECTURER') {
            if (status) {
                conditions.push({ status });
                if (status === 'DRAFT') {
                    conditions.push({ proposedById: userId });
                }
            } else {
                conditions.push({
                    OR: [
                        { status: { notIn: ['DRAFT', 'CANCELLED'] } },
                        { status: 'DRAFT', proposedById: userId },
                    ],
                });
            }
        }

        const canOversightTopics = hasAnyCapability(req.user, [
            PERMISSIONS.TOPIC_REVIEW,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        ]);

        if (canOversightTopics && role !== 'LECTURER' && role !== 'STUDENT') {
            if (status) {
                conditions.push({ status });
            }
        }

        if (semesterId) conditions.push({ semesterId: parseInt(semesterId, 10) });
        if (mentorId) conditions.push({ mentorId: parseInt(mentorId, 10) });
        if (projectCatalogId) conditions.push({ projectCatalogId: parseInt(projectCatalogId, 10) });
        if (search) {
            const trimmedSearch = String(search).trim();
            const orConditions = [
                { title: { contains: trimmedSearch, mode: 'insensitive' } },
                {
                    registrations: {
                        some: {
                            student: {
                                fullName: { contains: trimmedSearch, mode: 'insensitive' },
                            },
                        },
                    },
                },
                {
                    registrations: {
                        some: {
                            student: {
                                code: { contains: trimmedSearch, mode: 'insensitive' },
                            },
                        },
                    },
                },
            ];
            const dtMatch = trimmedSearch.match(/^(?:DT-?)?(\d+)$/i);
            if (dtMatch) {
                const parsedId = parseInt(dtMatch[1], 10);
                if (Number.isInteger(parsedId) && parsedId > 0) {
                    orConditions.push({ id: parsedId });
                }
            }
            conditions.push({ OR: orConditions });
        }

        const where = conditions.length > 0 ? { AND: conditions } : {};

        const topics = await prisma.topic.findMany({
            where,
            include: {
                proposedBy: { select: { id: true, fullName: true, code: true, email: true, role: true } },
                mentor: { select: { id: true, fullName: true, code: true, email: true, academicTitle: true } },
                semester: { select: { id: true, name: true } },
                projectCatalog: { select: { id: true, code: true, name: true } },
                _count: {
                    select: {
                        registrations: {
                            where: { status: { notIn: ['REJECTED', 'WITHDRAWN', 'DROPPED'] } },
                        },
                    },
                },
                registrations: {
                    where: {
                        status: { notIn: ['REJECTED', 'WITHDRAWN', 'DROPPED'] },
                    },
                    select: {
                        id: true,
                        status: true,
                        student: { select: { id: true, fullName: true, code: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        let assignedAdvisorKeySet = new Set();
        if (topics.length > 0 && prisma.studentAdvisorAssignment?.findMany) {
            const studentProposalKeys = topics
                .filter((t) => t.proposedBy?.role === 'STUDENT' && t.proposedById && t.semesterId)
                .map((t) => ({ studentId: t.proposedById, semesterId: t.semesterId }));
            if (studentProposalKeys.length > 0) {
                const advisorAssignments = await prisma.studentAdvisorAssignment.findMany({
                    where: {
                        status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] },
                        OR: studentProposalKeys,
                    },
                    select: { studentId: true, semesterId: true, mentorId: true },
                });
                if (Array.isArray(advisorAssignments)) {
                    assignedAdvisorKeySet = new Set(
                        advisorAssignments.map((a) => `${a.studentId}:${a.semesterId}:${a.mentorId}`),
                    );
                }
            }
        }

        const enrichedTopics = topics.map((t) => ({
            ...t,
            isInstituteAssignedAdvisor: assignedAdvisorKeySet.has(`${t.proposedById}:${t.semesterId}:${t.mentorId}`),
        }));

        res.json({ success: true, data: enrichedTopics });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const getTopicById = async (req, res, next) => {
    try {
        const { id } = req.params;

        const topic = await prisma.topic.findUnique({
            where: { id: parseInt(id, 10) },
            include: {
                proposedBy: { select: { id: true, fullName: true, code: true, email: true, role: true } },
                mentor: { select: { id: true, fullName: true, code: true, email: true, academicTitle: true, department: true } },
                semester: { select: { id: true, name: true } },
                registrations: {
                    include: {
                        student: { select: { id: true, fullName: true, code: true, email: true } },
                    },
                },
            },
        });

        if (!topic) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đề tài.' });
        }

        if (req.user.role === 'STUDENT' && topic.status !== 'APPROVED' && topic.proposedById !== req.user.id) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xem đề tài này.' });
        }

        if (req.user.role === 'LECTURER' && topic.status === 'DRAFT' && topic.proposedById !== req.user.id) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xem đề tài nháp của người khác.' });
        }

        res.json({ success: true, data: topic });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const createTopic = async (req, res, next) => {
    try {
        const { title, description, semesterId, mentorId, status, projectCatalogId, targetMajor, requirements } = req.body;
        const { role, id: userId } = req.user;

        if (role === 'STUDENT') {
            const restricted = await hasCompletedGraduationProject(userId);
            if (restricted) {
                return res.status(403).json({ success: false, message: STUDENT_RESTRICTION_MESSAGE });
            }
        }

        if (!title || !title.trim()) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập tên đề tài.' });
        }

        let semesterIdInt = semesterId ? parseInt(semesterId, 10) : null;
        if (!semesterIdInt) {
            const defaultSemester = await getDefaultSemester({ id: true });
            if (defaultSemester?.id) {
                semesterIdInt = defaultSemester.id;
            }
        }

        if (!semesterIdInt || !Number.isInteger(semesterIdInt)) {
            return res.status(400).json({ success: false, message: 'Vui lòng chọn đợt đồ án hoặc liên hệ quản trị viên để mở học kỳ.' });
        }

        const semester = await prisma.semester.findUnique({
            where: { id: semesterIdInt },
            select: {
                id: true,
                status: true,
                registrationOpen: true,
                registrationDeadline: true,
                startDate: true,
                endDate: true,
                assignedTopicRegistrationDays: true,
            },
        });
        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        const finalProjectCatalogId = await resolveProjectCatalogId(projectCatalogId);
        if (!finalProjectCatalogId) {
            return res.status(400).json({ success: false, message: 'Tên đồ án không hợp lệ hoặc chưa được kích hoạt.' });
        }

        let topicStatus;
        let finalMentorId;

        if (role === 'LECTURER') {
            const now = new Date();
            const hasWindow = semester.startDate && semester.registrationDeadline;
            const start = hasWindow ? new Date(semester.startDate) : null;
            const deadline = hasWindow ? new Date(semester.registrationDeadline) : null;
            const inWindow = hasWindow
                && !Number.isNaN(start.getTime())
                && !Number.isNaN(deadline.getTime())
                && now >= start
                && now < deadline;
            const isRegistrationPhase = semester.status !== 'COMPLETED'
                && (hasWindow ? inWindow : (!semester.status || semester.status === 'REGISTRATION'));

            if (!isRegistrationPhase) {
                return res.status(400).json({
                    success: false,
                    code: 'NOT_IN_REGISTRATION_PHASE',
                    message: 'Chỉ được đề xuất đề tài mới trong giai đoạn đăng ký của đợt đồ án.',
                });
            }

            topicStatus = status === 'DRAFT' ? 'DRAFT' : 'APPROVED';
            finalMentorId = userId;
        } else if (role === 'STUDENT') {
            const now = new Date();
            const regAccess = await resolveStudentRegistrationAccess(prisma, {
                studentId: userId,
                semester,
                now,
            });
            if (!regAccess.allowed) {
                return res.status(400).json({
                    success: false,
                    code: regAccess.mode === 'EXPIRED' ? 'ASSIGNED_REGISTRATION_EXPIRED' : undefined,
                    message: regAccess.reason || 'Đã quá hạn đăng ký đề tài cho đợt đồ án này.',
                });
            }
            if (prisma.studentProjectEnrollment?.findFirst) {
                const enrollment = await prisma.studentProjectEnrollment.findFirst({
                    where: {
                        studentId: userId,
                        semesterId: semesterIdInt,
                        projectCatalogId: finalProjectCatalogId,
                        status: 'ACTIVE',
                    },
                    select: { id: true },
                });
                if (!enrollment) {
                    return res.status(403).json({
                        success: false,
                        code: 'STUDENT_ENROLLMENT_REQUIRED',
                        message: 'Bạn chưa đăng ký môn đồ án tương ứng trong đợt hiện tại nên không thể đề xuất đề tài.',
                    });
                }
            }
            const existingReg = await prisma.topicRegistration.findUnique({
                where: { studentId_semesterId: { studentId: userId, semesterId: semesterIdInt } },
            });
            const canReproposeAfterWithdrawn = existingReg?.status === 'WITHDRAWN'
                && (!existingReg.decisionIssuedAt || regAccess.mode === 'ASSIGNED_GRACE');
            if (existingReg && existingReg.status !== 'REJECTED' && !canReproposeAfterWithdrawn) {
                return res.status(400).json({
                    success: false,
                    message: 'Bạn đã đăng ký một đề tài trong học kỳ này, không thể đề xuất thêm đề tài mới.',
                });
            }

            const existingProposal = await prisma.topic.findFirst({
                where: { proposedById: userId, semesterId: semesterIdInt, status: 'PENDING' },
            });
            if (existingProposal) {
                return res.status(400).json({
                    success: false,
                    message: 'Bạn đã có một đề tài tự đề xuất đang chờ giảng viên duyệt. Vui lòng hủy đề xuất cũ nếu muốn gửi đề tài khác.',
                });
            }

            const targetMentorId = mentorId ? parseInt(mentorId, 10) : (regAccess.mode === 'ASSIGNED_GRACE' ? regAccess.assignedMentorId : null);
            if (!targetMentorId) {
                return res.status(400).json({ success: false, message: 'Vui lòng chọn giảng viên hướng dẫn.' });
            }
            if (regAccess.mode === 'ASSIGNED_GRACE' && targetMentorId !== regAccess.assignedMentorId) {
                return res.status(400).json({
                    success: false,
                    code: 'ASSIGNED_MENTOR_MISMATCH',
                    message: 'Bạn chỉ được đề xuất đề tài với giảng viên hướng dẫn đã được Viện phân công.',
                });
            }
            topicStatus = 'PENDING';
            finalMentorId = targetMentorId;
            const hasMatchingAssignedSlot = Boolean(
                regAccess.assignedMentorId && regAccess.assignedMentorId === finalMentorId,
            );
            await assertMentorCapacity(finalMentorId, semesterIdInt, {
                db: prisma,
                increment: 1,
                includePending: true,
                excludeStudentId: hasMatchingAssignedSlot ? userId : undefined,
            });
        } else {
            if (!mentorId) {
                return res.status(400).json({ success: false, message: 'Admin bắt buộc chọn giảng viên hướng dẫn.' });
            }
            if (status && !TOPIC_STATUS_VALUES.includes(status)) {
                return res.status(400).json({ success: false, message: 'Trạng thái đề tài không hợp lệ.' });
            }
            topicStatus = status || 'APPROVED';
            finalMentorId = parseInt(mentorId, 10);
        }

        if (!Number.isInteger(finalMentorId)) {
            return res.status(400).json({ success: false, message: 'Giảng viên hướng dẫn không hợp lệ.' });
        }

        if (role !== 'LECTURER') {
            const mentor = await prisma.user.findUnique({
                where: { id: finalMentorId },
                select: { id: true, role: true, isActive: true },
            });
            if (!mentor || mentor.role !== 'LECTURER' || !mentor.isActive) {
                return res.status(400).json({ success: false, message: 'GVHD phải là giảng viên đang hoạt động.' });
            }
        }

        if (prisma.lecturerProjectAssignment) {
            if (role === 'LECTURER') {
                const lecturerAssignment = await prisma.lecturerProjectAssignment.findFirst({
                    where: {
                        lecturerId: userId,
                        semesterId: semesterIdInt,
                        status: 'ACTIVE',
                    },
                });
                if (!lecturerAssignment) {
                    return res.status(403).json({
                        success: false,
                        message: 'Bạn chưa được phân công nhiệm vụ hướng dẫn trong đợt đồ án này.',
                    });
                }
            } else {
                const mentorAssignment = await prisma.lecturerProjectAssignment.findFirst({
                    where: {
                        lecturerId: finalMentorId,
                        semesterId: semesterIdInt,
                        status: 'ACTIVE',
                    },
                });
                if (!mentorAssignment) {
                    return res.status(400).json({
                        success: false,
                        message: 'Giảng viên hướng dẫn chưa được phân công nhiệm vụ trong đợt đồ án này.',
                    });
                }
            }
        }

        let finalDescription = description?.trim() || null;
        const extraDetails = [];
        if (targetMajor?.trim()) extraDetails.push(`Chuyên ngành: ${targetMajor.trim()}`);
        if (requirements?.trim()) extraDetails.push(`Yêu cầu: ${requirements.trim()}`);
        if (extraDetails.length > 0) {
            finalDescription = finalDescription
                ? `${finalDescription}\n\n[Thông tin chuyên môn]\n${extraDetails.join('\n')}`
                : extraDetails.join('\n');
        }

        const topic = await prisma.topic.create({
            data: {
                title: title.trim(),
                description: finalDescription,
                semesterId: semesterIdInt,
                projectCatalogId: finalProjectCatalogId,
                proposedById: userId,
                mentorId: finalMentorId,
                maxStudents: 1,
                status: topicStatus,
            },
            include: {
                proposedBy: { select: { id: true, fullName: true, code: true } },
                mentor: { select: { id: true, fullName: true, code: true } },
                semester: { select: { id: true, name: true } },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
        });

        if (topicStatus === 'PENDING' && finalMentorId && finalMentorId !== userId) {
            const stuLabel = topic.proposedBy?.fullName || topic.proposedBy?.code || 'Sinh viên';
            await safeNotifyMany(
                [{
                    userId: finalMentorId,
                    title: 'Sinh viên đề xuất đề tài mới cần duyệt',
                    content: `${stuLabel} đã đề xuất đề tài "${topic.title}" và mời bạn làm Giảng viên hướng dẫn.`,
                    type: 'REGISTRATION',
                    referenceUrl: '/lecturer/topics?tab=pending',
                    dedupeKey: `topic-proposed:${topic.id}:m:${finalMentorId}`,
                }],
                'createTopic:studentProposal',
            );
        }

        res.status(201).json({
            success: true,
            message: topicStatus === 'DRAFT' ? 'Đã lưu bản nháp.'
                : topicStatus === 'PENDING' ? 'Đã gửi đề xuất, chờ giảng viên duyệt.'
                    : 'Tạo đề tài thành công.',
            data: topic,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const updateTopic = async (req, res, next) => {
    try {
        const { id } = req.params;
        const topicId = parseInt(id, 10);
        const { title, description, mentorId, status } = req.body;
        const { role, id: userId } = req.user;

        const existing = await prisma.topic.findUnique({ where: { id: topicId } });

        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đề tài.' });
        }

        const canManageAnyTopic = hasAnyCapability(req.user, [
            PERMISSIONS.TOPIC_REVIEW,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);

        if (!canManageAnyTopic && existing.proposedById !== userId) {
            return res.status(403).json({ success: false, message: 'Bạn chỉ có thể sửa đề tài do mình tạo.' });
        }

        const nextTitleTrimmed = typeof title === 'string' ? title.trim() : null;
        const isTitleChanging = Boolean(nextTitleTrimmed && nextTitleTrimmed !== existing.title);
        const parsedNextMentorId = canManageAnyTopic && mentorId !== undefined && mentorId !== null && mentorId !== ''
            ? parseInt(mentorId, 10)
            : null;
        const isMentorChanging = Boolean(
            canManageAnyTopic && mentorId !== undefined && mentorId !== null && mentorId !== ''
            && Number.isInteger(parsedNextMentorId) && parsedNextMentorId !== existing.mentorId
        );

        let activeRegsCount = 0;
        if (isTitleChanging || isMentorChanging || (canManageAnyTopic && mentorId)) {
            activeRegsCount = await prisma.topicRegistration.count({
                where: {
                    topicId,
                    status: { in: ACTIVE_MENTOR_OCCUPANCY_STATUSES },
                },
            });
        }

        if (activeRegsCount > 0 && isTitleChanging) {
            return res.status(409).json({
                success: false,
                code: 'TOPIC_TITLE_LOCKED_BY_ACTIVE_REGISTRATION',
                message: 'Đề tài đã có sinh viên đăng ký đang hoạt động, không thể sửa tên trực tiếp. Vui lòng thực hiện qua quy trình điều chỉnh tên đề tài (BM02-A).',
            });
        }

        if (activeRegsCount > 0 && isMentorChanging) {
            return res.status(409).json({
                success: false,
                code: 'TOPIC_MENTOR_LOCKED_BY_ACTIVE_REGISTRATION',
                message: 'Đề tài đã có sinh viên đăng ký đang hoạt động, không thể đổi giảng viên hướng dẫn trực tiếp. Vui lòng thực hiện qua quy trình chuyển GVHD (BM04).',
            });
        }

        const updateData = {};
        if (title) updateData.title = title;
        if (description !== undefined) updateData.description = description;
        updateData.maxStudents = 1;

        if (canManageAnyTopic && mentorId) {
            const mentorIdInt = parseInt(mentorId, 10);
            if (!Number.isInteger(mentorIdInt)) {
                return res.status(400).json({ success: false, message: 'GVHD không hợp lệ.' });
            }
            const mentor = await prisma.user.findUnique({
                where: { id: mentorIdInt },
                select: { id: true, role: true, isActive: true },
            });
            if (!mentor || mentor.role !== 'LECTURER' || !mentor.isActive) {
                return res.status(400).json({ success: false, message: 'GVHD phải là giảng viên đang hoạt động.' });
            }
            const activeRegsCount = await prisma.topicRegistration.count({
                where: {
                    topicId,
                    status: { in: ACTIVE_MENTOR_OCCUPANCY_STATUSES },
                },
            });
            if (activeRegsCount > 0) {
                await assertMentorCapacity(mentorIdInt, existing.semesterId, {
                    db: prisma,
                    increment: activeRegsCount,
                });
            }
            updateData.mentorId = mentorIdInt;
        }

        if (status) {
            if (canManageAnyTopic) {
                updateData.status = status;
            } else if (role === 'LECTURER') {
                if (status === 'APPROVED' && existing.status === 'DRAFT') updateData.status = 'APPROVED';
                else if (status === 'DRAFT') updateData.status = 'DRAFT';
            }
        }

        const topic = await prisma.topic.update({
            where: { id: topicId },
            data: updateData,
            include: {
                proposedBy: { select: { id: true, fullName: true, code: true } },
                mentor: { select: { id: true, fullName: true, code: true } },
                semester: { select: { id: true, name: true } },
            },
        });

        const affectedRegs = await prisma.topicRegistration.findMany({
            where: {
                topicId,
                status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
            select: { studentId: true },
        });

        if (affectedRegs.length > 0) {
            await safeNotifyMany(
                affectedRegs.map((reg) => ({
                    userId: reg.studentId,
                    title: 'Đề tài đã được cập nhật',
                    content: `Đề tài "${topic.title}" đã được cập nhật bởi giảng viên/Admin. Vui lòng xem lại thông tin mới nhất.`,
                    type: 'SYSTEM',
                })),
                'updateTopic',
            );
        }

        await auditLog(
            userId,
            'UPDATE_TOPIC',
            'Topic',
            topicId,
            { updateData, notifiedStudents: affectedRegs.length },
            getRequestIp(req),
        );

        res.json({ success: true, message: 'Cập nhật đề tài thành công.', data: topic });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const deleteTopic = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { role, id: userId } = req.user;

        const existing = await prisma.topic.findUnique({
            where: { id: parseInt(id, 10) },
            include: {
                _count: {
                    select: {
                        registrations: {
                            where: { status: { notIn: ['REJECTED', 'WITHDRAWN', 'DROPPED'] } },
                        },
                    },
                },
            },
        });

        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đề tài.' });
        }

        const canManageAnyTopic = hasAnyCapability(req.user, [
            PERMISSIONS.TOPIC_REVIEW,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);

        if (!canManageAnyTopic && existing.proposedById !== userId) {
            return res.status(403).json({ success: false, message: 'Bạn chỉ có thể xóa đề tài do mình tạo.' });
        }

        if (role === 'STUDENT') {
            if (existing.status === 'APPROVED') {
                return res.status(400).json({
                    success: false,
                    code: 'TOPIC_ALREADY_APPROVED',
                    message: 'Đề tài đề xuất đã được giảng viên phê duyệt, không thể hủy.',
                });
            }
            if (existing.status === 'REJECTED') {
                return res.status(400).json({
                    success: false,
                    code: 'TOPIC_ALREADY_REJECTED',
                    message: 'Đề tài đề xuất đã bị từ chối, không thể hủy.',
                });
            }
            if (existing.status !== 'PENDING') {
                return res.status(400).json({
                    success: false,
                    code: 'TOPIC_NOT_PENDING',
                    message: 'Sinh viên chỉ có thể hủy đề tài khi đang ở trạng thái chờ duyệt.',
                });
            }
            if (existing._count.registrations > 0) {
                return res.status(400).json({
                    success: false,
                    code: 'TOPIC_ALREADY_REGISTERED',
                    message: 'Đề tài đề xuất đã được ghi nhận đăng ký, không thể hủy.',
                });
            }
            const cancelled = await prisma.topic.update({
                where: { id: parseInt(id, 10) },
                data: { status: 'CANCELLED' },
            });
            return res.json({ success: true, message: 'Đã hủy đề xuất đề tài.', data: cancelled });
        }

        if (existing._count.registrations > 0) {
            return res.status(400).json({ success: false, message: 'Không thể xóa đề tài đã có sinh viên đăng ký.' });
        }

        await prisma.topic.delete({ where: { id: parseInt(id, 10) } });

        res.json({ success: true, message: 'Xóa đề tài thành công.' });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const changeTopicStatus = async (req, res, next) => {
    try {
        const { id } = req.params;
        const topicId = parseInt(id, 10);
        const { status, rejectReason } = req.body;

        if (!['APPROVED', 'REJECTED'].includes(status)) {
            return res.status(400).json({ success: false, message: 'Trạng thái phải là APPROVED hoặc REJECTED.' });
        }

        if (status === 'REJECTED' && !rejectReason) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập lý do từ chối.' });
        }

        const existing = await prisma.topic.findUnique({
            where: { id: topicId },
            include: { proposedBy: { select: { id: true, role: true } } },
        });

        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đề tài.' });
        }

        if (existing.status !== 'PENDING') {
            return res.status(400).json({ success: false, message: `Chỉ duyệt/từ chối đề tài ở trạng thái PENDING. Hiện: ${existing.status}.` });
        }

        const isStudentProposal = existing.proposedBy?.role === 'STUDENT';
        if (isStudentProposal) {
            if (existing.mentorId !== req.user.id) {
                return res.status(403).json({
                    success: false,
                    code: 'ONLY_ASSIGNED_MENTOR_CAN_REVIEW_STUDENT_PROPOSAL',
                    message: 'Đề tài do sinh viên tự đề xuất chỉ được phép do chính Giảng viên hướng dẫn được chọn xem xét và phê duyệt.',
                });
            }
        } else {
            const hasInstituteReview = hasAnyCapability(req.user, [PERMISSIONS.TOPIC_REVIEW]);
            if (!hasInstituteReview && existing.mentorId !== req.user.id) {
                return res.status(403).json({ success: false, message: 'Bạn chỉ có quyền duyệt đề tài do mình hướng dẫn.' });
            }
        }

        let topic;
        if (status === 'APPROVED') {
            topic = await prisma.$transaction(async (tx) => {
                if (typeof tx.$queryRaw === 'function') {
                    try {
                        await tx.$queryRaw`
                            SELECT id FROM users WHERE id = ${existing.mentorId} FOR UPDATE
                        `;
                    } catch (_err) {
                        // ignore
                    }
                }

                const proposer = await tx.user.findUnique({ where: { id: existing.proposedById } });
                const isStudentProposal = proposer?.role === 'STUDENT';

                let isAssignedGraceProposal = false;
                let hasMatchingAssignedSlot = false;
                if (isStudentProposal && tx.studentAdvisorAssignment?.findUnique) {
                    const advisorAssignment = await tx.studentAdvisorAssignment.findUnique({
                        where: {
                            studentId_semesterId: {
                                studentId: proposer.id,
                                semesterId: existing.semesterId,
                            },
                        },
                        select: {
                            id: true,
                            mentorId: true,
                            status: true,
                            registrationDeadline: true,
                        },
                    });
                    hasMatchingAssignedSlot = Boolean(
                        advisorAssignment
                        && advisorAssignment.status === 'ASSIGNED'
                        && advisorAssignment.mentorId === existing.mentorId,
                    );

                    if (tx.semester?.findUnique) {
                        const sem = await tx.semester.findUnique({
                            where: { id: existing.semesterId },
                            select: {
                                id: true,
                                status: true,
                                registrationOpen: true,
                                registrationDeadline: true,
                                endDate: true,
                            },
                        });
                        const now = new Date();
                        const isRegularWindowOpen = sem
                            && sem.registrationOpen !== false
                            && (!sem.registrationDeadline || now <= new Date(sem.registrationDeadline));

                        if (sem && !isRegularWindowOpen) {
                            const proposalCreatedAt = existing.createdAt ? new Date(existing.createdAt) : now;
                            const semesterNotEnded = sem.status !== 'COMPLETED'
                                && (!sem.endDate || now <= new Date(sem.endDate));
                            const validGraceProposal = Boolean(
                                hasMatchingAssignedSlot
                                && semesterNotEnded
                                && advisorAssignment.registrationDeadline
                                && proposalCreatedAt <= new Date(advisorAssignment.registrationDeadline),
                            );

                            if (!validGraceProposal) {
                                const err = new Error(
                                    sem.registrationOpen === false
                                        ? 'Đợt đồ án hiện đang đóng đăng ký, không thể phê duyệt đề xuất mới.'
                                        : 'Đã quá hạn đăng ký đề tài cho đợt đồ án này.',
                                );
                                err.statusCode = 400;
                                throw err;
                            }
                            isAssignedGraceProposal = true;
                        }
                    }
                } else if (isStudentProposal && tx.semester?.findUnique) {
                    const sem = await tx.semester.findUnique({
                        where: { id: existing.semesterId },
                        select: { id: true, registrationOpen: true, registrationDeadline: true },
                    });
                    if (sem && sem.registrationOpen === false) {
                        const err = new Error('Đợt đồ án hiện đang đóng đăng ký, không thể phê duyệt đề xuất mới.');
                        err.statusCode = 400;
                        throw err;
                    }
                    if (sem?.registrationDeadline && new Date() > new Date(sem.registrationDeadline)) {
                        const err = new Error('Đã quá hạn đăng ký đề tài cho đợt đồ án này.');
                        err.statusCode = 400;
                        throw err;
                    }
                }

                await assertMentorCapacity(existing.mentorId, existing.semesterId, {
                    db: tx,
                    increment: isStudentProposal ? 1 : 0,
                    excludeStudentId: hasMatchingAssignedSlot ? proposer.id : undefined,
                });

                const updatedTopic = await tx.topic.update({
                    where: { id: topicId },
                    data: {
                        status: 'APPROVED',
                        rejectReason: null,
                    },
                    include: {
                        proposedBy: { select: { id: true, fullName: true, code: true } },
                        mentor: { select: { id: true, fullName: true, code: true } },
                    },
                });

                if (isStudentProposal) {
                    if (tx.studentProjectEnrollment?.findFirst && existing.projectCatalogId) {
                        const enrollment = await tx.studentProjectEnrollment.findFirst({
                            where: {
                                studentId: proposer.id,
                                semesterId: existing.semesterId,
                                projectCatalogId: existing.projectCatalogId,
                                status: 'ACTIVE',
                            },
                            select: { id: true },
                        });
                        if (!enrollment) {
                            const err = new Error('Sinh viên chưa đăng ký môn đồ án tương ứng trong đợt hiện tại.');
                            err.statusCode = 403;
                            err.code = 'STUDENT_ENROLLMENT_REQUIRED';
                            throw err;
                        }
                    }

                    const hasReg = await tx.topicRegistration.findUnique({
                        where: { studentId_semesterId: { studentId: proposer.id, semesterId: existing.semesterId } },
                    });
                    const canReplaceExistingReg = Boolean(
                        hasReg
                        && (
                            hasReg.status === 'REJECTED'
                            || (hasReg.status === 'WITHDRAWN' && (isAssignedGraceProposal || !hasReg.decisionIssuedAt))
                        ),
                    );
                    if (!hasReg || canReplaceExistingReg) {
                        let activePolicy = null;
                        if (tx.periodWorkflowPolicyVersion?.findFirst) {
                            activePolicy = await tx.periodWorkflowPolicyVersion.findFirst({
                                where: { semesterId: existing.semesterId, isActive: true },
                                orderBy: { version: 'desc' },
                            });
                            if (!activePolicy) {
                                const err = new Error('Đợt đồ án chưa có phiên bản quy chế đang hiệu lực.');
                                err.statusCode = 400;
                                err.code = 'ACTIVE_WORKFLOW_POLICY_REQUIRED';
                                throw err;
                            }
                        }

                        if (canReplaceExistingReg) {
                            await tx.topicRegistration.update({
                                where: { id: hasReg.id },
                                data: {
                                    topicId: existing.id,
                                    status: 'APPROVED',
                                    assignmentStatus: 'ACTIVE',
                                    effectiveAt: new Date(),
                                    periodPolicyVersionId: activePolicy?.id || null,
                                    rejectReason: null,
                                    stateVersion: { increment: 1 },
                                },
                            });
                        } else {
                            await tx.topicRegistration.create({
                                data: {
                                    topicId: existing.id,
                                    studentId: proposer.id,
                                    semesterId: existing.semesterId,
                                    status: 'APPROVED',
                                    assignmentStatus: 'ACTIVE',
                                    effectiveAt: new Date(),
                                    periodPolicyVersionId: activePolicy?.id || null,
                                },
                            });
                        }
                    }

                    if (tx.studentAdvisorAssignment?.updateMany) {
                        await tx.studentAdvisorAssignment.updateMany({
                            where: {
                                studentId: proposer.id,
                                semesterId: existing.semesterId,
                                status: 'ASSIGNED',
                            },
                            data: { status: 'TOPIC_REGISTERED' },
                        });
                    }
                }

                return updatedTopic;
            }, { isolationLevel: 'Serializable' });
        } else {
            topic = await prisma.topic.update({
                where: { id: topicId },
                data: {
                    status: 'REJECTED',
                    rejectReason,
                },
                include: {
                    proposedBy: { select: { id: true, fullName: true, code: true } },
                    mentor: { select: { id: true, fullName: true, code: true } },
                },
            });
        }

        await auditLog(
            req.user.id,
            status === 'APPROVED' ? 'APPROVE_TOPIC' : 'REJECT_TOPIC',
            'Topic',
            topicId,
            { rejectReason: status === 'REJECTED' ? rejectReason : null },
            getRequestIp(req),
        );

        const notifTargets = [];
        const topicTitle = topic?.title || existing.title || `#${topicId}`;
        const isApprovedStatus = status === 'APPROVED';
        const notifTitle = isApprovedStatus ? 'Đề tài đã được phê duyệt' : 'Đề tài bị từ chối';
        const notifContent = isApprovedStatus
            ? `Đề tài "${topicTitle}" đã được phê duyệt.`
            : `Đề tài "${topicTitle}" đã bị từ chối. Lý do: ${rejectReason}`;

        if (existing.proposedById && existing.proposedById !== req.user.id) {
            const proposerIsLecturer = existing.proposedBy?.role === 'LECTURER' || topic?.proposedBy?.role === 'LECTURER' || existing.proposedById === existing.mentorId;
            notifTargets.push({
                userId: existing.proposedById,
                title: notifTitle,
                content: notifContent,
                type: 'APPROVAL',
                referenceUrl: proposerIsLecturer
                    ? '/lecturer/topics'
                    : `/student/topics?tab=my-proposals&topicId=${existing.id}`,
            });
        }

        if (existing.mentorId && existing.mentorId !== existing.proposedById && existing.mentorId !== req.user.id) {
            notifTargets.push({
                userId: existing.mentorId,
                title: notifTitle,
                content: notifContent,
                type: 'APPROVAL',
                referenceUrl: '/lecturer/topics',
            });
        }

        if (notifTargets.length > 0) {
            await safeNotifyMany(notifTargets, `changeTopicStatus:${status}`);
        }

        res.json({
            success: true,
            message: status === 'APPROVED' ? 'Đã duyệt đề tài.' : 'Đã từ chối đề tài.',
            data: topic,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const getMentorCapacity = async (req, res, next) => {
    try {
        const { mentorId } = req.params;
        const { semesterId } = req.query;

        const mentor = await prisma.user.findUnique({
            where: { id: parseInt(mentorId, 10) },
            select: { id: true, fullName: true, academicTitle: true },
        });

        if (!mentor) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy giảng viên.' });
        }

        const maxSlots = DEFAULT_MAX_STUDENTS_PER_MENTOR; // 10
        const currentCount = await countActiveOccupiedMentoredTopics(
            mentor.id,
            semesterId ? parseInt(semesterId, 10) : undefined,
            { db: prisma }
        );

        res.json({
            success: true,
            data: {
                mentorId: mentor.id,
                fullName: mentor.fullName,
                academicTitle: mentor.academicTitle,
                maxSlots,
                currentCount,
                available: Math.max(0, maxSlots - currentCount),
            },
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const getAvailableMentors = async (req, res, next) => {
    try {
        const { semesterId, projectCatalogId } = req?.query || {};
        const where = buildAcademicLecturerWhere();

        const semesterIdInt = semesterId !== undefined && semesterId !== null && semesterId !== ''
            ? parseInt(semesterId, 10)
            : null;
        const hasValidSemesterId = Number.isInteger(semesterIdInt);
        const projectCatalogIdInt = projectCatalogId !== undefined && projectCatalogId !== null && projectCatalogId !== ''
            ? parseInt(projectCatalogId, 10)
            : null;
        const hasValidCatalogId = Number.isInteger(projectCatalogIdInt);

        if (hasValidSemesterId) {
            where.lecturerProjectAssignments = {
                some: {
                    semesterId: semesterIdInt,
                    status: 'ACTIVE',
                    ...(hasValidCatalogId ? { projectCatalogId: projectCatalogIdInt } : {}),
                },
            };
        }

        const select = {
            id: true,
            fullName: true,
            code: true,
            academicTitle: true,
            department: true,
            email: true,
            avatarUrl: true,
            expertiseAreas: true,
        };

        if (hasValidSemesterId) {
            select.lecturerProjectAssignments = {
                where: {
                    semesterId: semesterIdInt,
                    status: 'ACTIVE',
                    ...(hasValidCatalogId ? { projectCatalogId: projectCatalogIdInt } : {}),
                },
                select: {
                    plannedQuota: true,
                    projectCatalogId: true,
                },
            };
        }

        const mentors = await prisma.user.findMany({
            where,
            select,
            orderBy: { fullName: 'asc' },
        });

        const mentorIds = mentors.map((m) => m.id);
        const occupiedStudentsByMentor = new Map();

        if (mentorIds.length > 0 && prisma.topicRegistration?.findMany) {
            const regWhere = {
                status: { in: ACTIVE_MENTOR_OCCUPANCY_STATUSES },
                topic: {
                    mentorId: { in: mentorIds },
                    ...(hasValidSemesterId ? { semesterId: semesterIdInt } : {}),
                },
                ...(hasValidSemesterId ? { semesterId: semesterIdInt } : {}),
            };

            const activeRegistrations = await prisma.topicRegistration.findMany({
                where: regWhere,
                select: {
                    studentId: true,
                    semesterId: true,
                    topic: {
                        select: { mentorId: true },
                    },
                },
            });

            (activeRegistrations || []).forEach((reg, idx) => {
                const mId = reg?.topic?.mentorId;
                if (mId != null) {
                    if (!occupiedStudentsByMentor.has(mId)) {
                        occupiedStudentsByMentor.set(mId, new Set());
                    }
                    const key = reg?.studentId != null
                        ? `stu:${reg.studentId}:${reg.semesterId || '0'}`
                        : `row:${reg?.id ?? idx}`;
                    occupiedStudentsByMentor.get(mId).add(key);
                }
            });
        }

        if (mentorIds.length > 0 && prisma.studentAdvisorAssignment?.findMany) {
            const assignWhere = {
                mentorId: { in: mentorIds },
                status: 'ASSIGNED',
                ...(hasValidSemesterId ? { semesterId: semesterIdInt } : {}),
            };
            const advisorAssignments = await prisma.studentAdvisorAssignment.findMany({
                where: assignWhere,
                select: { mentorId: true, studentId: true, semesterId: true },
            });
            if (Array.isArray(advisorAssignments)) {
                for (const a of advisorAssignments) {
                    if (!occupiedStudentsByMentor.has(a.mentorId)) {
                        occupiedStudentsByMentor.set(a.mentorId, new Set());
                    }
                    occupiedStudentsByMentor.get(a.mentorId).add(`stu:${a.studentId}:${a.semesterId || '0'}`);
                }
            }
        }

        const data = mentors.map((m) => {
            const assignments = Array.isArray(m.lecturerProjectAssignments) ? m.lecturerProjectAssignments : [];
            let maxStudents = DEFAULT_MAX_STUDENTS_PER_MENTOR;
            if (assignments.length > 0) {
                const validQuotas = assignments
                    .map((a) => Number(a.plannedQuota))
                    .filter((q) => Number.isFinite(q) && q > 0);
                if (validQuotas.length > 0) {
                    const quotaCandidate = hasValidCatalogId ? validQuotas[0] : Math.max(...validQuotas);
                    maxStudents = Math.min(quotaCandidate, DEFAULT_MAX_STUDENTS_PER_MENTOR);
                }
            }

            const currentStudents = occupiedStudentsByMentor.get(m.id)?.size || 0;
            const remainingSlots = Math.max(0, maxStudents - currentStudents);
            const isFull = remainingSlots <= 0;
            const expertiseAreas = Array.isArray(m.expertiseAreas)
                ? m.expertiseAreas
                    .map((item) => (typeof item === 'string' ? item.trim() : ''))
                    .filter(Boolean)
                : [];

            return {
                id: m.id,
                fullName: m.fullName,
                code: m.code,
                academicTitle: m.academicTitle,
                department: m.department,
                email: m.email || null,
                avatarUrl: m.avatarUrl || null,
                expertiseAreas,
                currentStudents,
                maxStudents,
                remainingSlots,
                isFull,
            };
        });

        res.json({ success: true, data });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

/**
 * GET /api/topics/registrations/:id/history hoặc /api/registrations/:id/history
 * Lấy danh sách lịch sử chuyển đổi trạng thái của hồ sơ đề tài
 */
const getRegistrationHistory = async (req, res, next) => {
    try {
        const registrationId = parseInt(req.params.id, 10);
        if (!Number.isInteger(registrationId) || registrationId <= 0) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                topic: true,
                student: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                    },
                },
            },
        });

        if (!registration) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy hồ sơ đăng ký đề tài.',
            });
        }

        const currentUserId = req.user?.userId || req.user?.id;
        const role = req.user?.role;
        const permissions = req.user?.permissions || [];

        // Ownership Guard
        if (role === 'STUDENT') {
            if (registration.studentId !== currentUserId) {
                return res.status(403).json({
                    success: false,
                    code: 'FORBIDDEN',
                    message: 'Bạn không có quyền xem lịch sử đăng ký đề tài này.',
                });
            }
        } else if (role === 'LECTURER') {
            const isMentor = registration.topic?.mentorId === currentUserId;
            const hasOversight = permissions.includes('VIEW_PROJECT_OVERSIGHT')
                || permissions.includes('PROJECT_OVERSIGHT_MANAGE');
            if (!isMentor && !hasOversight) {
                return res.status(403).json({
                    success: false,
                    code: 'FORBIDDEN',
                    message: 'Bạn không có quyền xem lịch sử đăng ký đề tài này.',
                });
            }
        } else if (
            hasAnyCapability(req.user, [
                PERMISSIONS.TOPIC_REVIEW,
                PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
                PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            ])
        ) {
            // Quản trị viên/Thư ký được phép truy cập
        } else {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Bạn không có quyền xem lịch sử đăng ký đề tài này.',
            });
        }

        const history = await prisma.registrationStateHistory.findMany({
            where: { registrationId },
            orderBy: { createdAt: 'asc' },
            include: {
                actor: {
                    select: { id: true, fullName: true, email: true, role: true },
                },
            },
        });

        return res.json({ success: true, data: history });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const getCloneableTopics = async (req, res, next) => {
    try {
        const role = req.user?.role;
        const currentUserId = req.user?.id || req.user?.userId;

        const canManageAnyTopic = hasAnyCapability(req.user, [
            PERMISSIONS.TOPIC_REVIEW,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);
        const canCloneTopics = role === 'LECTURER' || canManageAnyTopic || hasAnyCapability(req.user, [PERMISSIONS.TOPIC_CREATE]);

        if (role === 'STUDENT' || !canCloneTopics) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Bạn không có quyền xem danh sách đề tài có thể sao chép.',
            });
        }

        const activeSemester = await prisma.semester.findFirst({
            where: {
                status: { in: ['ONGOING', 'REGISTRATION', 'DEFENSE'] },
            },
            orderBy: { startDate: 'desc' },
        });

        const where = {
            status: 'APPROVED',
        };

        if (activeSemester?.id) {
            where.semesterId = { not: activeSemester.id };
        }

        if (role === 'LECTURER' && !canManageAnyTopic) {
            where.mentorId = currentUserId;
        } else if (canManageAnyTopic && req.query.mentorId) {
            const parsedMentorId = parseInt(req.query.mentorId, 10);
            if (!Number.isNaN(parsedMentorId)) {
                where.mentorId = parsedMentorId;
            }
        } else if (role === 'LECTURER') {
            where.mentorId = currentUserId;
        }

        const topics = await prisma.topic.findMany({
            where,
            include: {
                semester: {
                    select: { id: true, name: true },
                },
                projectCatalog: {
                    select: { id: true, name: true },
                },
            },
            orderBy: { id: 'desc' },
        });

        return res.json({
            success: true,
            data: topics,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const cloneTopics = async (req, res, next) => {
    try {
        const role = req.user?.role;
        const currentUserId = req.user?.id || req.user?.userId;

        const canCloneTopics = role === 'LECTURER' || hasAnyCapability(req.user, [
            PERMISSIONS.TOPIC_CREATE,
            PERMISSIONS.TOPIC_REVIEW,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);

        if (role === 'STUDENT' || !canCloneTopics) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Bạn không có quyền sao chép đề tài.',
            });
        }

        const { topicIds } = req.body || {};
        if (
            !Array.isArray(topicIds) ||
            topicIds.length === 0 ||
            !topicIds.every((id) => Number.isInteger(id) && id > 0)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Danh sách topicIds phải là mảng không rỗng các số nguyên dương.',
            });
        }

        const activeSemester = await prisma.semester.findFirst({
            where: {
                status: { in: ['ONGOING', 'REGISTRATION', 'DEFENSE'] },
            },
            orderBy: { startDate: 'desc' },
        });

        if (!activeSemester) {
            return res.status(400).json({
                success: false,
                message: 'Không tìm thấy học kỳ đang kích hoạt.',
            });
        }

        const uniqueTopicIds = [...new Set(topicIds)];
        const topics = await prisma.topic.findMany({
            where: {
                id: { in: uniqueTopicIds },
            },
        });

        if (!topics || topics.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đề tài hợp lệ để sao chép.',
            });
        }

        if (role === 'LECTURER') {
            const unauthorizedTopics = topics.filter((t) => t.mentorId !== currentUserId);
            if (unauthorizedTopics.length > 0) {
                return res.status(403).json({
                    success: false,
                    code: 'FORBIDDEN',
                    message: 'Bạn không có quyền sao chép đề tài của giảng viên khác.',
                });
            }
        }

        const created = await prisma.$transaction(async (tx) => {
            const cloned = [];
            for (const topic of topics) {
                const newTopic = await tx.topic.create({
                    data: {
                        title: topic.title,
                        description: topic.description,
                        projectCatalogId: topic.projectCatalogId,
                        semesterId: activeSemester.id,
                        mentorId: topic.mentorId,
                        proposedById: currentUserId,
                        maxStudents: 1,
                        status: 'DRAFT',
                    },
                });
                cloned.push(newTopic);
            }
            return cloned;
        });

        for (const newTopic of created) {
            await auditLog({
                userId: currentUserId,
                action: 'TOPIC_CLONE',
                entity: 'Topic',
                entityId: newTopic.id,
                newData: newTopic,
                req,
            }).catch(() => {});
        }

        return res.status(200).json({
            success: true,
            message: `Đã sao chép thành công ${created.length} đề tài sang học kỳ mới với trạng thái DRAFT.`,
            count: created.length,
            data: created,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

const getTopicCatalogs = async (req, res, next) => {
    try {
        let catalogs = await prisma.projectCatalog.findMany({
            where: { isActive: true },
            orderBy: { code: 'asc' },
        });

        if (catalogs.length === 0) {
            const defaultCatalog = await prisma.projectCatalog.upsert({
                where: { code: DEFAULT_PROJECT_CATALOG_CODE },
                update: { name: 'Đồ án tốt nghiệp', isActive: true },
                create: { code: DEFAULT_PROJECT_CATALOG_CODE, name: 'Đồ án tốt nghiệp', isActive: true },
            });
            catalogs = [defaultCatalog];
        }

        return res.status(200).json({
            success: true,
            data: catalogs,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        }
        next(error);
    }
};

module.exports = {
    getAllTopics,
    getTopicById,
    createTopic,
    updateTopic,
    deleteTopic,
    changeTopicStatus,
    getMentorCapacity,
    getAvailableMentors,
    getRegistrationHistory,
    getCloneableTopics,
    cloneTopics,
    getTopicCatalogs,
};

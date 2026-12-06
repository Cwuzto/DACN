const crypto = require('crypto');
const prisma = require('../config/database');
const notificationTemplateService = require('../services/notificationTemplateService');
const { safeNotifyMany } = require('../services/notificationService');

const AUDIENCE = {
    ALL_USERS: 'ALL_USERS',
    ALL_STUDENTS: 'ALL_STUDENTS',
    ALL_LECTURERS: 'ALL_LECTURERS',
    ALL_ADMINS: 'ALL_ADMINS',
    SPECIFIC_COUNCIL: 'SPECIFIC_COUNCIL',
    SEMESTER_STUDENTS: 'SEMESTER_STUDENTS',
    SEMESTER_LECTURERS: 'SEMESTER_LECTURERS',
    SEMESTER_ALL: 'SEMESTER_ALL',
    DEPARTMENT_LECTURERS: 'DEPARTMENT_LECTURERS',
    MAJOR_STUDENTS: 'MAJOR_STUDENTS',
    SPECIFIC_USERS: 'SPECIFIC_USERS',
};

const VALID_NOTIFICATION_TYPES = [
    'SYSTEM',
    'TASK_REMINDER',
    'APPROVAL',
    'REGISTRATION',
    'SUBMISSION',
    'DEFENSE',
    'DEFENSE_SCHEDULE_PUBLISHED',
    'DEFENSE_SCHEDULE_ADJUSTED',
];

const deriveAudience = (roles) => {
    const uniqueRoles = Array.from(new Set(roles));
    if (uniqueRoles.length === 1) {
        if (uniqueRoles[0] === 'STUDENT') return AUDIENCE.ALL_STUDENTS;
        if (uniqueRoles[0] === 'LECTURER') return AUDIENCE.ALL_LECTURERS;
        if (uniqueRoles[0] === 'ADMIN') return AUDIENCE.ALL_ADMINS;
    }

    if (
        uniqueRoles.includes('ADMIN') &&
        uniqueRoles.includes('LECTURER') &&
        uniqueRoles.includes('STUDENT')
    ) {
        return AUDIENCE.ALL_USERS;
    }

    return 'CUSTOM';
};

const getMyNotifications = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const { unreadOnly } = req.query;

        const where = { userId };
        if (unreadOnly === 'true') where.isRead = false;

        const [notifications, unreadCount] = await Promise.all([
            prisma.notification.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                take: 100,
            }),
            prisma.notification.count({
                where: { userId, isRead: false },
            }),
        ]);

        res.json({
            success: true,
            data: notifications,
            unreadCount,
        });
    } catch (error) {
        next(error);
    }
};

const markNotificationRead = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const id = parseInt(req.params.id, 10);

        const existing = await prisma.notification.findUnique({ where: { id } });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo.' });
        }
        if (existing.userId !== userId) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền cập nhật thông báo này.' });
        }

        const updated = await prisma.notification.update({
            where: { id },
            data: { isRead: true },
        });

        res.json({ success: true, message: 'Đã đánh dấu đã đọc.', data: updated });
    } catch (error) {
        next(error);
    }
};

const markAllNotificationsRead = async (req, res, next) => {
    try {
        const userId = req.user.id;

        await prisma.notification.updateMany({
            where: { userId, isRead: false },
            data: { isRead: true },
        });

        res.json({ success: true, message: 'Đã đánh dấu tất cả thông báo là đã đọc.' });
    } catch (error) {
        next(error);
    }
};

const deleteMyNotification = async (req, res, next) => {
    try {
        const userId = req.user.id;
        const id = parseInt(req.params.id, 10);

        const existing = await prisma.notification.findUnique({ where: { id } });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo.' });
        }
        if (existing.userId !== userId) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền xóa thông báo này.' });
        }

        await prisma.notification.delete({ where: { id } });

        res.json({ success: true, message: 'Đã xóa thông báo.' });
    } catch (error) {
        next(error);
    }
};

const parseBroadcastDedupeKey = (dedupeKey) => {
    if (typeof dedupeKey !== 'string' || !dedupeKey.startsWith('broadcast:')) return null;
    const parts = dedupeKey.split(':');
    if (parts.length < 5) return null;
    return {
        batchId: parts[1],
        audience: parts[2],
    };
};

const getNotificationHistory = async (req, res, next) => {
    try {
        const rows = await prisma.notification.findMany({
            where: {
                dedupeKey: { startsWith: 'broadcast:' },
            },
            orderBy: { createdAt: 'desc' },
            take: 5000,
            include: {
                user: {
                    select: {
                        id: true,
                        role: true,
                    },
                },
            },
        });

        const groups = new Map();

        rows.forEach((row) => {
            const parsed = parseBroadcastDedupeKey(row.dedupeKey);
            const key = parsed ? `broadcast:${parsed.batchId}` : `${row.title}__${row.content}__${row.type}__${row.createdAt.toISOString()}`;
            if (!groups.has(key)) {
                groups.set(key, {
                    id: key,
                    title: row.title,
                    content: row.content,
                    type: row.type,
                    sentAt: row.createdAt,
                    explicitAudience: parsed?.audience || null,
                    recipients: new Set(),
                    readCount: 0,
                    roles: [],
                });
            }

            const item = groups.get(key);
            item.recipients.add(row.userId);
            item.roles.push(row.user?.role || 'STUDENT');
            if (row.isRead) item.readCount += 1;
        });

        const history = Array.from(groups.values())
            .map((item) => ({
                id: item.id,
                title: item.title,
                content: item.content,
                type: item.type,
                sentAt: item.sentAt,
                audience: item.explicitAudience || deriveAudience(item.roles),
                readCount: item.readCount,
                totalAudience: item.recipients.size,
            }))
            .sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt))
            .slice(0, 100);

        return res.json({
            success: true,
            data: history,
        });
    } catch (error) {
        next(error);
    }
};

const buildAudienceWhere = (audience) => {
    if (audience === AUDIENCE.ALL_USERS) return { isActive: true };
    if (audience === AUDIENCE.ALL_STUDENTS) return { isActive: true, role: 'STUDENT' };
    if (audience === AUDIENCE.ALL_LECTURERS) return { isActive: true, role: 'LECTURER' };
    if (audience === AUDIENCE.ALL_ADMINS) return { isActive: true, role: 'ADMIN' };
    return null;
};

const resolveSemesterStudentIds = async (semesterId) => {
    const [enrollments, registrations] = await Promise.all([
        prisma.studentProjectEnrollment.findMany({
            where: {
                semesterId,
                status: 'ACTIVE',
                student: { isActive: true },
            },
            select: { studentId: true },
        }),
        prisma.topicRegistration.findMany({
            where: {
                semesterId,
                status: { not: 'REJECTED' },
                student: { isActive: true },
            },
            select: { studentId: true },
        }),
    ]);

    const ids = new Set();
    for (const row of enrollments) {
        if (row?.studentId) ids.add(row.studentId);
    }
    for (const row of registrations) {
        if (row?.studentId) ids.add(row.studentId);
    }
    return Array.from(ids);
};

const resolveSemesterLecturerIds = async (semesterId) => {
    const assignments = await prisma.lecturerProjectAssignment.findMany({
        where: {
            semesterId,
            status: 'ACTIVE',
            lecturer: { isActive: true },
        },
        select: { lecturerId: true },
    });

    return Array.from(new Set(assignments.map((row) => row.lecturerId).filter(Boolean)));
};

const resolveBroadcastRecipients = async ({
    audience,
    targetAudience,
    councilId,
    semesterId,
    department,
    major,
    targetUserIds,
}) => {
    const resolvedAudience = targetAudience || audience;

    if (!resolvedAudience || !Object.values(AUDIENCE).includes(resolvedAudience)) {
        return {
            errorStatus: 400,
            errorMessage: 'Đối tượng nhận thông báo (targetAudience) không hợp lệ.',
            detail: 'Audience không hợp lệ.',
        };
    }

    let recipientIds = [];

    if (resolvedAudience === AUDIENCE.SPECIFIC_COUNCIL) {
        const parsedCouncilId = parseInt(councilId, 10);
        if (!Number.isInteger(parsedCouncilId) || parsedCouncilId <= 0) {
            return {
                errorStatus: 400,
                errorMessage: 'Vui lòng chọn hội đồng khi gửi theo SPECIFIC_COUNCIL.',
            };
        }

        const council = await prisma.council.findUnique({
            where: { id: parsedCouncilId },
            include: {
                members: {
                    select: {
                        lecturerId: true,
                    },
                },
            },
        });

        if (!council) {
            return {
                errorStatus: 404,
                errorMessage: 'Không tìm thấy hội đồng.',
            };
        }

        recipientIds = Array.from(new Set(council.members.map((member) => member.lecturerId).filter(Boolean)));
    } else if (
        resolvedAudience === AUDIENCE.SEMESTER_STUDENTS
        || resolvedAudience === AUDIENCE.SEMESTER_LECTURERS
        || resolvedAudience === AUDIENCE.SEMESTER_ALL
    ) {
        const parsedSemesterId = parseInt(semesterId, 10);
        if (!Number.isInteger(parsedSemesterId) || parsedSemesterId <= 0) {
            return {
                errorStatus: 400,
                errorMessage: `Vui lòng chọn học kỳ (semesterId) khi gửi theo ${resolvedAudience}.`,
            };
        }

        if (resolvedAudience === AUDIENCE.SEMESTER_STUDENTS) {
            recipientIds = await resolveSemesterStudentIds(parsedSemesterId);
        } else if (resolvedAudience === AUDIENCE.SEMESTER_LECTURERS) {
            recipientIds = await resolveSemesterLecturerIds(parsedSemesterId);
        } else {
            const [studentIds, lecturerIds] = await Promise.all([
                resolveSemesterStudentIds(parsedSemesterId),
                resolveSemesterLecturerIds(parsedSemesterId),
            ]);
            recipientIds = Array.from(new Set([...studentIds, ...lecturerIds]));
        }
    } else if (resolvedAudience === AUDIENCE.DEPARTMENT_LECTURERS) {
        const trimmedDepartment = typeof department === 'string' ? department.trim() : '';
        if (!trimmedDepartment) {
            return {
                errorStatus: 400,
                errorMessage: 'Vui lòng chọn khoa/bộ môn (department) khi gửi theo DEPARTMENT_LECTURERS.',
            };
        }

        const lecturers = await prisma.user.findMany({
            where: {
                role: 'LECTURER',
                isActive: true,
                department: trimmedDepartment,
            },
            select: { id: true },
        });
        recipientIds = lecturers.map((item) => item.id);
    } else if (resolvedAudience === AUDIENCE.MAJOR_STUDENTS) {
        const trimmedMajor = typeof major === 'string' ? major.trim() : '';
        if (!trimmedMajor) {
            return {
                errorStatus: 400,
                errorMessage: 'Vui lòng chọn chuyên ngành (major) khi gửi theo MAJOR_STUDENTS.',
            };
        }

        const students = await prisma.user.findMany({
            where: {
                role: 'STUDENT',
                isActive: true,
                studentProfile: {
                    major: trimmedMajor,
                },
            },
            select: { id: true },
        });
        recipientIds = students.map((item) => item.id);
    } else if (resolvedAudience === AUDIENCE.SPECIFIC_USERS) {
        const parsedIds = Array.isArray(targetUserIds)
            ? Array.from(new Set(targetUserIds.map((id) => parseInt(id, 10)).filter((id) => Number.isInteger(id) && id > 0)))
            : [];
        if (parsedIds.length === 0) {
            return {
                errorStatus: 400,
                errorMessage: 'Vui lòng chọn ít nhất một người nhận (targetUserIds) khi gửi theo SPECIFIC_USERS.',
            };
        }

        const users = await prisma.user.findMany({
            where: {
                isActive: true,
                id: { in: parsedIds },
            },
            select: { id: true },
        });
        recipientIds = users.map((item) => item.id);
    } else {
        const where = buildAudienceWhere(resolvedAudience);
        const recipients = await prisma.user.findMany({
            where,
            select: { id: true },
        });
        recipientIds = recipients.map((item) => item.id);
    }

    return {
        resolvedAudience,
        recipientIds: Array.from(new Set(recipientIds.filter(Boolean))),
    };
};

const previewBroadcastAudience = async (req, res, next) => {
    try {
        const resolution = await resolveBroadcastRecipients(req.body || {});
        if (resolution.errorStatus) {
            return res.status(resolution.errorStatus).json({
                success: false,
                message: resolution.errorMessage,
                ...(resolution.detail ? { detail: resolution.detail } : {}),
            });
        }

        const sampleIds = resolution.recipientIds.slice(0, 5);
        const sampleUsers = sampleIds.length > 0
            ? await prisma.user.findMany({
                where: { id: { in: sampleIds } },
                select: { id: true, fullName: true, code: true, role: true },
            })
            : [];

        return res.json({
            success: true,
            data: {
                audience: resolution.resolvedAudience,
                recipientCount: resolution.recipientIds.length,
                sampleUsers,
            },
        });
    } catch (error) {
        next(error);
    }
};

const sendBroadcastNotification = async (req, res, next) => {
    try {
        const {
            title,
            content,
            audience,
            targetAudience,
            type,
            councilId,
            semesterId,
            department,
            major,
            targetUserIds,
            referenceUrl,
        } = req.body || {};

        const resolvedAudience = targetAudience || audience;

        if (!title || !content || !resolvedAudience) {
            return res.status(400).json({
                success: false,
                message: 'Thiếu thông tin bắt buộc: title, content, targetAudience.',
            });
        }

        const resolvedType = type || 'SYSTEM';
        if (!VALID_NOTIFICATION_TYPES.includes(resolvedType)) {
            return res.status(400).json({
                success: false,
                message: 'Loại thông báo (type) không hợp lệ.',
            });
        }

        const resolution = await resolveBroadcastRecipients({
            audience,
            targetAudience,
            councilId,
            semesterId,
            department,
            major,
            targetUserIds,
        });
        if (resolution.errorStatus) {
            return res.status(resolution.errorStatus).json({
                success: false,
                message: resolution.errorMessage,
                ...(resolution.detail ? { detail: resolution.detail } : {}),
            });
        }

        const uniqueRecipientIds = resolution.recipientIds;

        if (!uniqueRecipientIds.length) {
            return res.status(400).json({
                success: false,
                message: 'Không có người nhận phù hợp cho thông báo này.',
            });
        }

        const now = new Date();
        const batchId = `${now.getTime()}-${crypto.randomBytes(3).toString('hex')}`;
        await safeNotifyMany(
            uniqueRecipientIds.map((userId) => ({
                userId,
                title: String(title).trim(),
                content: String(content).trim(),
                type: resolvedType,
                dedupeKey: `broadcast:${batchId}:${resolvedAudience}:u:${userId}`,
                ...(referenceUrl !== undefined ? { referenceUrl } : {}),
            })),
            'sendBroadcastNotification',
        );

        return res.status(201).json({
            success: true,
            message: 'Đã gửi thông báo thành công.',
            data: {
                sentCount: uniqueRecipientIds.length,
                targetAudience: resolvedAudience,
                audience: resolvedAudience,
                type: resolvedType,
                sentAt: now,
            },
        });
    } catch (error) {
        next(error);
    }
};

const getNotificationTemplates = async (_req, res, next) => {
    try {
        const templates = notificationTemplateService.listTemplates();
        return res.json({
            success: true,
            data: templates,
        });
    } catch (error) {
        next(error);
    }
};

const updateNotificationTemplate = async (req, res, next) => {
    try {
        const templateKey = req.params.key;
        const updated = notificationTemplateService.updateTemplate(templateKey, req.body);

        if (!updated) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy template thông báo.',
            });
        }

        return res.json({
            success: true,
            message: 'Đã cập nhật template thông báo.',
            data: updated,
        });
    } catch (error) {
        next(error);
    }
};

const sendLecturerBroadcast = async (req, res, next) => {
    try {
        if (req.user?.role !== 'LECTURER') {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Chỉ giảng viên mới có quyền sử dụng tính năng phát thông báo này',
            });
        }

        const { subject, content } = req.body || {};

        if (!content || typeof content !== 'string' || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Nội dung thông báo không được để trống',
            });
        }

        let activeSemester = null;
        try {
            const now = new Date();
            activeSemester = await prisma.semester.findFirst({
                where: {
                    OR: [
                        { status: { in: ['ONGOING', 'REGISTRATION', 'DEFENSE'] } },
                        {
                            startDate: { lte: now },
                            endDate: { gte: now },
                        },
                    ],
                },
                orderBy: { startDate: 'desc' },
            });
        } catch (_) {
            try {
                activeSemester = await prisma.semester.findFirst({
                    where: {
                        status: { in: ['ONGOING', 'REGISTRATION', 'DEFENSE'] },
                    },
                    orderBy: { startDate: 'desc' },
                });
            } catch (_) {}
        }

        if (!activeSemester) {
            try {
                activeSemester = await prisma.semester.findFirst({
                    orderBy: { id: 'desc' },
                });
            } catch (_) {}
        }

        const NON_SUPERVISED_STATUSES = [
            'PENDING',
            'DROPPED',
            'WITHDRAWN',
            'REJECTED',
            'TERMINATED_BM01',
            'TERMINATED_BM02',
            'TERMINATED_BM04',
            'TERMINATED_FAILED_PROGRESS',
            'AUTO_TERMINATED',
            'DEFENSE_FAILED',
        ];

        const activeRegistrations = await prisma.topicRegistration.findMany({
            where: {
                topic: { mentorId: req.user.id },
                ...(activeSemester ? { semesterId: activeSemester.id } : {}),
                assignmentStatus: 'ACTIVE',
                status: { notIn: NON_SUPERVISED_STATUSES },
            },
            select: { studentId: true, student: { select: { fullName: true } } },
        });

        const studentIds = [...new Set(activeRegistrations.map((r) => r.studentId).filter(Boolean))];

        if (studentIds.length === 0) {
            return res.status(400).json({
                success: false,
                error: 'NO_ACTIVE_STUDENTS',
                code: 'NO_ACTIVE_STUDENTS',
                message: 'Bạn hiện không có sinh viên nào đang hướng dẫn trong học kỳ này',
            });
        }

        const title = (subject || '').trim() || 'Thông báo từ Giảng viên hướng dẫn';
        const trimmedContent = content.trim();
        const lecBatchId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

        await safeNotifyMany(
            studentIds.map((studentId) => ({
                userId: studentId,
                title,
                content: trimmedContent,
                type: 'SYSTEM',
                referenceUrl: '/student/notifications',
                dedupeKey: `lecturer-broadcast:${lecBatchId}:u:${studentId}`,
            })),
            'sendLecturerBroadcast',
        );

        return res.status(200).json({
            success: true,
            message: `Đã gửi thông báo đến ${studentIds.length} sinh viên đang hướng dẫn!`,
            sentCount: studentIds.length,
            data: {
                sentCount: studentIds.length,
                recipientStudentIds: studentIds,
            },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getMyNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteMyNotification,
    getNotificationHistory,
    previewBroadcastAudience,
    sendBroadcastNotification,
    sendLecturerBroadcast,
    getNotificationTemplates,
    updateNotificationTemplate,
};

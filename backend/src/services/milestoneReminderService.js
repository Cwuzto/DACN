const prisma = require('../config/database');
const { auditLog } = require('./auditLogService');
const { safeNotifyMany } = require('./notificationService');
const { resolveSecretarySemester } = require('./secretaryDashboardService');
const { normalizeLecturerDepartment, resolveDepartmentForMajor } = require('../constants/academicUnits');

const COOLDOWN_MINUTES = 10;
const COOLDOWN_MS = COOLDOWN_MINUTES * 60 * 1000;
const MAX_CUSTOM_MESSAGE_LENGTH = 500;
const SAMPLE_RECIPIENTS_LIMIT = 5;
const inFlightReminderLocks = new Map();

const filterRecipientsByActorDepartment = async (recipients, { actorUser, db }) => {
    if (!actorUser || !Array.isArray(recipients) || recipients.length === 0) return recipients;
    const groupCodes = Array.isArray(actorUser.permissionGroupCodes)
        ? actorUser.permissionGroupCodes
        : (actorUser.permissionGroups || []).map((g) => g?.permissionGroup?.code || g?.code).filter(Boolean);
    const isGlobalRole = groupCodes.includes('THU_KY') || groupCodes.includes('QUAN_TRI_VIEN') || actorUser.role === 'ADMIN';
    if (isGlobalRole) return recipients;
    const actorDept = normalizeLecturerDepartment(actorUser.department);
    if (!actorDept || typeof db?.user?.findMany !== 'function') return recipients;

    const ids = recipients.map((r) => r.id).filter(Boolean);
    if (ids.length === 0) return [];
    const users = await db.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, department: true, studentProfile: { select: { major: true } } },
    });
    if (!Array.isArray(users) || users.length === 0) {
        return recipients;
    }
    const allowedIds = new Set(
        users
            .filter((u) => {
                const uDept = resolveDepartmentForMajor(u.studentProfile?.major) || normalizeLecturerDepartment(u.department);
                return uDept === actorDept;
            })
            .map((u) => u.id)
    );
    return recipients.filter((r) => allowedIds.has(r.id));
};

const INACTIVE_REGISTRATION_STATUSES = [
    'REJECTED',
    'DROPPED',
    'WITHDRAWN',
    'AUTO_TERMINATED',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_BM04',
    'BM02_REJECTED',
];

const COUNCIL_ROLE_LABELS = Object.freeze({
    CHAIRMAN: 'Chủ tịch',
    SECRETARY: 'Thư ký',
    REVIEWER: 'Phản biện',
    MEMBER: 'Ủy viên',
});

const MILESTONE_TYPES = Object.freeze({
    NO_TOPIC_SELECTED: {
        milestoneType: 'NO_TOPIC_SELECTED',
        label: 'Chưa chọn/đăng ký đề tài',
        description: 'Sinh viên đã được gán vào đợt đồ án nhưng chưa có đăng ký đề tài đang hoạt động.',
        recipientRole: 'STUDENT',
        notificationTitle: 'Nhắc đăng ký đề tài đồ án/khóa luận',
        defaultContent: (semester) =>
            `Bạn đã được gán tham gia đợt đồ án (${semester.name || semester.code}) nhưng chưa có đề tài đang hoạt động. Vui lòng truy cập hệ thống để chọn hoặc đề xuất đề tài đúng hạn.`,
        referenceUrl: '/student/topics',
    },
    BM01_MISSING: {
        milestoneType: 'BM01_MISSING',
        label: 'Chưa nộp hoặc cần sửa đề cương BM01',
        description: 'Sinh viên đã được duyệt đề tài nhưng chưa nộp đề cương BM01 hoặc cần chỉnh sửa, nộp lại.',
        recipientRole: 'STUDENT',
        notificationTitle: 'Nhắc nộp/hoàn thiện đề cương BM01',
        defaultContent: (semester) =>
            `Đề cương BM01 của bạn trong đợt đồ án (${semester.name || semester.code}) hiện chưa được nộp hoặc đang yêu cầu chỉnh sửa. Vui lòng kiểm tra và hoàn tất nộp đúng hạn.`,
        referenceUrl: '/student/submissions',
    },
    BM02_UNSUBMITTED: {
        milestoneType: 'BM02_UNSUBMITTED',
        label: 'Chưa hoàn tất nộp đơn đăng ký đề tài BM02',
        description: 'Sinh viên đã đạt đề cương BM01 nhưng chưa nộp BM02 hoặc BM02 đang yêu cầu chỉnh sửa.',
        recipientRole: 'STUDENT',
        notificationTitle: 'Nhắc nộp/hoàn thiện biểu mẫu BM02',
        defaultContent: (semester) =>
            `Đơn đăng ký đề tài BM02 của bạn trong đợt đồ án (${semester.name || semester.code}) hiện chưa hoàn tất nộp hoặc cần chỉnh sửa. Vui lòng kiểm tra và nộp lại đúng thời hạn quy định.`,
        referenceUrl: '/student/submissions',
    },
    MENTOR_PENDING_BM02_BM04: {
        milestoneType: 'MENTOR_PENDING_BM02_BM04',
        label: 'GVHD còn hồ sơ BM02/BM04 chờ xử lý',
        description: 'Giảng viên hướng dẫn có sinh viên đang chờ ký/duyệt BM02 hoặc chưa hoàn thành/khóa phiếu nhận xét BM04.',
        recipientRole: 'LECTURER',
        notificationTitle: 'Nhắc xử lý hồ sơ BM02/BM04 của sinh viên hướng dẫn',
        defaultContent: (semester) =>
            `Trong đợt đồ án (${semester.name || semester.code}), thầy/cô hiện còn sinh viên hướng dẫn đang chờ duyệt/ký BM02 hoặc chưa hoàn tất khóa phiếu đánh giá BM04. Kính đề nghị thầy/cô kiểm tra và xử lý đúng tiến độ.`,
        referenceUrl: '/lecturer/mentored-students',
    },
    COUNCIL_SCORE_UNLOCKED: {
        milestoneType: 'COUNCIL_SCORE_UNLOCKED',
        label: 'Hội đồng bảo vệ chưa khóa sổ điểm',
        description: 'Chủ tịch và Thư ký các hội đồng bảo vệ có sinh viên dự bảo vệ nhưng chưa khóa sổ điểm.',
        recipientRole: 'LECTURER',
        notificationTitle: 'Nhắc hoàn tất và khóa sổ điểm hội đồng bảo vệ',
        defaultContent: (semester) =>
            `Hội đồng bảo vệ trong đợt đồ án (${semester.name || semester.code}) hiện chưa khóa sổ điểm. Kính đề nghị Chủ tịch và Thư ký hội đồng rà soát điểm và thực hiện khóa sổ điểm đúng thời hạn.`,
        referenceUrl: '/lecturer/councils',
    },
});

const VALID_MILESTONE_TYPES = Object.keys(MILESTONE_TYPES);

const createHttpError = (status, code, message) => {
    const error = new Error(message);
    error.status = status;
    error.code = code;
    return error;
};

const collectNoTopicSelectedRecipients = async (semesterId, db) => {
    const [enrollments, activeRegistrations] = await Promise.all([
        db.studentProjectEnrollment.findMany({
            where: {
                semesterId,
                status: 'ACTIVE',
                student: { isActive: true },
            },
            select: {
                studentId: true,
                student: { select: { id: true, fullName: true, code: true } },
                projectCatalog: { select: { code: true, name: true } },
            },
            orderBy: { studentId: 'asc' },
        }),
        db.topicRegistration.findMany({
            where: {
                semesterId,
                status: { notIn: INACTIVE_REGISTRATION_STATUSES },
            },
            select: { studentId: true },
        }),
    ]);

    const activeStudentIds = new Set((activeRegistrations || []).map((r) => r.studentId));
    const recipientMap = new Map();

    for (const enrollment of enrollments || []) {
        const student = enrollment.student;
        if (!student?.id || activeStudentIds.has(student.id)) continue;
        if (!recipientMap.has(student.id)) {
            const catalogLabel = enrollment.projectCatalog?.name || enrollment.projectCatalog?.code || 'Đợt đồ án';
            recipientMap.set(student.id, {
                id: student.id,
                fullName: student.fullName,
                code: student.code || null,
                detail: `Đã gán môn (${catalogLabel}), chưa có đề tài hoạt động`,
            });
        }
    }

    return Array.from(recipientMap.values());
};

const collectBm01MissingRecipients = async (semesterId, db) => {
    const registrations = await db.topicRegistration.findMany({
        where: {
            semesterId,
            student: { isActive: true },
            status: { in: ['APPROVED', 'BM01_NEEDS_REVISION'] },
        },
        select: {
            status: true,
            student: { select: { id: true, fullName: true, code: true } },
            topic: { select: { title: true } },
        },
        orderBy: { studentId: 'asc' },
    });

    const recipientMap = new Map();
    for (const reg of registrations || []) {
        const student = reg.student;
        if (!student?.id || recipientMap.has(student.id)) continue;
        const reason = reg.status === 'BM01_NEEDS_REVISION'
            ? 'Đề cương BM01 cần chỉnh sửa'
            : 'Chưa nộp đề cương BM01';
        recipientMap.set(student.id, {
            id: student.id,
            fullName: student.fullName,
            code: student.code || null,
            detail: reg.topic?.title ? `${reason} (${reg.topic.title})` : reason,
        });
    }

    return Array.from(recipientMap.values());
};

const collectBm02UnsubmittedRecipients = async (semesterId, db) => {
    const registrations = await db.topicRegistration.findMany({
        where: {
            semesterId,
            student: { isActive: true },
            status: { notIn: INACTIVE_REGISTRATION_STATUSES },
            OR: [
                {
                    status: {
                        in: ['BM01_PASSED', 'BM02_OPEN', 'BM02_NEEDS_REVISION', 'BM02_REVISION_REQUIRED'],
                    },
                },
                {
                    status: { in: ['BM02_SUBMITTED', 'BM02_RESUBMITTED'] },
                    currentBM02Submission: { outcome: 'REVISION_REQUIRED' },
                },
            ],
        },
        select: {
            status: true,
            currentBM02Submission: { select: { outcome: true } },
            student: { select: { id: true, fullName: true, code: true } },
            topic: { select: { title: true } },
        },
        orderBy: { studentId: 'asc' },
    });

    const recipientMap = new Map();
    for (const reg of registrations || []) {
        const student = reg.student;
        if (!student?.id || recipientMap.has(student.id)) continue;
        const needsRevision =
            reg.status === 'BM02_NEEDS_REVISION' ||
            reg.status === 'BM02_REVISION_REQUIRED' ||
            reg.currentBM02Submission?.outcome === 'REVISION_REQUIRED';
        const reason = needsRevision
            ? 'BM02 cần chỉnh sửa và nộp lại'
            : 'Chưa nộp đơn đăng ký đề tài BM02';
        recipientMap.set(student.id, {
            id: student.id,
            fullName: student.fullName,
            code: student.code || null,
            detail: reg.topic?.title ? `${reason} (${reg.topic.title})` : reason,
        });
    }

    return Array.from(recipientMap.values());
};

const collectMentorPendingBm02Bm04Recipients = async (semesterId, db) => {
    const [pendingBm02Regs, pendingBm04Regs] = await Promise.all([
        db.topicRegistration.findMany({
            where: {
                semesterId,
                status: { in: ['BM02_SUBMITTED', 'BM02_RESUBMITTED'] },
                currentBM02Submission: {
                    outcome: 'PENDING_REVIEW',
                    advisorSignatureEventId: null,
                },
                topic: { mentor: { isActive: true } },
            },
            select: {
                topic: {
                    select: {
                        mentor: { select: { id: true, fullName: true, code: true } },
                    },
                },
            },
        }),
        db.topicRegistration.findMany({
            where: {
                semesterId,
                status: { notIn: INACTIVE_REGISTRATION_STATUSES },
                topic: { mentor: { isActive: true } },
                OR: [
                    {
                        status: { in: ['BM03_PASSED', 'BM04_REVIEW'] },
                        bm04Evaluation: null,
                    },
                    {
                        bm04Evaluation: {
                            OR: [{ isLocked: false }, { status: 'DRAFT' }],
                        },
                    },
                ],
            },
            select: {
                topic: {
                    select: {
                        mentor: { select: { id: true, fullName: true, code: true } },
                    },
                },
            },
        }),
    ]);

    const mentorMap = new Map();
    const ensureMentor = (mentor) => {
        if (!mentor?.id) return null;
        if (!mentorMap.has(mentor.id)) {
            mentorMap.set(mentor.id, {
                id: mentor.id,
                fullName: mentor.fullName,
                code: mentor.code || null,
                pendingBm02: 0,
                pendingBm04: 0,
            });
        }
        return mentorMap.get(mentor.id);
    };

    for (const reg of pendingBm02Regs || []) {
        const entry = ensureMentor(reg.topic?.mentor);
        if (entry) entry.pendingBm02 += 1;
    }
    for (const reg of pendingBm04Regs || []) {
        const entry = ensureMentor(reg.topic?.mentor);
        if (entry) entry.pendingBm04 += 1;
    }

    return Array.from(mentorMap.values()).map((entry) => {
        const parts = [];
        if (entry.pendingBm02 > 0) parts.push(`${entry.pendingBm02} SV chờ ký/duyệt BM02`);
        if (entry.pendingBm04 > 0) parts.push(`${entry.pendingBm04} SV chưa khóa BM04`);
        return {
            id: entry.id,
            fullName: entry.fullName,
            code: entry.code,
            detail: parts.join(', '),
        };
    });
};

const collectCouncilScoreUnlockedRecipients = async (semesterId, db) => {
    const councils = await db.council.findMany({
        where: {
            semesterId,
            councilType: 'DEFENSE_COUNCIL',
            scoreBookLocked: false,
            isActive: true,
            deletedAt: null,
            defenseRegistrations: {
                some: {
                    status: { notIn: INACTIVE_REGISTRATION_STATUSES },
                },
            },
        },
        select: {
            id: true,
            name: true,
            members: {
                where: {
                    isActive: true,
                    roleInCouncil: { in: ['CHAIRMAN', 'SECRETARY'] },
                    lecturer: { isActive: true },
                },
                select: {
                    roleInCouncil: true,
                    lecturer: { select: { id: true, fullName: true, code: true } },
                },
            },
        },
        orderBy: { id: 'asc' },
    });

    const recipientMap = new Map();
    for (const council of councils || []) {
        for (const member of council.members || []) {
            const lecturer = member.lecturer;
            if (!lecturer?.id) continue;
            const roleLabel = COUNCIL_ROLE_LABELS[member.roleInCouncil] || member.roleInCouncil;
            const councilLabel = `${council.name} (${roleLabel})`;

            if (!recipientMap.has(lecturer.id)) {
                recipientMap.set(lecturer.id, {
                    id: lecturer.id,
                    fullName: lecturer.fullName,
                    code: lecturer.code || null,
                    councils: [councilLabel],
                });
            } else {
                const existing = recipientMap.get(lecturer.id);
                if (!existing.councils.includes(councilLabel)) {
                    existing.councils.push(councilLabel);
                }
            }
        }
    }

    return Array.from(recipientMap.values()).map((entry) => ({
        id: entry.id,
        fullName: entry.fullName,
        code: entry.code,
        detail: entry.councils.join('; '),
    }));
};

const collectRecipientsByMilestone = async (semesterId, milestoneType, db) => {
    switch (milestoneType) {
        case 'NO_TOPIC_SELECTED':
            return collectNoTopicSelectedRecipients(semesterId, db);
        case 'BM01_MISSING':
            return collectBm01MissingRecipients(semesterId, db);
        case 'BM02_UNSUBMITTED':
            return collectBm02UnsubmittedRecipients(semesterId, db);
        case 'MENTOR_PENDING_BM02_BM04':
            return collectMentorPendingBm02Bm04Recipients(semesterId, db);
        case 'COUNCIL_SCORE_UNLOCKED':
            return collectCouncilScoreUnlockedRecipients(semesterId, db);
        default:
            return [];
    }
};

const getMilestoneReminderPreview = async ({ semesterId, actorUser = null, db = prisma } = {}) => {
    const semester = await resolveSecretarySemester(semesterId, db);
    if (!semester) {
        return {
            semesterId: null,
            milestones: VALID_MILESTONE_TYPES.map((type) => {
                const meta = MILESTONE_TYPES[type];
                return {
                    milestoneType: meta.milestoneType,
                    label: meta.label,
                    description: meta.description,
                    recipientRole: meta.recipientRole,
                    recipientCount: 0,
                    sampleRecipients: [],
                    lastRemindedAt: null,
                };
            }),
        };
    }

    const semId = semester.id;
    const [
        noTopicRecipients,
        bm01Recipients,
        bm02Recipients,
        mentorRecipients,
        councilRecipients,
        recentAuditLogs,
    ] = await Promise.all([
        collectNoTopicSelectedRecipients(semId, db),
        collectBm01MissingRecipients(semId, db),
        collectBm02UnsubmittedRecipients(semId, db),
        collectMentorPendingBm02Bm04Recipients(semId, db),
        collectCouncilScoreUnlockedRecipients(semId, db),
        db.auditLog.findMany({
            where: {
                action: 'MILESTONE_BULK_REMIND',
                entityType: 'Semester',
                entityId: String(semId),
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: { createdAt: true, details: true },
        }),
    ]);

    const lastRemindedMap = new Map();
    for (const log of recentAuditLogs || []) {
        const mType = log?.details && typeof log.details === 'object' ? log.details.milestoneType : null;
        if (mType && !lastRemindedMap.has(mType)) {
            lastRemindedMap.set(mType, log.createdAt ? log.createdAt.toISOString() : null);
        }
    }

    const recipientsByType = {
        NO_TOPIC_SELECTED: await filterRecipientsByActorDepartment(noTopicRecipients, { actorUser, db }),
        BM01_MISSING: await filterRecipientsByActorDepartment(bm01Recipients, { actorUser, db }),
        BM02_UNSUBMITTED: await filterRecipientsByActorDepartment(bm02Recipients, { actorUser, db }),
        MENTOR_PENDING_BM02_BM04: await filterRecipientsByActorDepartment(mentorRecipients, { actorUser, db }),
        COUNCIL_SCORE_UNLOCKED: await filterRecipientsByActorDepartment(councilRecipients, { actorUser, db }),
    };

    return {
        semesterId: semId,
        semester: {
            id: semester.id,
            code: semester.code,
            name: semester.name,
            status: semester.status,
        },
        milestones: VALID_MILESTONE_TYPES.map((type) => {
            const meta = MILESTONE_TYPES[type];
            const list = recipientsByType[type] || [];
            return {
                milestoneType: meta.milestoneType,
                label: meta.label,
                description: meta.description,
                recipientRole: meta.recipientRole,
                recipientCount: list.length,
                sampleRecipients: list.slice(0, SAMPLE_RECIPIENTS_LIMIT),
                lastRemindedAt: lastRemindedMap.get(type) || null,
            };
        }),
    };
};

const sendMilestoneBulkReminder = async ({
    semesterId,
    milestoneType,
    customMessage,
    actorId,
    actorUser = null,
    ipAddress = null,
    db = prisma,
} = {}) => {
    const normalizedType = typeof milestoneType === 'string' ? milestoneType.trim() : '';
    const meta = MILESTONE_TYPES[normalizedType];
    if (!meta) {
        throw createHttpError(
            400,
            'INVALID_MILESTONE_TYPE',
            `milestoneType không hợp lệ. Chỉ chấp nhận: ${VALID_MILESTONE_TYPES.join(', ')}.`,
        );
    }

    let trimmedCustom = '';
    if (customMessage !== undefined && customMessage !== null) {
        trimmedCustom = String(customMessage).trim();
        if (trimmedCustom.length > MAX_CUSTOM_MESSAGE_LENGTH) {
            throw createHttpError(
                400,
                'CUSTOM_MESSAGE_TOO_LONG',
                `Nội dung nhắc nhở không được vượt quá ${MAX_CUSTOM_MESSAGE_LENGTH} ký tự.`,
            );
        }
    }

    const semester = await resolveSecretarySemester(semesterId, db);
    if (!semester) {
        throw createHttpError(404, 'SEMESTER_NOT_FOUND', 'Không tìm thấy học kỳ để gửi nhắc nộp.');
    }

    const lockKey = `${semester.id}:${normalizedType}`;
    if (inFlightReminderLocks.has(lockKey)) {
        throw createHttpError(
            429,
            'MILESTONE_REMINDER_COOLDOWN',
            `Mốc "${meta.label}" đang được xử lý gửi nhắc. Vui lòng thử lại sau ít phút.`,
        );
    }

    inFlightReminderLocks.set(lockKey, Date.now());
    try {
        const cooldownCutoff = new Date(Date.now() - COOLDOWN_MS);
        const recentLog = await db.auditLog.findFirst({
            where: {
                action: 'MILESTONE_BULK_REMIND',
                entityType: 'Semester',
                entityId: String(semester.id),
                createdAt: { gte: cooldownCutoff },
                details: {
                    path: ['milestoneType'],
                    equals: normalizedType,
                },
            },
            orderBy: { createdAt: 'desc' },
            select: { id: true, createdAt: true },
        });

        if (recentLog) {
            const elapsedMs = Date.now() - new Date(recentLog.createdAt).getTime();
            const remainingMinutes = Math.max(1, Math.ceil((COOLDOWN_MS - elapsedMs) / 60000));
            throw createHttpError(
                429,
                'MILESTONE_REMINDER_COOLDOWN',
                `Mốc "${meta.label}" vừa được gửi nhắc gần đây. Vui lòng thử lại sau khoảng ${remainingMinutes} phút.`,
            );
        }

        const rawRecipients = await collectRecipientsByMilestone(semester.id, normalizedType, db);
        const recipients = await filterRecipientsByActorDepartment(rawRecipients, { actorUser, db });
        const dedupedRecipients = [];
        const seenIds = new Set();
        for (const r of recipients) {
            if (!r?.id || seenIds.has(r.id)) continue;
            seenIds.add(r.id);
            dedupedRecipients.push(r);
        }

        if (dedupedRecipients.length === 0) {
            return {
                semesterId: semester.id,
                milestoneType: normalizedType,
                remindedCount: 0,
                message: 'Không có đối tượng nào cần nhắc cho mốc này.',
            };
        }

        const content = trimmedCustom || meta.defaultContent(semester);
        const notifications = dedupedRecipients.map((recipient) => ({
            userId: recipient.id,
            title: meta.notificationTitle,
            content,
            type: 'TASK_REMINDER',
            referenceUrl: meta.referenceUrl,
        }));

        await safeNotifyMany(notifications, `milestoneBulkRemind:${normalizedType}`);

        const targetUserIds = dedupedRecipients.map((r) => r.id);
        await auditLog(
            actorId,
            'MILESTONE_BULK_REMIND',
            'Semester',
            semester.id,
            {
                semesterId: semester.id,
                milestoneType: normalizedType,
                remindedCount: dedupedRecipients.length,
                targetUserIds,
            },
            ipAddress || null,
        );

        return {
            semesterId: semester.id,
            milestoneType: normalizedType,
            remindedCount: dedupedRecipients.length,
            targetUserIds,
            message: `Đã gửi thông báo nhắc mốc "${meta.label}" tới ${dedupedRecipients.length} người nhận.`,
        };
    } finally {
        inFlightReminderLocks.delete(lockKey);
    }
};

module.exports = {
    MILESTONE_TYPES,
    VALID_MILESTONE_TYPES,
    COOLDOWN_MINUTES,
    getMilestoneReminderPreview,
    sendMilestoneBulkReminder,
};

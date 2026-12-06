const prisma = require('../config/database');
const { safeNotify } = require('../services/notificationService');
const notificationTemplateService = require('../services/notificationTemplateService');

const NOT_COMPLETED_STATUSES = ['OPEN', 'IN_PROGRESS', 'REVISION', 'OVERDUE'];
const BM01_INITIAL_TASK_TYPES = ['BM01', 'BM01_INITIAL_SUBMISSION'];
const BM01_INITIAL_TASK_TYPE_SET = new Set(BM01_INITIAL_TASK_TYPES);
const ACTIVE_REGISTRATION_STATUSES = [
    'APPROVED',
    'IN_PROGRESS',
    'SUBMITTED',
    'BM01_PASSED',
    'BM02_SUBMITTED',
    'DECISION_ISSUED',
    'IN_PROGRESS_BM03',
    'BM03_PASSED',
];

const readPositiveInt = (value, fallback) => {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const isEnabled = () => String(process.env.ENABLE_TASK_DEADLINE_JOB || 'true').toLowerCase() !== 'false';

const upcomingHours = () => readPositiveInt(process.env.TASK_UPCOMING_NOTIFY_HOURS, 24);
const intervalMs = () => readPositiveInt(process.env.TASK_DEADLINE_JOB_INTERVAL_MS, 30 * 60 * 1000);

const buildDedupeKey = (kind, taskId, seed) => `task-deadline:${kind}:${taskId}:${seed}`;

const buildMentorTaskReferenceUrl = (registrationId) => (
    registrationId ? `/lecturer/students/${registrationId}` : '/lecturer/students'
);

const renderTemplate = (text = '', vars = {}) => Object.entries(vars).reduce(
    (acc, [key, value]) => acc.replaceAll(`{${key}}`, value ?? ''),
    text,
);

const resolveTemplate = (templateKey, fallback, vars = {}) => {
    const stored = notificationTemplateService.getTemplateByKey(templateKey);
    if (stored && stored.isActive === false) {
        return null;
    }
    if (!stored) {
        return {
            title: renderTemplate(fallback.title, vars),
            content: renderTemplate(fallback.content, vars),
        };
    }

    return {
        title: renderTemplate(stored.title || fallback.title, vars),
        content: renderTemplate(stored.content || fallback.content, vars),
    };
};

const alreadyNotified = async (userId, dedupeKey) => {
    const existing = await prisma.notification.findFirst({
        where: {
            userId,
            dedupeKey,
        },
        select: { id: true },
    });
    return Boolean(existing);
};

const notifyOnce = async ({ userId, title, content, type, referenceUrl, dedupeKey }, context) => {
    if (!userId) return false;
    if (await alreadyNotified(userId, dedupeKey)) return false;
    const result = await safeNotify(
        {
            userId,
            title,
            content,
            type,
            referenceUrl,
            dedupeKey,
        },
        context,
    );
    return Boolean(result?.ok);
};

const processDeadlineNotifications = async () => {
    const now = new Date();
    const upcomingEnd = new Date(now.getTime() + upcomingHours() * 60 * 60 * 1000);
    const today = now.toISOString().slice(0, 10);

    const tasks = await prisma.task.findMany({
        where: {
            status: { in: NOT_COMPLETED_STATUSES },
            dueDate: { not: null },
            taskType: { notIn: BM01_INITIAL_TASK_TYPES },
            registration: {
                status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
        },
        include: {
            registration: {
                select: {
                    studentId: true,
                    topic: {
                        select: {
                            mentorId: true,
                        },
                    },
                },
            },
        },
    });

    const eligibleTasks = tasks.filter((task) => !BM01_INITIAL_TASK_TYPE_SET.has(task.taskType));

    let mentorUpcoming = 0;
    let studentUpcoming = 0;
    let mentorOverdue = 0;
    let studentOverdue = 0;

    for (const task of eligibleTasks) {
        const dueDate = task.dueDate ? new Date(task.dueDate) : null;
        if (!dueDate) continue;
        const mentorId = task.registration?.topic?.mentorId;
        const studentId = task.registration?.studentId;

        if (dueDate > now && dueDate <= upcomingEnd) {
            const dedupeKey = buildDedupeKey('upcoming', task.id, dueDate.toISOString());
            const vars = {
                TASK_TITLE: task.title || 'Nhiệm vụ',
                DUE_AT: dueDate.toLocaleString('vi-VN'),
            };
            const mentorMessage = resolveTemplate(
                'TASK_UPCOMING_DEADLINE',
                {
                    title: 'Nhiệm vụ sắp đến hạn',
                    content: 'Nhiệm vụ "{TASK_TITLE}" sắp đến hạn vào {DUE_AT}.',
                },
                vars,
            );
            if (mentorMessage) {
                const sent = await notifyOnce(
                    {
                        userId: mentorId,
                        title: mentorMessage.title,
                        content: mentorMessage.content,
                        type: 'TASK_REMINDER',
                        referenceUrl: buildMentorTaskReferenceUrl(task.registrationId),
                        dedupeKey,
                    },
                    'taskDeadlineUpcomingMentor',
                );
                if (sent) mentorUpcoming += 1;
            }

            const studentMessage = resolveTemplate(
                'TASK_UPCOMING_STUDENT',
                {
                    title: 'Nhiệm vụ sắp đến hạn',
                    content: 'Nhiệm vụ "{TASK_TITLE}" sắp đến hạn vào {DUE_AT}. Vui lòng hoàn thành và nộp bài đúng hạn.',
                },
                vars,
            );
            if (studentMessage) {
                const dedupeKeyStudent = buildDedupeKey('upcoming-student', task.id, dueDate.toISOString());
                const studentSent = await notifyOnce(
                    {
                        userId: studentId,
                        title: studentMessage.title,
                        content: studentMessage.content,
                        type: 'TASK_REMINDER',
                        referenceUrl: '/student/submissions',
                        dedupeKey: dedupeKeyStudent,
                    },
                    'taskDeadlineUpcomingStudent',
                );
                if (studentSent) studentUpcoming += 1;
            }
            continue;
        }

        if (dueDate <= now) {
            const vars = {
                TASK_TITLE: task.title || 'Nhiệm vụ',
                DUE_AT: dueDate.toLocaleString('vi-VN'),
            };
            const mentorMessage = resolveTemplate(
                'TASK_OVERDUE_LECTURER',
                {
                    title: 'Nhiệm vụ đã quá hạn',
                    content: 'Nhiệm vụ "{TASK_TITLE}" đã quá hạn từ {DUE_AT}.',
                },
                vars,
            );
            if (mentorMessage) {
                const dedupeKeyMentor = buildDedupeKey('overdue-mentor', task.id, today);
                const mentorSent = await notifyOnce(
                    {
                        userId: mentorId,
                        title: mentorMessage.title,
                        content: mentorMessage.content,
                        type: 'TASK_REMINDER',
                        referenceUrl: buildMentorTaskReferenceUrl(task.registrationId),
                        dedupeKey: dedupeKeyMentor,
                    },
                    'taskDeadlineOverdueMentor',
                );
                if (mentorSent) mentorOverdue += 1;
            }

            const studentMessage = resolveTemplate(
                'TASK_OVERDUE_STUDENT',
                {
                    title: 'Nhiệm vụ đã quá hạn',
                    content: 'Nhiệm vụ "{TASK_TITLE}" đã quá hạn từ {DUE_AT}. Vui lòng nộp bài sớm.',
                },
                vars,
            );
            if (studentMessage) {
                const dedupeKeyStudent = buildDedupeKey('overdue-student', task.id, today);
                const studentSent = await notifyOnce(
                    {
                        userId: studentId,
                        title: studentMessage.title,
                        content: studentMessage.content,
                        type: 'TASK_REMINDER',
                        referenceUrl: '/student/submissions',
                        dedupeKey: dedupeKeyStudent,
                    },
                    'taskDeadlineOverdueStudent',
                );
                if (studentSent) studentOverdue += 1;
            }
        }
    }

    return {
        scanned: eligibleTasks.length,
        mentorUpcoming,
        studentUpcoming,
        mentorOverdue,
        studentOverdue,
    };
};

const startTaskDeadlineNotificationScheduler = () => {
    if (!isEnabled()) {
        console.log('[jobs] Task deadline notification job is disabled via ENABLE_TASK_DEADLINE_JOB=false');
        return () => {};
    }

    const run = async () => {
        try {
            const result = await processDeadlineNotifications();
            const totalSent = result.mentorUpcoming + result.studentUpcoming + result.mentorOverdue + result.studentOverdue;
            if (totalSent > 0) {
                console.log(
                    `[jobs] Task deadline tick: scanned=${result.scanned}, mentorUpcoming=${result.mentorUpcoming}, studentUpcoming=${result.studentUpcoming}, mentorOverdue=${result.mentorOverdue}, studentOverdue=${result.studentOverdue}`,
                );
            }
        } catch (error) {
            console.error('[jobs] Task deadline scheduler failed:', error?.message || error);
        }
    };

    const initialTimer = setTimeout(run, 5000);
    const timer = setInterval(run, intervalMs());
    if (typeof timer.unref === 'function') timer.unref();

    console.log(`[jobs] Task deadline scheduler started (every ${Math.round(intervalMs() / 60000)} minutes, upcoming=${upcomingHours()}h)`);
    return () => {
        clearTimeout(initialTimer);
        clearInterval(timer);
    };
};

module.exports = {
    processDeadlineNotifications,
    startTaskDeadlineNotificationScheduler,
};

const prisma = require('../config/database');
const {
    PENDING_REMINDER_DAYS,
    AUTO_REJECT_PENDING_DAYS,
    AUTO_REJECT_REASON_STALE,
    AUTO_REJECT_REASON_DEADLINE,
} = require('../constants/registrationLimits');
const { safeNotify } = require('../services/notificationService');
const { auditLog } = require('../services/auditLogService');

const DEFAULT_INTERVAL_MINUTES = 60;
const DEDUPE_PREFIX = 'pending-registration-reminder';
const LECTURER_APPROVALS_URL = '/lecturer/approvals';

const toStartOfDay = (date) => {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
};

const getPendingCutoffDate = () => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - PENDING_REMINDER_DAYS);
    return cutoff;
};

const getAutoRejectCutoffDate = () => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - AUTO_REJECT_PENDING_DAYS);
    return cutoff;
};

const getDayKey = (date = new Date()) => {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const buildDedupeKey = (registrationId, dayKey) => `${DEDUPE_PREFIX}:${registrationId}:${dayKey}`;

const runPendingRegistrationReminderJob = async () => {
    const cutoffDate = getPendingCutoffDate();
    const dayStart = toStartOfDay(new Date());
    const dayKey = getDayKey();

    const stalePendingRegistrations = await prisma.topicRegistration.findMany({
        where: {
            status: 'PENDING',
            createdAt: { lte: cutoffDate },
        },
        include: {
            student: { select: { fullName: true, code: true } },
            topic: {
                select: {
                    id: true,
                    title: true,
                    mentorId: true,
                    semester: { select: { id: true, name: true } },
                },
            },
        },
        orderBy: { createdAt: 'asc' },
    });

    if (!stalePendingRegistrations.length) {
        return { processed: 0, sent: 0, skipped: 0 };
    }

    let sent = 0;
    let skipped = 0;

    for (const registration of stalePendingRegistrations) {
        if (!registration.topic?.mentorId) {
            skipped += 1;
            continue;
        }

        const dedupeKey = buildDedupeKey(registration.id, dayKey);
        const existingReminder = await prisma.notification.findFirst({
            where: {
                userId: registration.topic.mentorId,
                type: 'REGISTRATION',
                dedupeKey,
                createdAt: { gte: dayStart },
            },
            select: { id: true },
        });

        if (existingReminder) {
            skipped += 1;
            continue;
        }

        const pendingDays = Math.floor((Date.now() - new Date(registration.createdAt).getTime()) / (1000 * 60 * 60 * 24));

        const notifyResult = await safeNotify(
            {
                userId: registration.topic.mentorId,
                title: 'Nhắc xử lý đăng ký đề tài đang chờ duyệt',
                content: `Sinh viên ${registration.student?.fullName || 'N/A'} (${registration.student?.code || 'N/A'}) đang chờ duyệt đề tài "${registration.topic.title}" trong ${pendingDays} ngày (học kỳ: ${registration.topic?.semester?.name || 'N/A'}).`,
                type: 'REGISTRATION',
                referenceUrl: LECTURER_APPROVALS_URL,
                dedupeKey,
            },
            'pendingRegistrationReminderJob',
        );

        if (notifyResult?.ok) {
            sent += 1;
        } else {
            skipped += 1;
        }
    }

    return {
        processed: stalePendingRegistrations.length,
        sent,
        skipped,
    };
};

const runPendingRegistrationAutoRejectJob = async () => {
    const now = new Date();
    const staleCutoffDate = getAutoRejectCutoffDate();

    const pendingRegistrations = await prisma.topicRegistration.findMany({
        where: {
            status: 'PENDING',
            OR: [
                { createdAt: { lte: staleCutoffDate } },
                { topic: { semester: { registrationDeadline: { lt: now } } } },
            ],
        },
        include: {
            student: { select: { id: true, fullName: true, code: true } },
            topic: {
                select: {
                    title: true,
                    mentorId: true,
                    semester: { select: { name: true, registrationDeadline: true } },
                },
            },
        },
        orderBy: { createdAt: 'asc' },
    });

    if (!pendingRegistrations.length) {
        if (prisma.studentAdvisorAssignment?.updateMany) {
            await prisma.studentAdvisorAssignment.updateMany({
                where: {
                    status: 'ASSIGNED',
                    registrationDeadline: { lt: now },
                },
                data: { status: 'EXPIRED' },
            });
        }
        return { processed: 0, rejected: 0, notified: 0, auditLogged: 0 };
    }

    let advisorAssignmentMap = new Map();
    if (prisma.studentAdvisorAssignment?.findMany) {
        const pairFilters = pendingRegistrations
            .filter((r) => r.studentId && r.semesterId)
            .map((r) => ({ studentId: r.studentId, semesterId: r.semesterId }));
        if (pairFilters.length > 0) {
            const advisorAssignments = await prisma.studentAdvisorAssignment.findMany({
                where: {
                    status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] },
                    OR: pairFilters,
                },
                select: {
                    id: true,
                    studentId: true,
                    semesterId: true,
                    mentorId: true,
                    status: true,
                    registrationDeadline: true,
                },
            });
            advisorAssignmentMap = new Map(
                advisorAssignments.map((a) => [`${a.studentId}:${a.semesterId}:${a.mentorId}`, a]),
            );
        }
    }

    let rejected = 0;
    let notified = 0;
    let auditLogged = 0;

    for (const registration of pendingRegistrations) {
        const mentorId = registration.topic?.mentorId;
        const graceAssign = mentorId
            ? advisorAssignmentMap.get(`${registration.studentId}:${registration.semesterId}:${mentorId}`)
            : null;

        if (graceAssign?.registrationDeadline) {
            const graceDeadlineMs = new Date(graceAssign.registrationDeadline).getTime();
            if (!Number.isNaN(graceDeadlineMs) && graceDeadlineMs >= now.getTime()) {
                // SV được Viện phân công GVHD và vẫn đang trong cửa sổ gia hạn 5 ngày -> không tự hủy
                continue;
            }
        }

        const isOverDeadline = Boolean(
            registration.topic?.semester?.registrationDeadline
            && new Date(registration.topic.semester.registrationDeadline).getTime() < now.getTime(),
        );

        const rejectReason = graceAssign
            ? 'Đã quá hạn đăng ký đề tài sau phân công giảng viên hướng dẫn.'
            : (isOverDeadline ? AUTO_REJECT_REASON_DEADLINE : AUTO_REJECT_REASON_STALE);

        const updated = await prisma.topicRegistration.updateMany({
            where: {
                id: registration.id,
                status: 'PENDING',
            },
            data: {
                status: 'REJECTED',
                rejectReason,
            },
        });

        if (!updated.count) {
            continue;
        }

        if (graceAssign && prisma.studentAdvisorAssignment?.updateMany) {
            await prisma.studentAdvisorAssignment.updateMany({
                where: { id: graceAssign.id, status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] } },
                data: { status: 'EXPIRED' },
            });
        }

        rejected += 1;

        const notifyResults = await Promise.all([
            safeNotify(
                {
                    userId: registration.studentId,
                    title: 'Đăng ký đề tài đã được tự động từ chối',
                    content: `Đăng ký đề tài "${registration.topic?.title || 'N/A'}" đã được hệ thống tự động từ chối. Lý do: ${rejectReason}`,
                    type: 'APPROVAL',
                    referenceUrl: '/student/topics',
                    dedupeKey: `pending-auto-reject:${registration.id}:stu:${registration.studentId}`,
                },
                'pendingRegistrationAutoRejectJob_student',
            ),
            mentorId
                ? safeNotify(
                    {
                        userId: mentorId,
                        title: 'Hệ thống đã tự động từ chối đăng ký chờ duyệt quá hạn',
                        content: `Đăng ký của sinh viên ${registration.student?.fullName || 'N/A'} (${registration.student?.code || 'N/A'}) cho đề tài "${registration.topic?.title || 'N/A'}" đã bị tự động từ chối. Lý do: ${rejectReason}`,
                        type: 'REGISTRATION',
                        referenceUrl: LECTURER_APPROVALS_URL,
                        dedupeKey: `pending-auto-reject:${registration.id}:adv:${mentorId}`,
                    },
                    'pendingRegistrationAutoRejectJob_mentor',
                )
                : Promise.resolve({ ok: false, skipped: true }),
        ]);

        notified += notifyResults.filter((r) => r?.ok).length;

        if (registration.topic?.mentorId) {
            await auditLog(
                registration.topic.mentorId,
                'AUTO_REJECT_REGISTRATION',
                'TopicRegistration',
                registration.id,
                {
                    reason: rejectReason,
                    source: 'pendingRegistrationAutoRejectJob',
                    semesterName: registration.topic?.semester?.name || null,
                },
                null,
            );
            auditLogged += 1;
        }
    }

    if (prisma.studentAdvisorAssignment?.updateMany) {
        await prisma.studentAdvisorAssignment.updateMany({
            where: {
                status: 'ASSIGNED',
                registrationDeadline: { lt: now },
            },
            data: { status: 'EXPIRED' },
        });
    }

    return {
        processed: pendingRegistrations.length,
        rejected,
        notified,
        auditLogged,
    };
};

const startPendingRegistrationReminderScheduler = () => {
    const enabled = process.env.ENABLE_PENDING_REMINDER_JOB !== 'false';
    if (!enabled) {
        console.log('[jobs] Pending reminder job is disabled via ENABLE_PENDING_REMINDER_JOB=false');
        return () => {};
    }

    const intervalMinutes = Number.parseInt(process.env.PENDING_REMINDER_INTERVAL_MINUTES || `${DEFAULT_INTERVAL_MINUTES}`, 10);
    const intervalMs = Number.isInteger(intervalMinutes) && intervalMinutes > 0
        ? intervalMinutes * 60 * 1000
        : DEFAULT_INTERVAL_MINUTES * 60 * 1000;

    let isRunning = false;

    const tick = async () => {
        if (isRunning) return;
        isRunning = true;
        try {
            const reminderResult = await runPendingRegistrationReminderJob();
            const autoRejectResult = await runPendingRegistrationAutoRejectJob();

            if (reminderResult.sent > 0 || reminderResult.processed > 0) {
                console.log(`[jobs] Pending reminder tick: processed=${reminderResult.processed}, sent=${reminderResult.sent}, skipped=${reminderResult.skipped}`);
            }

            if (autoRejectResult.rejected > 0 || autoRejectResult.processed > 0) {
                console.log(`[jobs] Pending auto-reject tick: processed=${autoRejectResult.processed}, rejected=${autoRejectResult.rejected}, notified=${autoRejectResult.notified}, auditLogged=${autoRejectResult.auditLogged}`);
            }
        } catch (error) {
            console.error('[jobs] Pending registration scheduler failed:', error?.message || error);
        } finally {
            isRunning = false;
        }
    };

    const initialTimer = setTimeout(tick, 10 * 1000);
    const timer = setInterval(tick, intervalMs);

    console.log(`[jobs] Pending reminder scheduler started (every ${Math.round(intervalMs / 60000)} minutes)`);

    return () => {
        clearTimeout(initialTimer);
        clearInterval(timer);
    };
};

module.exports = {
    runPendingRegistrationReminderJob,
    runPendingRegistrationAutoRejectJob,
    startPendingRegistrationReminderScheduler,
};

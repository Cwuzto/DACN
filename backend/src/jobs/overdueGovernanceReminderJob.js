const prisma = require('../config/database');
const { safeNotifyMany } = require('../services/notificationService');

const DEFAULT_INTERVAL_MINUTES = 120;
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function formatDayKey(date = new Date()) {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function runOverdueGovernanceReminderJob(options = {}) {
    const db = options.db || prisma;
    const now = options.now ? new Date(options.now) : new Date();
    const dayKey = formatDayKey(now);
    const threeDaysAgo = new Date(now.getTime() - THREE_DAYS_MS);
    const oneDayAgo = new Date(now.getTime() - ONE_DAY_MS);

    const notifications = [];
    let moreInfoOverdue = 0;
    let archiveOverdue = 0;
    let councilScoreOverdue = 0;

    // 1. GVHD quá hạn phản hồi MORE_INFO_REQUIRED (> 3 ngày) cho BM03 & BM04
    if (db.instituteStopReview?.findMany) {
        const stopReviews = await db.instituteStopReview.findMany({
            where: {
                decision: 'MORE_INFO_REQUIRED',
                moreInfoResponseNote: null,
                moreInfoRequestedAt: { lte: threeDaysAgo },
            },
            include: {
                registration: {
                    select: {
                        id: true,
                        student: { select: { fullName: true } },
                        topic: { select: { title: true, mentorId: true } },
                    },
                },
            },
        });
        for (const rev of stopReviews) {
            const mentorId = rev.registration?.topic?.mentorId;
            if (!mentorId) continue;
            moreInfoOverdue += 1;
            notifications.push({
                userId: mentorId,
                title: 'Nhắc hạn phản hồi bổ sung thông tin BM03',
                content: `Viện đã yêu cầu bổ sung thông tin hơn 3 ngày cho đề nghị dừng đề tài của sinh viên ${rev.registration?.student?.fullName || ''}.`,
                type: 'REMINDER',
                referenceUrl: `/lecturer/students/${rev.registrationId}`,
                dedupeKey: `overdue-moreinfo-bm03:${rev.id}:${mentorId}:${dayKey}`,
            });
        }
    }

    if (db.instituteDefenseReview?.findMany) {
        const defenseReviews = await db.instituteDefenseReview.findMany({
            where: {
                decision: 'MORE_INFO_REQUIRED',
                moreInfoResponseNote: null,
                moreInfoRequestedAt: { lte: threeDaysAgo },
            },
            include: {
                registration: {
                    select: {
                        id: true,
                        student: { select: { fullName: true } },
                        topic: { select: { title: true, mentorId: true } },
                    },
                },
            },
        });
        for (const rev of defenseReviews) {
            const mentorId = rev.registration?.topic?.mentorId;
            if (!mentorId) continue;
            moreInfoOverdue += 1;
            notifications.push({
                userId: mentorId,
                title: 'Nhắc hạn phản hồi bổ sung thông tin BM04',
                content: `Viện đã yêu cầu bổ sung thông tin hơn 3 ngày cho Phiếu nhận xét BM04 của sinh viên ${rev.registration?.student?.fullName || ''}.`,
                type: 'REMINDER',
                referenceUrl: `/lecturer/students/${rev.registrationId}`,
                dedupeKey: `overdue-moreinfo-bm04:${rev.id}:${mentorId}:${dayKey}`,
            });
        }
    }

    // 2. GVHD quá hạn duyệt lưu chiểu (> 3 ngày)
    if (db.projectArchive?.findMany) {
        const pendingArchives = await db.projectArchive.findMany({
            where: {
                status: 'PENDING_MENTOR_REVIEW',
                submittedAt: { lte: threeDaysAgo },
            },
            include: {
                registration: {
                    select: {
                        id: true,
                        student: { select: { fullName: true } },
                        topic: { select: { title: true, mentorId: true } },
                    },
                },
            },
        });
        for (const arch of pendingArchives) {
            const mentorId = arch.registration?.topic?.mentorId;
            if (!mentorId) continue;
            archiveOverdue += 1;
            notifications.push({
                userId: mentorId,
                title: 'Nhắc hạn duyệt hồ sơ lưu chiểu',
                content: `Hồ sơ lưu chiểu của sinh viên ${arch.registration?.student?.fullName || ''} đã chờ GVHD xác nhận hơn 3 ngày.`,
                type: 'REMINDER',
                referenceUrl: `/lecturer/students/${arch.registrationId}`,
                dedupeKey: `overdue-archive-mentor:${arch.id}:${mentorId}:${dayKey}`,
            });
        }
    }

    // 3. Thành viên Hội đồng bảo vệ quá hạn nộp điểm (> 1 ngày sau ngày bảo vệ)
    if (db.topicRegistration?.findMany) {
        const awaitingRegs = await db.topicRegistration.findMany({
            where: {
                status: 'AWAITING_SCORES',
                defenseCouncil: {
                    defenseDate: { lte: oneDayAgo },
                },
            },
            include: {
                student: { select: { fullName: true } },
                topic: { select: { title: true } },
                defenseCouncil: {
                    select: {
                        id: true,
                        name: true,
                        members: {
                            where: { isActive: true, isScoringMember: true },
                            select: { lecturerId: true },
                        },
                    },
                },
                memberScores: {
                    where: { isEffective: true, isLocked: true },
                    select: { memberId: true },
                },
            },
        });

        for (const reg of awaitingRegs) {
            const lockedMemberIds = new Set((reg.memberScores || []).map((m) => m.memberId));
            const members = reg.defenseCouncil?.members || [];
            for (const member of members) {
                if (!member.lecturerId || lockedMemberIds.has(member.lecturerId)) continue;
                councilScoreOverdue += 1;
                notifications.push({
                    userId: member.lecturerId,
                    title: 'Nhắc hạn chấm điểm Hội đồng bảo vệ',
                    content: `Hội đồng "${reg.defenseCouncil?.name || ''}" đã quá 1 ngày sau lịch bảo vệ nhưng bạn chưa khóa phiếu điểm cho sinh viên ${reg.student?.fullName || ''}.`,
                    type: 'REMINDER',
                    referenceUrl: '/lecturer/grading',
                    dedupeKey: `overdue-council-score:${reg.id}:${member.lecturerId}:${dayKey}`,
                });
            }
        }
    }

    if (notifications.length > 0) {
        await safeNotifyMany(notifications, 'overdueGovernanceReminderJob');
    }

    return {
        moreInfoOverdue,
        archiveOverdue,
        councilScoreOverdue,
        totalNotifications: notifications.length,
    };
}

function startOverdueGovernanceReminderScheduler() {
    if (process.env.NODE_ENV === 'test' || process.env.DISABLE_SCHEDULED_JOBS === 'true') {
        return () => {};
    }

    const minutes = Math.max(15, parseInt(process.env.OVERDUE_GOVERNANCE_REMINDER_MINUTES || DEFAULT_INTERVAL_MINUTES, 10));
    const timer = setInterval(() => {
        runOverdueGovernanceReminderJob().catch((error) => {
            console.error('[OverdueGovernanceReminderJob] Lỗi chạy định kỳ:', error?.message || error);
        });
    }, minutes * 60 * 1000);

    if (typeof timer.unref === 'function') timer.unref();
    return () => clearInterval(timer);
}

module.exports = {
    runOverdueGovernanceReminderJob,
    startOverdueGovernanceReminderScheduler,
};


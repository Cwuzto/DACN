const prisma = require('../config/database');
const { computeDefenseTimeWindows } = require('../utils/defenseTimeWindowUtils');
const {
    captureDefenseZeroHourSnapshot,
    closeArchiveWindowAtDay15,
} = require('./defenseDossierService');
const { safeNotify } = require('./notificationService');

const REQUIRED_DOCUMENT_TYPES = ['REPORT_WORD', 'REPORT_PDF', 'DEMO_VIDEO', 'SLIDE_PPTX'];
const DEFAULT_SWEEP_INTERVAL_MINUTES = 60;

const alreadyNotified = async (db, userId, dedupeKey) => {
    if (!userId || !dedupeKey || !db?.notification?.findFirst) return false;
    const existing = await db.notification.findFirst({
        where: { userId, dedupeKey },
        select: { id: true },
    });
    return Boolean(existing);
};

/**
 * Sweeps automated scheduled tasks for Defense to Completion:
 * 1. Soft deadline pre-defense reminder (-3d 00:00) for registrations missing any of 4 files.
 * 2. Automatic capture of DEFENSE_SNAPSHOT at 00:00 on defense day.
 * 3. In-window archival reminders (+8d/7d left, +12d/3d left, +14d/24h left).
 * 4. Automatic Day 15 (00:00) ARCHIVE_FINAL_SNAPSHOT capture, window closure, and transition to ARCHIVE_INCOMPLETE if missing files.
 *
 * Strictly idempotent: multiple sweeps at the same moment produce 0 duplicate records/reminders.
 *
 * @param {object} [input]
 * @param {Date | string} [input.now]
 * @param {object} [options]
 * @param {object} [options.db]
 * @returns {Promise<{ softRemindersSent: number, defenseSnapshotsCaptured: number, windowRemindersSent: number, windowsClosed: number, markedIncomplete: number }>}
 */
async function runDefenseAndArchivalSweep(input = {}, options = {}) {
    const db = options.db || options.tx || prisma;
    const now = input.now ? new Date(input.now) : (options.now ? new Date(options.now) : new Date());

    let softRemindersSent = 0;
    let defenseSnapshotsCaptured = 0;
    let windowRemindersSent = 0;
    let windowsClosed = 0;
    let markedIncomplete = 0;
    const pendingNotifications = [];

    // Fetch candidate registrations having a defense council with a defenseDate
    const registrations = await db.topicRegistration.findMany({
        where: {
            defenseCouncil: {
                defenseDate: { not: null },
            },
            status: {
                in: [
                    'DEFENSE_READY',
                    'AWAITING_SCORES',
                    'AWAITING_FINAL_APPROVAL',
                    'DEFENSE_PASSED',
                    'PENDING_INSTITUTE_SIGNATURE',
                    'SUBMITTED',
                    'DEFENDED',
                ],
            },
        },
        include: {
            defenseCouncil: true,
            archive: true,
            student: true,
            topic: true,
        },
    });

    for (const reg of registrations) {
        const defenseDate = reg.defenseCouncil?.defenseDate;
        if (!defenseDate) continue;

        const windows = computeDefenseTimeWindows(defenseDate);

        // Fetch uploaded versions up to now
        const uploadedVersions = await db.defenseDocumentVersion.findMany({
            where: {
                registrationId: reg.id,
                uploadedAt: { lte: now },
            },
            select: { documentType: true },
        });
        const uploadedTypes = new Set(uploadedVersions.map((v) => v.documentType));
        const missingTypes = REQUIRED_DOCUMENT_TYPES.filter((t) => !uploadedTypes.has(t));
        const hasPreDefenseReport = uploadedTypes.has('REPORT_PDF')
            || uploadedTypes.has('REPORT_WORD')
            || Boolean(reg.archive?.reportPdfFileUrl || reg.archive?.reportWordFileUrl || reg.archive?.reportFileUrl);

        // -------------------------------------------------------------
        // Task 1: Pre-defense 3-Day Soft Deadline Reminder (-3d 00:00)
        // Trước bảo vệ chỉ bắt buộc tệp Báo cáo (PDF hoặc Word); Slide/Video bổ sung sau bảo vệ.
        // -------------------------------------------------------------
        if (now >= windows.softPreparationDeadlineAt && now < windows.defenseSnapshotAt) {
            if (!hasPreDefenseReport) {
                const dedupeKey = `pre-defense-soft:${reg.id}`;
                if (!(await alreadyNotified(db, reg.studentId, dedupeKey))) {
                    pendingNotifications.push({
                        kind: 'soft',
                        context: 'defenseAndArchivalSweep:preDefenseSoft',
                        payload: {
                            userId: reg.studentId,
                            type: 'TASK_REMINDER',
                            title: 'Nhắc nhở nộp báo cáo trước buổi bảo vệ (Hạn mềm)',
                            content: 'Đã qua mốc 00:00 trước ngày bảo vệ 3 ngày. Bạn chưa nộp tệp báo cáo (PDF hoặc Word). Vui lòng nộp báo cáo trước 00:00 ngày bảo vệ; Slide, Video demo và Mã nguồn có thể bổ sung sau bảo vệ.',
                            referenceUrl: '/student/submissions',
                            dedupeKey,
                        },
                    });
                }
            }
        }

        // -------------------------------------------------------------
        // Task 2: Capture DEFENSE_SNAPSHOT at 00:00 Defense Day
        // -------------------------------------------------------------
        if (now >= windows.defenseSnapshotAt) {
            const existingSnapshot = await db.defenseDocumentSnapshot.findUnique({
                where: {
                    registrationId_snapshotType: {
                        registrationId: reg.id,
                        snapshotType: 'DEFENSE_SNAPSHOT',
                    },
                },
            });

            if (!existingSnapshot) {
                await captureDefenseZeroHourSnapshot(reg.id, {
                    capturedAt: windows.defenseSnapshotAt,
                    tx: db,
                });
                defenseSnapshotsCaptured++;
            }
        }

        const effectiveWindowClosesAt = reg.archive?.windowClosesAt
            ? new Date(reg.archive.windowClosesAt)
            : windows.windowClosesAt;

        // -------------------------------------------------------------
        // Task 3: In-window Reminders (7 days, 3 days, 24 hours before closure)
        // -------------------------------------------------------------
        if (now >= windows.defenseSnapshotAt && now < effectiveWindowClosesAt) {
            const isRevisionRequired = reg.archive?.mentorReviewStatus === 'REVISION_REQUIRED' ||
                reg.archive?.academicAffairsReviewStatus === 'REVISION_REQUIRED';
            const hasPendingUploads = missingTypes.length > 0 || isRevisionRequired;

            if (hasPendingUploads) {
                let milestoneKey = null;
                let milestoneLabel = null;

                if (now >= windows.reminder24hAt) {
                    milestoneKey = 'REMINDER_24H';
                    milestoneLabel = '24 giờ';
                } else if (now >= windows.reminder3dAt) {
                    milestoneKey = 'REMINDER_3D';
                    milestoneLabel = '3 ngày';
                } else if (now >= windows.reminder7dAt) {
                    milestoneKey = 'REMINDER_7D';
                    milestoneLabel = '7 ngày';
                }

                if (milestoneKey) {
                    const dedupeKey = `post-defense-${milestoneKey}:${reg.id}`;
                    if (!(await alreadyNotified(db, reg.studentId, dedupeKey))) {
                        const reasonText = isRevisionRequired
                            ? 'Người duyệt yêu cầu chỉnh sửa tài liệu lưu chiểu.'
                            : `Hồ sơ còn thiếu các tài liệu: ${missingTypes.join(', ')}.`;

                        pendingNotifications.push({
                            kind: 'window',
                            context: `defenseAndArchivalSweep:${milestoneKey}`,
                            payload: {
                                userId: reg.studentId,
                                type: 'TASK_REMINDER',
                                title: `Nhắc nhở nộp hồ sơ lưu chiểu (Còn ${milestoneLabel})`,
                                content: `Cổng nộp lưu chiểu sẽ đóng vĩnh viễn lúc 00:00 ngày thứ 15 sau ngày bảo vệ. ${reasonText}`,
                                referenceUrl: '/student/submissions?work=SUBMIT_ARCHIVE',
                                dedupeKey,
                            },
                        });
                    }
                }
            }
        }

        // -------------------------------------------------------------
        // Task 4: Window Closure at Day 15 (00:00) & ARCHIVE_INCOMPLETE
        // -------------------------------------------------------------
        if (now >= effectiveWindowClosesAt) {
            const isWindowAlreadyClosed = reg.archive?.windowClosedAt != null;
            const existingFinalSnapshot = await db.defenseDocumentSnapshot.findUnique({
                where: {
                    registrationId_snapshotType: {
                        registrationId: reg.id,
                        snapshotType: 'ARCHIVE_FINAL_SNAPSHOT',
                    },
                },
            });

            if (!isWindowAlreadyClosed || !existingFinalSnapshot) {
                const closeResult = await closeArchiveWindowAtDay15(reg.id, {
                    closedAt: effectiveWindowClosesAt,
                    tx: db,
                });
                windowsClosed++;
                if (closeResult.transitionedStatus === 'ARCHIVE_INCOMPLETE') {
                    markedIncomplete++;
                    const dedupeKey = `archive-incomplete:${reg.id}`;
                    if (!(await alreadyNotified(db, reg.studentId, dedupeKey))) {
                        pendingNotifications.push({
                            kind: 'incomplete',
                            context: 'defenseAndArchivalSweep:archiveIncomplete',
                            payload: {
                                userId: reg.studentId,
                                type: 'SYSTEM',
                                title: 'Hồ sơ lưu chiểu chưa hoàn tất khi đóng cổng',
                                content: `Cổng nộp hồ sơ lưu chiểu cho đề tài "${reg.topic?.title || 'Đồ án tốt nghiệp'}" đã đóng lúc 00:00 ngày thứ 15 sau bảo vệ và hồ sơ bị đánh dấu chưa hoàn tất (ARCHIVE_INCOMPLETE) do còn thiếu tài liệu bắt buộc.`,
                                referenceUrl: '/student/grades',
                                dedupeKey,
                            },
                        });
                    }
                }
            }
        }
    }

    if (!options.tx && pendingNotifications.length > 0) {
        for (const item of pendingNotifications) {
            const res = await safeNotify(item.payload, item.context);
            if (res?.ok) {
                if (item.kind === 'soft') softRemindersSent++;
                if (item.kind === 'window') windowRemindersSent++;
            }
        }
    }

    return {
        softRemindersSent,
        defenseSnapshotsCaptured,
        windowRemindersSent,
        windowsClosed,
        markedIncomplete,
    };
}

let isSweepRunning = false;

const isSweepEnabled = () => String(process.env.ENABLE_DEFENSE_ARCHIVAL_SWEEP_JOB || 'true').toLowerCase() !== 'false';

const sweepIntervalMs = () => {
    const minutes = Number.parseInt(
        process.env.DEFENSE_ARCHIVAL_SWEEP_INTERVAL_MINUTES || `${DEFAULT_SWEEP_INTERVAL_MINUTES}`,
        10,
    );
    return Number.isInteger(minutes) && minutes > 0
        ? minutes * 60 * 1000
        : DEFAULT_SWEEP_INTERVAL_MINUTES * 60 * 1000;
};

function startDefenseAndArchivalSweepScheduler() {
    if (!isSweepEnabled()) {
        console.log('[jobs] Defense & archival sweep job is disabled via ENABLE_DEFENSE_ARCHIVAL_SWEEP_JOB=false');
        return () => {};
    }

    const run = async () => {
        if (isSweepRunning) return;
        isSweepRunning = true;
        try {
            const result = await runDefenseAndArchivalSweep();
            const totalActions = (
                result.softRemindersSent
                + result.defenseSnapshotsCaptured
                + result.windowRemindersSent
                + result.windowsClosed
            );
            if (totalActions > 0) {
                console.log(
                    `[jobs] Defense & archival sweep tick: softReminders=${result.softRemindersSent}, snapshots=${result.defenseSnapshotsCaptured}, windowReminders=${result.windowRemindersSent}, windowsClosed=${result.windowsClosed}, markedIncomplete=${result.markedIncomplete}`,
                );
            }
        } catch (error) {
            console.error('[jobs] Defense & archival sweep scheduler failed:', error?.message || error);
        } finally {
            isSweepRunning = false;
        }
    };

    const initialTimer = setTimeout(run, 15 * 1000);
    const timer = setInterval(run, sweepIntervalMs());
    if (typeof initialTimer.unref === 'function') initialTimer.unref();
    if (typeof timer.unref === 'function') timer.unref();

    console.log(`[jobs] Defense & archival sweep scheduler started (every ${Math.round(sweepIntervalMs() / 60000)} minutes)`);

    return () => {
        clearTimeout(initialTimer);
        clearInterval(timer);
    };
}

module.exports = {
    runDefenseAndArchivalSweep,
    runDefenseAndArchivalSweepJob: runDefenseAndArchivalSweep,
    startDefenseAndArchivalSweepScheduler,
};

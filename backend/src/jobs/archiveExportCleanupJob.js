const prisma = require('../config/database');
const { storageAdapter: defaultStorageAdapter } = require('../storage/supabaseStorageAdapter');
const { STORAGE_BUCKETS } = require('../config/storageConfig');

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;

const mapEnumToBucket = (bucketEnum) => {
    switch (bucketEnum) {
        case 'CONG_KHAI': return STORAGE_BUCKETS.PUBLIC;
        case 'HOC_VU': return STORAGE_BUCKETS.ACADEMIC;
        case 'CA_NHAN': return STORAGE_BUCKETS.PERSONAL;
        case 'TAM': return STORAGE_BUCKETS.TEMP;
        default: return STORAGE_BUCKETS.ACADEMIC;
    }
};

const isEnabled = () => String(process.env.ENABLE_ARCHIVE_EXPORT_CLEANUP_JOB || 'true').toLowerCase() !== 'false';
const intervalMs = () => {
    const val = Number.parseInt(process.env.ARCHIVE_EXPORT_CLEANUP_INTERVAL_MS, 10);
    return Number.isFinite(val) && val > 0 ? val : SIX_HOURS_MS;
};

/**
 * Finds expired ArchiveExportJob records (expiresAt <= now, status != EXPIRED),
 * deletes the Storage object & marks StoredAsset PURGED, and marks the job EXPIRED.
 */
async function cleanupExpiredArchiveExportJobs({
    db = prisma,
    storageAdapter = defaultStorageAdapter,
    now = new Date(),
} = {}) {
    const currentNow = now instanceof Date ? now : new Date(now);
    const expiredJobs = await db.archiveExportJob.findMany({
        where: {
            expiresAt: { lte: currentNow },
            status: { not: 'EXPIRED' },
        },
        include: {
            resultAsset: {
                select: {
                    id: true,
                    bucket: true,
                    objectKey: true,
                },
            },
        },
    });

    let cleanedCount = 0;
    const errors = [];

    for (const job of expiredJobs) {
        try {
            if (job.resultAssetId && job.resultAsset?.objectKey) {
                await storageAdapter.remove({
                    bucket: mapEnumToBucket(job.resultAsset.bucket),
                    objectKey: job.resultAsset.objectKey,
                });

                if (typeof db.storedAsset?.update === 'function') {
                    await db.storedAsset.update({
                        where: { id: job.resultAssetId },
                        data: {
                            status: 'PURGED',
                            deletedAt: currentNow,
                        },
                    });
                }
            }

            await db.archiveExportJob.update({
                where: { id: job.id },
                data: {
                    status: 'EXPIRED',
                    resultAssetId: null,
                },
            });

            cleanedCount += 1;
        } catch (err) {
            errors.push({
                jobId: job.id,
                error: err?.message || String(err),
            });
        }
    }

    return {
        scannedCount: expiredJobs.length,
        cleanedCount,
        errors,
    };
}

let isRunning = false;

function startArchiveExportCleanupScheduler() {
    if (!isEnabled()) {
        return () => {};
    }

    const timer = setInterval(async () => {
        if (isRunning) return;
        isRunning = true;
        try {
            await cleanupExpiredArchiveExportJobs();
        } catch (err) {
            console.error('[jobs] Archive export cleanup job error:', err);
        } finally {
            isRunning = false;
        }
    }, intervalMs());

    if (typeof timer.unref === 'function') {
        timer.unref();
    }

    return () => clearInterval(timer);
}

module.exports = {
    SIX_HOURS_MS,
    cleanupExpiredArchiveExportJobs,
    startArchiveExportCleanupScheduler,
};

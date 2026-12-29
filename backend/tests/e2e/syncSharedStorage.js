'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const prisma = require('../../src/config/database');
const { getSupabaseClient } = require('../../src/config/supabase');
const { storageAdapter } = require('../../src/storage/supabaseStorageAdapter');
const { STORAGE_BUCKETS } = require('../../src/config/storageConfig');

const UPLOAD_FIXTURE_DIR = path.resolve(__dirname, '../../../filebaocao/upload');
const GENERATED_DIR = path.resolve(__dirname, '.generated');
const MANIFEST_PATH = path.join(GENERATED_DIR, 'shared-storage-manifest.json');

const SHARED_FILES = [
    {
        key: 'baocao_pdf',
        fileName: 'baocao.pdf',
        bucket: STORAGE_BUCKETS.ACADEMIC, // hoc-vu
        bucketEnum: 'HOC_VU',
        objectKey: 'shared-demo/baocao.pdf',
        mime: 'application/pdf',
        ext: 'pdf',
        visibility: 'PRIVATE',
    },
    {
        key: 'baocao_docx',
        fileName: 'baocao.docx',
        bucket: STORAGE_BUCKETS.ACADEMIC, // hoc-vu
        bucketEnum: 'HOC_VU',
        objectKey: 'shared-demo/baocao.docx',
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ext: 'docx',
        visibility: 'PRIVATE',
    },
    {
        key: 'bm03_pdf',
        fileName: 'bm03.pdf',
        bucket: STORAGE_BUCKETS.ACADEMIC, // hoc-vu
        bucketEnum: 'HOC_VU',
        objectKey: 'shared-demo/bm03.pdf',
        mime: 'application/pdf',
        ext: 'pdf',
        visibility: 'PRIVATE',
    },
    {
        key: 'video_mp4',
        fileName: 'video.mp4',
        bucket: STORAGE_BUCKETS.PUBLIC, // cong-khai
        bucketEnum: 'CONG_KHAI',
        objectKey: 'shared-demo/video.mp4',
        mime: 'video/mp4',
        ext: 'mp4',
        visibility: 'PUBLIC',
    },
];

function computeSha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function ensureBucketExists(supabase, bucketName, isPublic) {
    const { data: buckets, error } = await supabase.storage.listBuckets();
    if (error) throw error;
    const found = (buckets || []).find((b) => b.name === bucketName);
    if (!found) {
        const { error: createErr } = await supabase.storage.createBucket(bucketName, { public: isPublic });
        if (createErr && !String(createErr.message || '').toLowerCase().includes('already')) {
            throw createErr;
        }
    } else if (Boolean(found.public) !== Boolean(isPublic)) {
        const { error: updateErr } = await supabase.storage.updateBucket(bucketName, { public: isPublic });
        if (updateErr) throw updateErr;
    }
}

async function ensureSharedObject(supabase, spec) {
    const localPath = path.join(UPLOAD_FIXTURE_DIR, spec.fileName);
    if (!fs.existsSync(localPath)) {
        throw new Error(`Thiếu tệp mẫu dùng chung tại: ${localPath}`);
    }
    const buffer = fs.readFileSync(localPath);
    const sha256 = computeSha256(buffer);
    const sizeBytes = BigInt(buffer.length);

    await ensureBucketExists(supabase, spec.bucket, spec.visibility === 'PUBLIC');
    const exists = await storageAdapter.exists({ bucket: spec.bucket, objectKey: spec.objectKey });
    if (!exists) {
        await storageAdapter.upload({
            bucket: spec.bucket,
            objectKey: spec.objectKey,
            data: buffer,
            contentType: spec.mime,
        });
        console.log(`[syncSharedStorage] Uploaded ${spec.fileName} -> ${spec.bucket}/${spec.objectKey}`);
    } else {
        console.log(`[syncSharedStorage] Reusing existing ${spec.bucket}/${spec.objectKey}`);
    }

    let publicUrl = null;
    if (spec.visibility === 'PUBLIC') {
        publicUrl = storageAdapter.getPublicUrl({ bucket: spec.bucket, objectKey: spec.objectKey });
    }

    return {
        ...spec,
        localPath,
        sha256,
        sizeBytes: sizeBytes.toString(),
        publicUrl,
    };
}

async function ensureCopiedObject(supabase, bucket, fromKey, toKey) {
    const exists = await storageAdapter.exists({ bucket, objectKey: toKey });
    if (exists) return;
    const { error } = await supabase.storage.from(bucket).copy(fromKey, toKey);
    if (error && !String(error.message || '').toLowerCase().includes('already exists')) {
        throw new Error(`Copy ${fromKey} -> ${toKey} failed: ${error.message}`);
    }
}

async function upsertStoredAssetForReg({
    supabase,
    bucket,
    bucketEnum,
    sharedObjectKey,
    targetObjectKey,
    originalName,
    extension,
    mime,
    sizeBytes,
    sha256,
    documentType,
    registration,
    uploadedById,
    visibility = 'PRIVATE',
}) {
    const existing = await prisma.storedAsset.findFirst({
        where: {
            bucket: bucketEnum,
            objectKey: targetObjectKey,
        },
    });
    if (existing) {
        if (existing.status !== 'ACTIVE' || existing.registrationId !== registration.id) {
            return prisma.storedAsset.update({
                where: { id: existing.id },
                data: {
                    status: 'ACTIVE',
                    registrationId: registration.id,
                    ownerUserId: registration.studentId,
                    documentType,
                    scanStatus: 'PASSED',
                },
            });
        }
        return existing;
    }

    await ensureCopiedObject(supabase, bucket, sharedObjectKey, targetObjectKey);

    return prisma.storedAsset.create({
        data: {
            bucket: bucketEnum,
            objectKey: targetObjectKey,
            originalName,
            normalizedName: path.basename(targetObjectKey),
            extension,
            declaredMime: mime,
            detectedMime: mime,
            sizeBytes: BigInt(sizeBytes),
            sha256,
            ownerUserId: registration.studentId,
            uploadedById,
            registrationId: registration.id,
            semesterId: registration.semesterId,
            projectCatalogId: registration.topic?.projectCatalogId || null,
            documentType,
            version: 1,
            visibility,
            scanStatus: 'PASSED',
            verifiedAt: new Date(),
            status: 'ACTIVE',
        },
    });
}

async function syncRegistration(supabase, reg, uploadedMeta, adminId, skipTgb) {
    const isTgb = reg.student?.code === '2224802010927';
    const uploaderId = reg.topic?.mentorId || adminId || reg.studentId;
    const regPrefix = `shared-demo/regs/${reg.id}`;

    let bm03Linked = false;
    let preDefenseLinked = false;

    if (reg.bm03Record) {
        const bm03Asset = await upsertStoredAssetForReg({
            supabase,
            bucket: uploadedMeta.bm03_pdf.bucket,
            bucketEnum: uploadedMeta.bm03_pdf.bucketEnum,
            sharedObjectKey: uploadedMeta.bm03_pdf.objectKey,
            targetObjectKey: `${regPrefix}/bm03.pdf`,
            originalName: `BM03_${reg.student?.code || reg.id}.pdf`,
            extension: 'pdf',
            mime: uploadedMeta.bm03_pdf.mime,
            sizeBytes: uploadedMeta.bm03_pdf.sizeBytes,
            sha256: uploadedMeta.bm03_pdf.sha256,
            documentType: 'BM03',
            registration: reg,
            uploadedById: uploaderId,
        });
        await prisma.bM03ProgressRecord.update({
            where: { id: reg.bm03Record.id },
            data: {
                finalPdfAssetId: bm03Asset.id,
                finalPdfFileUrl: `/api/assets/${bm03Asset.id}/download`,
            },
        });
        bm03Linked = true;
    }

    if (skipTgb && isTgb) {
        return { bm03Linked, preDefenseLinked };
    }

    if (reg.bm04Evaluation) {
        const bm04Asset = await upsertStoredAssetForReg({
            supabase,
            bucket: uploadedMeta.bm03_pdf.bucket,
            bucketEnum: uploadedMeta.bm03_pdf.bucketEnum,
            sharedObjectKey: uploadedMeta.bm03_pdf.objectKey,
            targetObjectKey: `${regPrefix}/bm04.pdf`,
            originalName: `BM04_${reg.student?.code || reg.id}.pdf`,
            extension: 'pdf',
            mime: uploadedMeta.bm03_pdf.mime,
            sizeBytes: uploadedMeta.bm03_pdf.sizeBytes,
            sha256: uploadedMeta.bm03_pdf.sha256,
            documentType: 'BM04',
            registration: reg,
            uploadedById: uploaderId,
        });
        await prisma.bM04Evaluation.update({
            where: { id: reg.bm04Evaluation.id },
            data: {
                finalPdfAssetId: bm04Asset.id,
                finalPdfFileUrl: `/api/assets/${bm04Asset.id}/download`,
            },
        });
    }

    const pdfAsset = await upsertStoredAssetForReg({
        supabase,
        bucket: uploadedMeta.baocao_pdf.bucket,
        bucketEnum: uploadedMeta.baocao_pdf.bucketEnum,
        sharedObjectKey: uploadedMeta.baocao_pdf.objectKey,
        targetObjectKey: `${regPrefix}/baocao.pdf`,
        originalName: `BaoCao_${reg.student?.code || reg.id}.pdf`,
        extension: 'pdf',
        mime: uploadedMeta.baocao_pdf.mime,
        sizeBytes: uploadedMeta.baocao_pdf.sizeBytes,
        sha256: uploadedMeta.baocao_pdf.sha256,
        documentType: 'REPORT_PDF',
        registration: reg,
        uploadedById: reg.studentId,
    });
    const wordAsset = await upsertStoredAssetForReg({
        supabase,
        bucket: uploadedMeta.baocao_docx.bucket,
        bucketEnum: uploadedMeta.baocao_docx.bucketEnum,
        sharedObjectKey: uploadedMeta.baocao_docx.objectKey,
        targetObjectKey: `${regPrefix}/baocao.docx`,
        originalName: `BaoCao_${reg.student?.code || reg.id}.docx`,
        extension: 'docx',
        mime: uploadedMeta.baocao_docx.mime,
        sizeBytes: uploadedMeta.baocao_docx.sizeBytes,
        sha256: uploadedMeta.baocao_docx.sha256,
        documentType: 'REPORT_WORD',
        registration: reg,
        uploadedById: reg.studentId,
    });

    const pdfUrl = `/api/assets/${pdfAsset.id}/download`;
    const wordUrl = `/api/assets/${wordAsset.id}/download`;

    const archive = await prisma.projectArchive.upsert({
        where: { registrationId: reg.id },
        update: {
            reportFileUrl: pdfUrl,
            reportFileName: pdfAsset.originalName,
            reportPdfFileUrl: pdfUrl,
            reportPdfFileName: pdfAsset.originalName,
            reportWordFileUrl: wordUrl,
            reportWordFileName: wordAsset.originalName,
        },
        create: {
            registrationId: reg.id,
            phase: 'PRE_DEFENSE',
            status: 'SUBMITTED',
            reportFileUrl: pdfUrl,
            reportFileName: pdfAsset.originalName,
            reportPdfFileUrl: pdfUrl,
            reportPdfFileName: pdfAsset.originalName,
            reportWordFileUrl: wordUrl,
            reportWordFileName: wordAsset.originalName,
            submittedAt: new Date('2026-12-23T08:00:00.000Z'),
        },
    });

    const existingPdfDoc = await prisma.defenseDocumentVersion.findFirst({
        where: { registrationId: reg.id, documentType: 'REPORT_PDF' },
    });
    if (!existingPdfDoc) {
        await prisma.defenseDocumentVersion.create({
            data: {
                registrationId: reg.id,
                archiveId: archive.id,
                documentType: 'REPORT_PDF',
                versionNumber: 1,
                phase: 'PRE_DEFENSE',
                fileUrl: pdfUrl,
                fileName: pdfAsset.originalName,
                fileSizeBytes: Number(uploadedMeta.baocao_pdf.sizeBytes),
                checksum: uploadedMeta.baocao_pdf.sha256,
                assetId: pdfAsset.id,
                uploadedById: reg.studentId,
            },
        });
    }

    const existingWordDoc = await prisma.defenseDocumentVersion.findFirst({
        where: { registrationId: reg.id, documentType: 'REPORT_WORD' },
    });
    if (!existingWordDoc) {
        await prisma.defenseDocumentVersion.create({
            data: {
                registrationId: reg.id,
                archiveId: archive.id,
                documentType: 'REPORT_WORD',
                versionNumber: 1,
                phase: 'PRE_DEFENSE',
                fileUrl: wordUrl,
                fileName: wordAsset.originalName,
                fileSizeBytes: Number(uploadedMeta.baocao_docx.sizeBytes),
                checksum: uploadedMeta.baocao_docx.sha256,
                assetId: wordAsset.id,
                uploadedById: reg.studentId,
            },
        });
    }

    preDefenseLinked = true;
    return { bm03Linked, preDefenseLinked };
}

async function main() {
    const args = process.argv.slice(2);
    const skipTgb = args.includes('--skip-tgb');

    const supabase = getSupabaseClient();
    const uploadedMeta = {};

    for (const spec of SHARED_FILES) {
        uploadedMeta[spec.key] = await ensureSharedObject(supabase, spec);
    }

    const videoUrl = uploadedMeta.video_mp4.publicUrl;
    const headRes = await fetch(videoUrl, { method: 'HEAD' });
    if (!headRes.ok) {
        throw new Error(`Video public URL không truy cập được (${headRes.status}): ${videoUrl}`);
    }

    const semester = await prisma.semester.findFirst({
        where: { code: 'DATN-HK1-2026-27' },
        select: { id: true, code: true, name: true },
    });
    if (!semester) {
        throw new Error('Không tìm thấy học kỳ DATN-HK1-2026-27 trong DB.');
    }

    const admin = await prisma.user.findFirst({
        where: { role: 'ADMIN' },
        select: { id: true },
    });

    const registrations = await prisma.topicRegistration.findMany({
        where: { semesterId: semester.id },
        include: {
            student: { select: { id: true, code: true, fullName: true } },
            topic: { select: { id: true, mentorId: true, projectCatalogId: true } },
            bm03Record: true,
            bm04Evaluation: true,
            archive: true,
        },
        orderBy: { id: 'asc' },
    });

    let bm03LinkedCount = 0;
    let preDefenseLinkedCount = 0;

    // Batch 5 registrations at a time to balance speed and DB pool safety
    const BATCH_SIZE = 5;
    for (let i = 0; i < registrations.length; i += BATCH_SIZE) {
        const chunk = registrations.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(
            chunk.map((reg) => syncRegistration(supabase, reg, uploadedMeta, admin?.id, skipTgb))
        );
        for (const r of results) {
            if (r.bm03Linked) bm03LinkedCount += 1;
            if (r.preDefenseLinked) preDefenseLinkedCount += 1;
        }
    }

    fs.mkdirSync(GENERATED_DIR, { recursive: true });
    const manifest = {
        updatedAt: new Date().toISOString(),
        semesterId: semester.id,
        semesterCode: semester.code,
        publicVideoUrl: videoUrl,
        fixtureDir: UPLOAD_FIXTURE_DIR,
        files: uploadedMeta,
        stats: {
            totalRegistrations: registrations.length,
            bm03LinkedCount,
            preDefenseLinkedCount,
        },
    };
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');

    console.log(JSON.stringify(manifest.stats, null, 2));
    console.log(`[syncSharedStorage] Manifest written to ${MANIFEST_PATH}`);
}

main()
    .catch((err) => {
        console.error('[syncSharedStorage] FAILED:', err);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const prismaClient = require('../config/database');
const { storageAdapter: defaultStorageAdapter } = require('../storage/supabaseStorageAdapter');
const { getAssetPolicy, STORED_DOCUMENT_TYPES } = require('../storage/assetPolicyCatalog');
const { buildObjectPath } = require('../storage/objectPathBuilder');
const { buildAcademicStoragePath } = require('../utils/storagePathBuilder');
const { inspectFile } = require('../storage/fileInspector');
const { createTempFilePath, cleanupTempFile } = require('../storage/tempFileManager');
const {
    MAX_UPLOAD_BYTES,
    TUS_THRESHOLD_BYTES,
    TUS_CHUNK_BYTES,
    getStorageTusEndpoint,
} = require('../config/storageConfig');
const { auditLog } = require('./auditLogService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');

class StoredAssetServiceError extends Error {
    constructor(message, code = 'STORED_ASSET_ERROR', statusCode = 400) {
        super(message);
        this.name = 'StoredAssetServiceError';
        this.code = code;
        this.statusCode = statusCode;
    }
}

const mapBucketToEnum = (bucket) => {
    switch (bucket) {
        case 'cong-khai': return 'CONG_KHAI';
        case 'hoc-vu': return 'HOC_VU';
        case 'ca-nhan': return 'CA_NHAN';
        case 'tam': return 'TAM';
        default: return 'HOC_VU';
    }
};

const mapEnumToBucket = (bucketEnum) => {
    switch (bucketEnum) {
        case 'CONG_KHAI': return 'cong-khai';
        case 'HOC_VU': return 'hoc-vu';
        case 'CA_NHAN': return 'ca-nhan';
        case 'TAM': return 'tam';
        default: return 'hoc-vu';
    }
};

const DOWNLOAD_DOCUMENT_TYPE_LABEL_MAP = Object.freeze({
    REPORT_PDF: 'BaoCaoPDF',
    REPORT_WORD: 'BaoCaoWord',
    SLIDE_PPTX: 'Slide',
    SOURCE_ZIP: 'MaNguon',
    CLEARANCE_CERTIFICATE: 'GiayXacNhan',
    BM01: 'BM01',
    BM02: 'BM02',
    BM02_A: 'BM02A',
    BM02A: 'BM02A',
    BM03: 'BM03',
    BM04: 'BM04',
    BM05: 'BM05',
    CHECKPOINT_EVIDENCE: 'MinhChungTienDo',
    ASSIGNMENT_DECISION: 'QuyetDinhGiaoDeTai',
    ADJUSTMENT_APPENDIX: 'PhuLucDieuChinhTen',
    COUNCIL_DOCUMENT: 'TaiLieuHoiDong',
    DEMO_VIDEO: 'VideoDemo',
});

const stripVietnameseToAscii = (input) => {
    if (input === null || input === undefined) return '';
    return String(input)
        .replace(/[đĐ\u0111\u0110]/g, (ch) => (ch === 'Đ' || ch === '\u0110' ? 'D' : 'd'))
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .normalize('NFC');
};

const toAsciiPascalCase = (input) => {
    const ascii = stripVietnameseToAscii(input);
    const tokens = ascii.split(/[^A-Za-z0-9]+/).filter(Boolean);
    return tokens
        .map((token) => token.charAt(0).toUpperCase() + token.slice(1))
        .join('');
};

const sanitizeAsciiFileName = (rawName, fallbackExt = '') => {
    const baseName = path.basename(String(rawName || '').trim());
    if (!baseName) {
        return fallbackExt ? `download.${fallbackExt}` : 'download';
    }
    const parsed = path.parse(baseName);
    const cleanStem = stripVietnameseToAscii(parsed.name)
        .replace(/[^A-Za-z0-9._-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '') || 'download';
    const rawExt = (parsed.ext || (fallbackExt ? `.${fallbackExt}` : ''))
        .replace(/^\.+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
    return rawExt ? `${cleanStem}.${rawExt}` : cleanStem;
};

/**
 * Build standardized ASCII-safe download filename:
 * `{MSSV}_{HoTenKhongDau}_{LoaiTaiLieu}.{ext}` when tied to a student record,
 * otherwise falls back to `asset.normalizedName` or sanitized `asset.originalName`.
 */
const buildStandardDownloadFileName = (asset = {}, context = {}) => {
    const student =
        context?.student
        || context?.registration?.student
        || asset?.registration?.student
        || asset?.ownerUser
        || null;

    const rawCode = student?.code || student?.studentCode || context?.studentCode || '';
    const studentCode = stripVietnameseToAscii(rawCode)
        .trim()
        .replace(/[^A-Za-z0-9_-]+/g, '');
    const studentName = toAsciiPascalCase(student?.fullName || student?.name || context?.studentName || '');

    const rawDocType = String(context?.documentType || asset?.documentType || '').trim().toUpperCase();
    const docLabel = DOWNLOAD_DOCUMENT_TYPE_LABEL_MAP[rawDocType]
        || toAsciiPascalCase(rawDocType)
        || 'TaiLieu';

    const rawExt = asset?.extension
        || path.extname(asset?.originalName || asset?.normalizedName || asset?.objectKey || '');
    const cleanExt = String(rawExt || '')
        .trim()
        .replace(/^\.+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

    if (studentCode || studentName) {
        const stem = [studentCode, studentName, docLabel].filter(Boolean).join('_');
        return cleanExt ? `${stem}.${cleanExt}` : stem;
    }

    if (asset?.normalizedName && String(asset.normalizedName).trim()) {
        return sanitizeAsciiFileName(asset.normalizedName, cleanExt);
    }

    if (asset?.originalName && String(asset.originalName).trim()) {
        return sanitizeAsciiFileName(asset.originalName, cleanExt);
    }

    return cleanExt ? `${docLabel}.${cleanExt}` : docLabel;
};

class StoredAssetService {
    constructor({ prisma, storageAdapter } = {}) {
        this.prisma = prisma || prismaClient;
        this.storageAdapter = storageAdapter || defaultStorageAdapter;
    }

    _formatAssetDTO(asset) {
        if (!asset) return null;
        return {
            id: asset.id,
            bucket: asset.bucket,
            objectKey: asset.objectKey,
            originalName: asset.originalName,
            normalizedName: asset.normalizedName,
            extension: asset.extension,
            declaredMime: asset.declaredMime,
            detectedMime: asset.detectedMime,
            sizeBytes: asset.sizeBytes != null ? String(asset.sizeBytes) : '0',
            sha256: asset.sha256,
            ownerUserId: asset.ownerUserId,
            uploadedById: asset.uploadedById,
            registrationId: asset.registrationId,
            semesterId: asset.semesterId,
            projectCatalogId: asset.projectCatalogId,
            documentType: asset.documentType,
            version: asset.version,
            visibility: asset.visibility,
            scanStatus: asset.scanStatus,
            status: asset.status,
            createdAt: asset.createdAt,
            updatedAt: asset.updatedAt,
        };
    }

    _isAcademicDocument(documentType, resourceContext = {}, policy = null) {
        const normalizedType = String(documentType || '').trim().toUpperCase();
        if (
            !normalizedType ||
            normalizedType === STORED_DOCUMENT_TYPES.USER_AVATAR ||
            normalizedType === 'AVATAR' ||
            normalizedType === STORED_DOCUMENT_TYPES.TEMP_STAGING ||
            normalizedType.startsWith('PORTAL_')
        ) {
            return false;
        }

        if (resourceContext?.registrationId) {
            return true;
        }

        const resolvedPolicy = policy || getAssetPolicy(documentType);
        return resolvedPolicy?.bucket === 'hoc-vu';
    }

    _sanitizeResourceContext(documentType, resourceContext = {}, actorId = null) {
        const sanitized = { ...(resourceContext || {}) };
        const normalizedType = String(documentType || '').trim().toUpperCase();
        if (
            (normalizedType === STORED_DOCUMENT_TYPES.USER_AVATAR || normalizedType === 'AVATAR') &&
            actorId != null
        ) {
            sanitized.userId = actorId;
        }
        return sanitized;
    }

    async _buildTargetObjectPath({ documentType, assetId, extension, resourceContext = {}, actorId = null }) {
        const safeContext = this._sanitizeResourceContext(documentType, resourceContext, actorId);
        const policy = getAssetPolicy(documentType);
        if (!this._isAcademicDocument(documentType, safeContext, policy)) {
            return buildObjectPath({
                documentType,
                uuid: assetId,
                extension,
                context: safeContext,
            });
        }

        let registration = null;
        let fallbackUser = null;
        let fallbackSemester = null;
        let fallbackCatalog = null;

        const registrationId = resourceContext?.registrationId ? Number(resourceContext.registrationId) : null;
        if (
            registrationId &&
            Number.isInteger(registrationId) &&
            registrationId > 0 &&
            typeof this.prisma?.topicRegistration?.findUnique === 'function'
        ) {
            try {
                registration = await this.prisma.topicRegistration.findUnique({
                    where: { id: registrationId },
                    include: {
                        student: { select: { id: true, code: true, fullName: true } },
                        semester: { select: { id: true, code: true, name: true, startDate: true } },
                        topic: {
                            select: {
                                projectCatalog: { select: { code: true } },
                            },
                        },
                    },
                });
            } catch {
                registration = null;
            }
        }

        const numericActorId = actorId && Number.isInteger(Number(actorId)) && Number(actorId) > 0
            ? Number(actorId)
            : null;
        if (
            !registration?.student &&
            numericActorId &&
            typeof this.prisma?.user?.findUnique === 'function'
        ) {
            try {
                fallbackUser = await this.prisma.user.findUnique({
                    where: { id: numericActorId },
                    select: { id: true, code: true, fullName: true },
                });
            } catch {
                fallbackUser = null;
            }
        }

        const semesterId = resourceContext?.semesterId ? Number(resourceContext.semesterId) : null;
        if (
            !registration?.semester &&
            semesterId &&
            Number.isInteger(semesterId) &&
            semesterId > 0 &&
            typeof this.prisma?.semester?.findUnique === 'function'
        ) {
            try {
                fallbackSemester = await this.prisma.semester.findUnique({
                    where: { id: semesterId },
                    select: { id: true, code: true, name: true, startDate: true },
                });
            } catch {
                fallbackSemester = null;
            }
        }

        const projectCatalogId = resourceContext?.projectCatalogId ? Number(resourceContext.projectCatalogId) : null;
        if (
            !registration?.topic?.projectCatalog &&
            projectCatalogId &&
            Number.isInteger(projectCatalogId) &&
            projectCatalogId > 0 &&
            typeof this.prisma?.projectCatalog?.findUnique === 'function'
        ) {
            try {
                fallbackCatalog = await this.prisma.projectCatalog.findUnique({
                    where: { id: projectCatalogId },
                    select: { code: true },
                });
            } catch {
                fallbackCatalog = null;
            }
        }

        let semesterInfo = registration?.semester || fallbackSemester || null;
        if (
            !semesterInfo &&
            (resourceContext?.academicYear || resourceContext?.semester != null || resourceContext?.semesterNumber != null)
        ) {
            const semNum = resourceContext.semester ?? resourceContext.semesterNumber;
            semesterInfo = {
                academicYear: resourceContext.academicYear,
                code: typeof semNum === 'number' ? `HK${semNum}` : semNum,
            };
        }

        const student = registration?.student || fallbackUser || null;
        const projectCatalogCode =
            registration?.topic?.projectCatalog?.code ||
            fallbackCatalog?.code ||
            resourceContext?.projectCatalogCode ||
            resourceContext?.projectType ||
            'datn';

        const built = buildAcademicStoragePath({
            institute: resourceContext?.institute,
            semester: semesterInfo,
            projectCatalogCode,
            studentCode: student?.code || resourceContext?.studentCode,
            studentName: student?.fullName || resourceContext?.studentName,
            ownerUserId: student?.id || numericActorId || resourceContext?.ownerUserId,
            documentType,
            extension,
        });

        return {
            bucket: policy.bucket,
            objectKey: built.objectKey,
            fileName: built.fileName,
        };
    }

    async _assertIngestAuthorization({ documentType, resourceContext = {}, actor }) {
        const normalizedType = String(documentType || '').trim().toUpperCase();
        if (normalizedType === STORED_DOCUMENT_TYPES.TEMP_STAGING || normalizedType === 'TEMP_STAGING') {
            throw new StoredAssetServiceError(
                'Không được phép tải trực tiếp loại tài liệu tạm.',
                'FORBIDDEN',
                403
            );
        }

        if (!actor) return;

        if (normalizedType === STORED_DOCUMENT_TYPES.ASSIGNMENT_DECISION) {
            const canUploadDecision = hasAnyCapability(actor, [
                PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
                PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
            ]);
            if (!canUploadDecision) {
                throw new StoredAssetServiceError(
                    'Không có quyền tải lên tệp Quyết định hành chính.',
                    'FORBIDDEN',
                    403
                );
            }
        }

        if (normalizedType.startsWith('PORTAL_')) {
            const canManagePortal = hasAnyCapability(actor, [
                PERMISSIONS.PORTAL_CONTENT_MANAGE,
                PERMISSIONS.PUBLIC_ANNOUNCEMENT_MANAGE,
            ]);
            if (!canManagePortal) {
                throw new StoredAssetServiceError(
                    'Không có quyền tải tệp cổng thông tin.',
                    'FORBIDDEN',
                    403
                );
            }
        }

        const registrationId = resourceContext?.registrationId != null
            ? Number(resourceContext.registrationId)
            : null;
        if (registrationId !== null && Number.isInteger(registrationId) && registrationId > 0) {
            const hasOversight = hasAnyCapability(actor, [
                PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
                PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
                PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
                PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
            ]);
            if (!hasOversight) {
                const reg = await this.prisma.topicRegistration.findUnique({
                    where: { id: registrationId },
                    select: {
                        studentId: true,
                        topic: { select: { mentorId: true } },
                    },
                });
                const isOwner = Boolean(reg && (reg.studentId === actor.id || reg.topic?.mentorId === actor.id));
                if (!isOwner) {
                    throw new StoredAssetServiceError(
                        'Không có quyền tải tệp cho hồ sơ đăng ký này.',
                        'FORBIDDEN',
                        403
                    );
                }
            }
        }
    }

    /**
     * Ingest an asset via multipart upload (files <= 6MB).
     */
    async ingestAsset({ tempFile, documentType, resourceContext = {}, actor, uploadSessionId }) {
        await this._assertIngestAuthorization({ documentType, resourceContext, actor });

        if (!tempFile || !tempFile.path) {
            throw new StoredAssetServiceError('No valid file provided for ingestion', 'ASSET_FILE_MISSING', 400);
        }

        const rawActorId = actor?.id;
        const numericActorId = Number(rawActorId);
        if (!rawActorId || !Number.isInteger(numericActorId) || numericActorId <= 0) {
            throw new StoredAssetServiceError(
                'A valid positive integer uploadedById is required',
                'ASSET_ACTOR_REQUIRED',
                400
            );
        }

        // Check 6MB multipart threshold
        const fileSize = tempFile.size != null ? tempFile.size : fs.statSync(tempFile.path).size;
        if (fileSize > TUS_THRESHOLD_BYTES) {
            throw new StoredAssetServiceError(
                'File exceeds 6MB threshold; please use TUS resumable upload.',
                'ASSET_TUS_REQUIRED',
                422
            );
        }

        const policy = getAssetPolicy(documentType);

        // Inspect file
        const inspected = await inspectFile({
            path: tempFile.path,
            originalName: tempFile.originalname,
            declaredMime: tempFile.mimetype,
            policy,
        });

        const assetId = crypto.randomUUID();
        const sessionId = uploadSessionId || assetId;

        // 1. Build staging path in bucket 'tam'
        const staging = buildObjectPath({
            documentType: STORED_DOCUMENT_TYPES.TEMP_STAGING,
            uuid: assetId,
            extension: inspected.extension,
            context: {
                stage: 'cho-kiem-tra',
                uploadSessionId: sessionId,
            },
        });

        // 2. Upload file to bucket 'tam'
        const fileBuffer = fs.readFileSync(tempFile.path);
        await this.storageAdapter.upload({
            bucket: 'tam',
            objectKey: staging.objectKey,
            data: fileBuffer,
            contentType: inspected.detectedMime,
            upsert: false,
        });

        const safeResourceContext = this._sanitizeResourceContext(documentType, resourceContext, numericActorId);

        // 3. Build target path in destination bucket
        const target = await this._buildTargetObjectPath({
            documentType,
            assetId,
            extension: inspected.extension,
            resourceContext: safeResourceContext,
            actorId: numericActorId,
        });

        // 4. Move object from 'tam' to target bucket
        await this.storageAdapter.move({
            fromBucket: 'tam',
            fromKey: staging.objectKey,
            toBucket: target.bucket,
            toKey: target.objectKey,
            contentType: inspected.detectedMime,
        });

        // 5. Store canonical record in database
        try {
            const asset = await this.prisma.storedAsset.create({
                data: {
                    id: assetId,
                    bucket: mapBucketToEnum(target.bucket),
                    objectKey: target.objectKey,
                    originalName: tempFile.originalname,
                    normalizedName: path.basename(target.objectKey),
                    extension: inspected.extension,
                    declaredMime: tempFile.mimetype,
                    detectedMime: inspected.detectedMime,
                    sizeBytes: inspected.sizeBytes,
                    sha256: inspected.sha256,
                    ownerUserId: numericActorId,
                    uploadedById: numericActorId,
                    registrationId: resourceContext.registrationId ? Number(resourceContext.registrationId) : null,
                    semesterId: resourceContext.semesterId ? Number(resourceContext.semesterId) : null,
                    projectCatalogId: resourceContext.projectCatalogId ? Number(resourceContext.projectCatalogId) : null,
                    documentType,
                    version: resourceContext.version ? Number(resourceContext.version) : 1,
                    visibility: policy.visibility,
                    scanStatus: 'PASSED',
                    verifiedAt: new Date(),
                    status: 'ACTIVE',
                },
            });

            if (numericActorId) {
                auditLog(numericActorId, 'ASSET_INGEST', 'StoredAsset', asset.id, {
                    documentType,
                    objectKey: target.objectKey,
                });
            }

            return this._formatAssetDTO(asset);
        } catch (dbErr) {
            // DB failed after Storage move: enqueue cleanup job
            await this.prisma.storedAssetCleanupJob.create({
                data: {
                    bucket: mapBucketToEnum(target.bucket),
                    objectKey: target.objectKey,
                    reason: `Ingest DB failure: ${dbErr.message}`,
                },
            }).catch(() => {});

            throw dbErr;
        }
    }

    /**
     * Creates a TUS upload session for files > 6MB up to 50MB.
     */
    async createUploadSession({
        documentType,
        resourceContext = {},
        actor,
        originalName,
        declaredMime,
        sizeBytes,
        idempotencyKey,
    }) {
        await this._assertIngestAuthorization({ documentType, resourceContext, actor });

        const policy = getAssetPolicy(documentType);

        // Validate sizeBytes and check ceiling limits
        const size = typeof sizeBytes === 'number'
            ? sizeBytes
            : (typeof sizeBytes === 'string' && /^\d+$/.test(sizeBytes.trim()) ? Number(sizeBytes.trim()) : NaN);
        if (!Number.isSafeInteger(size) || size <= 0) {
            throw new StoredAssetServiceError(
                'Invalid file size: sizeBytes must be a positive safe integer',
                'ASSET_INVALID_SIZE',
                400
            );
        }

        if (size > MAX_UPLOAD_BYTES) {
            throw new StoredAssetServiceError(
                `File size (${size} bytes) exceeds maximum ceiling of 50 MB`,
                'ASSET_CEILING_EXCEEDED',
                413
            );
        }

        if (policy.maxBytes && size > policy.maxBytes) {
            throw new StoredAssetServiceError(
                `File size (${size} bytes) exceeds policy maxBytes (${policy.maxBytes} bytes)`,
                'ASSET_FILE_TOO_LARGE',
                413
            );
        }

        // Idempotency check
        if (idempotencyKey) {
            let existing = null;
            try {
                existing = await this.prisma.storedAssetUploadSession.findFirst({
                    where: {
                        idempotencyKey,
                        actorId: actor?.id || undefined,
                    },
                });
            } catch {
                // In case column does not exist in Prisma schema
            }

            if (existing && existing.status !== 'FAILED' && existing.status !== 'ABORTED' && new Date() < new Date(existing.expiresAt)) {
                const tusEndpoint = getStorageTusEndpoint(process.env.SUPABASE_URL || 'https://project.supabase.co');
                return {
                    sessionId: existing.id,
                    uploadEndpoint: tusEndpoint,
                    tusEndpoint,
                    chunkSizeBytes: TUS_CHUNK_BYTES,
                    stagingBucket: 'tam',
                    stagingObjectKey: existing.stagingPath || existing.stagingObjectKey,
                    expiresAt: existing.expiresAt,
                };
            }
        }

        const sessionId = crypto.randomUUID();
        const ext = path.extname(originalName || '').replace(/^\.+/, '') || 'bin';

        // Staging path in tam
        const staging = buildObjectPath({
            documentType: STORED_DOCUMENT_TYPES.TEMP_STAGING,
            uuid: crypto.randomUUID(),
            extension: ext,
            context: {
                stage: 'cho-kiem-tra',
                uploadSessionId: sessionId,
            },
        });

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

        const safeResourceContext = this._sanitizeResourceContext(documentType, resourceContext, actor?.id ?? null);

        // Create upload session in DB
        const session = await this.prisma.storedAssetUploadSession.create({
            data: {
                id: sessionId,
                actorId: actor?.id || null,
                documentType,
                resourceContext: {
                    ...(safeResourceContext || {}),
                    ...(idempotencyKey ? { idempotencyKey } : {}),
                },
                stagingBucket: 'TAM',
                stagingPath: staging.objectKey,
                transport: 'TUS',
                declaredSizeBytes: BigInt(size),
                declaredMime: declaredMime || 'application/octet-stream',
                originalName: originalName || 'file',
                status: 'CREATED',
                expiresAt,
            },
        });

        // Generate signed upload token bound strictly to stagingObjectKey
        const signedData = await this.storageAdapter.createSignedUploadUrl({
            bucket: 'tam',
            objectKey: staging.objectKey,
        });

        const tusEndpoint = getStorageTusEndpoint(process.env.SUPABASE_URL || 'https://project.supabase.co');

        return {
            sessionId: session.id,
            uploadEndpoint: tusEndpoint,
            tusEndpoint,
            chunkSizeBytes: TUS_CHUNK_BYTES,
            stagingBucket: 'tam',
            stagingObjectKey: staging.objectKey,
            token: signedData.token,
            url: signedData.url,
            expiresAt: session.expiresAt,
        };
    }

    /**
     * Finalizes a completed TUS upload session.
     */
    async finalizeUploadSession({ sessionId, actor }) {
        const session = await this.prisma.storedAssetUploadSession.findUnique({
            where: { id: sessionId },
        });

        if (!session) {
            throw new StoredAssetServiceError('Upload session not found', 'ASSET_SESSION_NOT_FOUND', 404);
        }

        // Idempotency: if already completed, return existing StoredAsset
        if (session.status === 'COMPLETED') {
            const existingAsset = await this.prisma.storedAsset.findUnique({
                where: { id: session.finalizedAssetId },
            });
            return this._formatAssetDTO(existingAsset);
        }

        // Ownership authorization
        const canManageOtherSession = hasAnyCapability(actor, [
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.USER_MANAGE,
        ]);
        if (session.actorId && actor && session.actorId !== actor.id && !canManageOtherSession) {
            throw new StoredAssetServiceError('You do not have permission to finalize this session', 'ASSET_SESSION_FORBIDDEN', 403);
        }

        if (session.status === 'ABORTED' || session.status === 'FAILED') {
            throw new StoredAssetServiceError(`Session is in invalid state: ${session.status}`, 'ASSET_SESSION_INVALID', 400);
        }

        if (new Date() > new Date(session.expiresAt)) {
            await this.prisma.storedAssetUploadSession.update({
                where: { id: sessionId },
                data: { status: 'EXPIRED' },
            });
            throw new StoredAssetServiceError('Upload session has expired', 'ASSET_SESSION_EXPIRED', 400);
        }

        // Verify staged object exists in storage
        const stat = await this.storageAdapter.stat({
            bucket: 'tam',
            objectKey: session.stagingPath,
        });

        if (!stat) {
            throw new StoredAssetServiceError('Staged upload object not found in temporary storage', 'ASSET_STAGING_OBJECT_INVALID', 400);
        }

        const policy = getAssetPolicy(session.documentType);
        const effectiveMaxBytes = policy?.maxBytes
            ? Math.min(MAX_UPLOAD_BYTES, policy.maxBytes)
            : MAX_UPLOAD_BYTES;
        if (stat && typeof stat.size === 'number' && stat.size > effectiveMaxBytes) {
            throw new StoredAssetServiceError(
                `Staged file size (${stat.size} bytes) exceeds maximum allowed limit (${effectiveMaxBytes} bytes)`,
                'ASSET_FILE_TOO_LARGE',
                413
            );
        }

        if (typeof this.prisma.storedAssetUploadSession?.updateMany === 'function') {
            const claimResult = await this.prisma.storedAssetUploadSession.updateMany({
                where: { id: sessionId, status: 'CREATED' },
                data: { status: 'FINALIZING' },
            });
            if (!claimResult || claimResult.count === 0) {
                throw new StoredAssetServiceError(
                    'Upload session is already being finalized or no longer in CREATED state',
                    'ASSET_SESSION_CONFLICT',
                    409
                );
            }
        } else {
            await this.prisma.storedAssetUploadSession.update({
                where: { id: sessionId },
                data: { status: 'FINALIZING' },
            });
        }

        // Download staged file from storage to inspect
        const tempPath = createTempFilePath(session.originalName ? path.extname(session.originalName) : 'tmp');
        try {
            const fileData = await this.storageAdapter.download({
                bucket: 'tam',
                objectKey: session.stagingPath,
            });

            let bufferData = fileData;
            if (typeof fileData.arrayBuffer === 'function') {
                const ab = await fileData.arrayBuffer();
                bufferData = Buffer.from(ab);
            }
            fs.writeFileSync(tempPath, bufferData);

            const inspected = await inspectFile({
                path: tempPath,
                originalName: session.originalName,
                declaredMime: session.declaredMime,
                policy,
            });

            const assetId = crypto.randomUUID();
            const target = await this._buildTargetObjectPath({
                documentType: session.documentType,
                assetId,
                extension: inspected.extension,
                resourceContext: session.resourceContext || {},
                actorId: session.actorId || actor?.id || null,
            });

            // Move object to target bucket
            await this.storageAdapter.move({
                fromBucket: 'tam',
                fromKey: session.stagingPath,
                toBucket: target.bucket,
                toKey: target.objectKey,
                contentType: inspected.detectedMime,
            });

            const rawFinalizeActorId = actor?.id || session.actorId;
            const numericFinalizeActorId = Number(rawFinalizeActorId);
            if (!rawFinalizeActorId || !Number.isInteger(numericFinalizeActorId) || numericFinalizeActorId <= 0) {
                throw new StoredAssetServiceError(
                    'A valid positive integer uploadedById is required',
                    'ASSET_ACTOR_REQUIRED',
                    400
                );
            }

            // Create StoredAsset and complete session in transaction
            const asset = await this.prisma.$transaction(async (tx) => {
                const created = await tx.storedAsset.create({
                    data: {
                        id: assetId,
                        bucket: mapBucketToEnum(target.bucket),
                        objectKey: target.objectKey,
                        originalName: session.originalName,
                        normalizedName: path.basename(target.objectKey),
                        extension: inspected.extension,
                        declaredMime: session.declaredMime,
                        detectedMime: inspected.detectedMime,
                        sizeBytes: inspected.sizeBytes,
                        sha256: inspected.sha256,
                        ownerUserId: Number.isInteger(Number(session.actorId)) ? Number(session.actorId) : numericFinalizeActorId,
                        uploadedById: numericFinalizeActorId,
                        registrationId: session.resourceContext?.registrationId ? Number(session.resourceContext.registrationId) : null,
                        semesterId: session.resourceContext?.semesterId ? Number(session.resourceContext.semesterId) : null,
                        projectCatalogId: session.resourceContext?.projectCatalogId ? Number(session.resourceContext.projectCatalogId) : null,
                        documentType: session.documentType,
                        version: session.resourceContext?.version ? Number(session.resourceContext.version) : 1,
                        visibility: policy.visibility,
                        scanStatus: 'PASSED',
                        verifiedAt: new Date(),
                        status: 'ACTIVE',
                    },
                });

                await tx.storedAssetUploadSession.update({
                    where: { id: sessionId },
                    data: {
                        status: 'COMPLETED',
                        finalizedAssetId: created.id,
                    },
                });

                return created;
            });

            if (numericFinalizeActorId) {
                auditLog(numericFinalizeActorId, 'ASSET_FINALIZE', 'StoredAsset', asset.id, {
                    sessionId,
                    documentType: session.documentType,
                });
            }

            return this._formatAssetDTO(asset);
        } finally {
            cleanupTempFile(tempPath);
        }
    }

    /**
     * Aborts an active upload session.
     */
    async abortUploadSession({ sessionId, actor }) {
        const session = await this.prisma.storedAssetUploadSession.findUnique({
            where: { id: sessionId },
        });

        if (!session) {
            throw new StoredAssetServiceError('Upload session not found', 'ASSET_SESSION_NOT_FOUND', 404);
        }

        const canAbortOtherSession = hasAnyCapability(actor, [
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.USER_MANAGE,
        ]);
        if (session.actorId && actor && session.actorId !== actor.id && !canAbortOtherSession) {
            throw new StoredAssetServiceError('You do not have permission to abort this session', 'ASSET_SESSION_FORBIDDEN', 403);
        }

        await this.prisma.storedAssetUploadSession.update({
            where: { id: sessionId },
            data: { status: 'ABORTED' },
        });

        // Enqueue cleanup job for staged object
        await this.prisma.storedAssetCleanupJob.create({
            data: {
                bucket: 'TAM',
                objectKey: session.stagingPath,
                reason: `Upload session aborted: ${sessionId}`,
            },
        }).catch(() => {});
    }

    /**
     * Creates a StoredAsset directly from an in-memory buffer (e.g. system-generated PDFs).
     */
    async createStoredAssetFromBuffer({ buffer, originalName, documentType, resourceContext = {}, actor }) {
        if (!buffer || !Buffer.isBuffer(buffer)) {
            throw new StoredAssetServiceError('Buffer is required', 'ASSET_BUFFER_REQUIRED', 400);
        }

        const rawActorId = actor?.id;
        const numericActorId = Number(rawActorId);
        if (!rawActorId || !Number.isInteger(numericActorId) || numericActorId <= 0) {
            throw new StoredAssetServiceError(
                'A valid positive integer uploadedById is required',
                'ASSET_ACTOR_REQUIRED',
                400
            );
        }

        const policy = getAssetPolicy(documentType);
        const tempPath = createTempFilePath(path.extname(originalName) || 'pdf');

        try {
            fs.writeFileSync(tempPath, buffer);

            const inspected = await inspectFile({
                path: tempPath,
                originalName,
                declaredMime: 'application/pdf',
                policy,
            });

            const assetId = crypto.randomUUID();
            const target = await this._buildTargetObjectPath({
                documentType,
                assetId,
                extension: inspected.extension,
                resourceContext,
                actorId: numericActorId,
            });

            // Upload directly to destination bucket
            await this.storageAdapter.upload({
                bucket: target.bucket,
                objectKey: target.objectKey,
                data: buffer,
                contentType: inspected.detectedMime,
                upsert: false,
            });

            const asset = await this.prisma.storedAsset.create({
                data: {
                    id: assetId,
                    bucket: mapBucketToEnum(target.bucket),
                    objectKey: target.objectKey,
                    originalName,
                    normalizedName: path.basename(target.objectKey),
                    extension: inspected.extension,
                    declaredMime: 'application/pdf',
                    detectedMime: inspected.detectedMime,
                    sizeBytes: inspected.sizeBytes,
                    sha256: inspected.sha256,
                    ownerUserId: numericActorId,
                    uploadedById: numericActorId,
                    registrationId: resourceContext.registrationId ? Number(resourceContext.registrationId) : null,
                    semesterId: resourceContext.semesterId ? Number(resourceContext.semesterId) : null,
                    projectCatalogId: resourceContext.projectCatalogId ? Number(resourceContext.projectCatalogId) : null,
                    documentType,
                    version: resourceContext.version ? Number(resourceContext.version) : 1,
                    visibility: policy.visibility,
                    scanStatus: 'PASSED',
                    verifiedAt: new Date(),
                    status: 'ACTIVE',
                },
            });

            return this._formatAssetDTO(asset);
        } finally {
            cleanupTempFile(tempPath);
        }
    }

    buildStandardDownloadFileName(asset, context = {}) {
        return buildStandardDownloadFileName(asset, context);
    }

    /**
     * Authorizes and generates download URL for an asset.
     */
    async getAssetDownload({ assetId, actor, context = {}, inline = false }) {
        const asset = await this.prisma.storedAsset.findUnique({
            where: { id: assetId },
        });

        if (!asset) {
            throw new StoredAssetServiceError('Asset not found', 'ASSET_NOT_FOUND', 404);
        }

        if (asset.bucket === 'TAM') {
            throw new StoredAssetServiceError('Access to temporary staging objects is strictly prohibited', 'ASSET_ACCESS_DENIED', 403);
        }

        if (asset.status === 'SOFT_DELETED' || asset.status === 'PURGED') {
            throw new StoredAssetServiceError('Asset has been deleted or purged', 'ASSET_GONE', 410);
        }

        if (asset.status !== 'ACTIVE') {
            throw new StoredAssetServiceError('Asset is not active', 'ASSET_NOT_ACTIVE', 400);
        }

        // Public visibility: return public URL
        if (asset.visibility === 'PUBLIC') {
            const publicUrl = this.storageAdapter.getPublicUrl({
                bucket: 'cong-khai',
                objectKey: asset.objectKey,
            });
            const downloadFileName = buildStandardDownloadFileName(asset, context);

            return {
                url: publicUrl,
                expiresAt: null,
                fileName: downloadFileName,
                visibility: 'PUBLIC',
            };
        }

        // Private visibility: requires authentication and authorization
        if (!actor) {
            throw new StoredAssetServiceError('Authentication required to access private asset', 'AUTH_REQUIRED', 401);
        }

        const isOwner = asset.ownerUserId === actor.id || asset.uploadedById === actor.id;
        const isPrivileged = hasAnyCapability(actor, [
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
            PERMISSIONS.ARCHIVE_EXPORT,
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
            PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
            PERMISSIONS.USER_MANAGE,
        ]);

        let reg = null;
        if (
            asset.registrationId
            && ((!isOwner && !isPrivileged) || !context?.student)
            && typeof this.prisma?.topicRegistration?.findUnique === 'function'
        ) {
            reg = await this.prisma.topicRegistration.findUnique({
                where: { id: asset.registrationId },
                include: {
                    student: { select: { id: true, code: true, fullName: true } },
                    topic: true,
                    council: { include: { members: true } },
                    outlineCouncil: { include: { members: true } },
                    defenseCouncil: { include: { members: true } },
                },
            });
        }

        if (!isOwner && !isPrivileged) {
            let hasContextAccess = false;
            if (asset.registrationId && reg) {
                const allCouncilMembers = [
                    ...(reg?.council?.members || []),
                    ...(reg?.outlineCouncil?.members || []),
                    ...(reg?.defenseCouncil?.members || []),
                ];
                const isCouncilMember = allCouncilMembers.some(
                    (m) => m && m.isActive !== false && m.lecturerId === actor.id
                );
                if (reg?.studentId === actor.id || reg?.topic?.mentorId === actor.id || isCouncilMember) {
                    hasContextAccess = true;
                }
            }
            if (
                !hasContextAccess
                && asset.documentType === 'ASSIGNMENT_DECISION'
                && typeof this.prisma?.topicAssignmentDecision?.findFirst === 'function'
            ) {
                const matchingDecision = await this.prisma.topicAssignmentDecision.findFirst({
                    where: {
                        assetId: asset.id,
                        status: 'PUBLISHED',
                        items: {
                            some: {
                                registration: {
                                    OR: [
                                        { studentId: actor.id },
                                        { topic: { mentorId: actor.id } },
                                    ],
                                },
                            },
                        },
                    },
                    select: { id: true },
                });
                if (matchingDecision) {
                    hasContextAccess = true;
                }
            }
            if (!hasContextAccess) {
                throw new StoredAssetServiceError('Forbidden asset download', 'FORBIDDEN', 403);
            }
        }

        const resolvedStudent = context?.student || context?.registration?.student || reg?.student || null;
        const downloadFileName = buildStandardDownloadFileName(asset, {
            ...(context || {}),
            student: resolvedStudent,
        });

        const bucketName = mapEnumToBucket(asset.bucket);
        const INLINE_PREVIEWABLE_MIMES = new Set([
            'application/pdf',
            'video/mp4',
            'video/webm',
            'video/quicktime',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/vnd.ms-powerpoint',
            'image/png',
            'image/jpeg',
            'image/webp',
        ]);
        const allowInline = Boolean(inline) && INLINE_PREVIEWABLE_MIMES.has(asset.detectedMime);
        const signed = await this.storageAdapter.createSignedUrl({
            bucket: bucketName,
            objectKey: asset.objectKey,
            expiresInSeconds: 600,
            ...(allowInline ? {} : { download: downloadFileName }),
        });

        const numericActorId = actor?.id && Number.isInteger(Number(actor.id)) ? Number(actor.id) : null;
        if (numericActorId) {
            auditLog(numericActorId, 'ASSET_DOWNLOAD', 'StoredAsset', asset.id, {
                documentType: asset.documentType,
                objectKey: asset.objectKey,
                downloadFileName,
            });
        }

        const expiresAt = new Date(Date.now() + 600 * 1000).toISOString();

        return {
            url: signed.signedUrl,
            expiresAt,
            fileName: downloadFileName,
            visibility: 'PRIVATE',
            inline: Boolean(inline),
        };
    }

    /**
     * Replaces an asset with a new version, retaining the old asset for 7 days.
     */
    async replaceAsset({ oldAssetId, newAssetId, actor }) {
        const oldAsset = await this.prisma.storedAsset.findUnique({ where: { id: oldAssetId } });
        if (!oldAsset) {
            throw new StoredAssetServiceError('Old asset not found', 'ASSET_NOT_FOUND', 404);
        }

        const retentionUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

        await this.prisma.storedAsset.update({
            where: { id: oldAssetId },
            data: {
                status: 'REPLACED',
                retentionUntil,
                replacedById: newAssetId,
            },
        });
    }

    /**
     * Soft deletes an asset.
     */
    async softDeleteAsset({ assetId, actor }) {
        await this.prisma.storedAsset.update({
            where: { id: assetId },
            data: {
                status: 'SOFT_DELETED',
                deletedAt: new Date(),
            },
        });
    }

    /**
     * Verifies that an asset exists, is active, belongs to the actor, and matches expected policy.
     */
    async assertAssetAccess({
        assetId,
        actorId,
        expectedDocumentTypes = null,
        expectedBucket = null,
        allowedStatuses = ['ACTIVE'],
        prismaClientOverride = null,
    }) {
        if (!assetId) {
            throw new StoredAssetServiceError('Asset ID is required', 'ASSET_ID_REQUIRED', 400);
        }

        const db = prismaClientOverride || this.prisma;
        const asset = await db.storedAsset.findUnique({
            where: { id: assetId },
        });

        if (!asset) {
            throw new StoredAssetServiceError('Asset not found', 'ASSET_NOT_FOUND', 404);
        }

        const validStatuses = Array.isArray(allowedStatuses) ? allowedStatuses : [allowedStatuses];
        if (!validStatuses.includes(asset.status)) {
            throw new StoredAssetServiceError('Asset is not active', 'ASSET_NOT_ACTIVE', 400);
        }

        if (expectedBucket) {
            const expectedBuckets = Array.isArray(expectedBucket) ? expectedBucket : [expectedBucket];
            const matchesBucket = expectedBuckets.some((bucket) => {
                const expectedEnum = mapBucketToEnum(bucket);
                return asset.bucket === expectedEnum || asset.bucket === bucket;
            });
            if (!matchesBucket) {
                throw new StoredAssetServiceError('Invalid asset bucket', 'INVALID_ASSET_BUCKET', 400);
            }
        }

        if (actorId !== null && actorId !== undefined && asset.ownerUserId !== actorId && asset.uploadedById !== actorId) {
            throw new StoredAssetServiceError('Unauthorized asset access', 'FORBIDDEN', 403);
        }

        if (expectedDocumentTypes) {
            const types = Array.isArray(expectedDocumentTypes) ? expectedDocumentTypes : [expectedDocumentTypes];
            if (!types.includes(asset.documentType)) {
                throw new StoredAssetServiceError('Invalid document type for this submission', 'INVALID_DOCUMENT_TYPE', 400);
            }
        }

        return asset;
    }

    /**
     * Verifies that an asset is a valid portal asset owned by the actor (when provided)
     * and eligible for portal linking/promotion without hijacking private or deleted files.
     */
    async assertPortalAssetAccess({
        assetId,
        actorId = null,
        expectedDocumentTypes = [
            STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
            STORED_DOCUMENT_TYPES.PORTAL_IMAGE,
            STORED_DOCUMENT_TYPES.PORTAL_TEMPLATE,
        ],
        tx = null,
    }) {
        const allowedPortalTypes = new Set([
            STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
            STORED_DOCUMENT_TYPES.PORTAL_IMAGE,
            STORED_DOCUMENT_TYPES.PORTAL_TEMPLATE,
        ]);
        const requestedTypes = Array.isArray(expectedDocumentTypes)
            ? expectedDocumentTypes.filter((t) => allowedPortalTypes.has(t))
            : (allowedPortalTypes.has(expectedDocumentTypes) ? [expectedDocumentTypes] : []);
        const effectiveTypes = requestedTypes.length > 0 ? requestedTypes : Array.from(allowedPortalTypes);

        const asset = await this.assertAssetAccess({
            assetId,
            actorId,
            expectedDocumentTypes: effectiveTypes,
            expectedBucket: ['CONG_KHAI', 'TAM'],
            allowedStatuses: ['ACTIVE', 'STAGED'],
            prismaClientOverride: tx,
        });

        if (asset.bucket === 'TAM' && asset.status !== 'STAGED') {
            throw new StoredAssetServiceError('Staged portal asset is not in STAGED status', 'ASSET_NOT_ACTIVE', 400);
        }

        if (asset.bucket === 'CONG_KHAI' && asset.status !== 'ACTIVE') {
            throw new StoredAssetServiceError('Public portal asset is not active', 'ASSET_NOT_ACTIVE', 400);
        }

        return asset;
    }
}

const defaultStoredAssetService = new StoredAssetService();

module.exports = {
    StoredAssetService,
    storedAssetService: defaultStoredAssetService,
    StoredAssetServiceError,
    buildStandardDownloadFileName,
};

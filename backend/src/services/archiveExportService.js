const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const archiver = require('archiver');
const ExcelJS = require('exceljs');
const prismaClient = require('../config/database');
const archivalWorkflowService = require('./archivalWorkflowService');
const { buildStandardDownloadFileName } = require('./storedAssetService');
const { storageAdapter: defaultStorageAdapter } = require('../storage/supabaseStorageAdapter');
const { STORAGE_BUCKETS } = require('../config/storageConfig');
const { computeFileSha256 } = require('../storage/fileInspector');
const { safeNotify } = require('./notificationService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const { WorkflowTransitionError } = require('./registrationTransitionService');

const ARCHIVE_ZIP_SYNC_THRESHOLD = 25;
const MAX_CONCURRENT_ZIP_JOBS = 1;
const MAX_EXPORT_JOBS_PER_DAY = 3;
const EXPORT_JOB_TTL_MS = 24 * 60 * 60 * 1000;
const STORAGE_DOWNLOAD_CONCURRENCY = 3;

const VALID_EXPORT_SCOPES = Object.freeze(['SINGLE', 'SELECTED', 'COUNCIL', 'SEMESTER']);
const VALID_EXPORT_DOCUMENT_TYPES = Object.freeze([
    'REPORT_PDF',
    'REPORT_WORD',
    'SLIDE_PPTX',
    'BM03',
    'BM04',
    'CLEARANCE_CERTIFICATE',
]);

const FORMULA_INJECTION_REGEX = /^[=+\-@\t\r]/;
const ASSET_DOWNLOAD_PATH_REGEX = /\/api\/assets\/([A-Za-z0-9-]+)\/download/;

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

const sanitizeExcelCell = (value) => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : '';
    }
    if (typeof value === 'boolean' || value instanceof Date) {
        return value;
    }
    const str = String(value);
    if (FORMULA_INJECTION_REGEX.test(str)) {
        return `'${str}`;
    }
    return str;
};

const sanitizeDownloadFileName = (rawName, fallback = 'export') => {
    const cleaned = stripVietnameseToAscii(String(rawName || fallback))
        .replace(/[\r\n"]/g, '')
        .replace(/[^A-Za-z0-9._-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned || fallback;
};

const sanitizeFolderSegment = (rawValue, fallback = 'KhongXacDinh') => {
    const cleaned = stripVietnameseToAscii(String(rawValue || ''))
        .trim()
        .replace(/\.\.+/g, '_')
        .replace(/[^A-Za-z0-9_-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '');
    return cleaned || fallback;
};

const mapEnumToBucket = (bucketEnum) => {
    switch (bucketEnum) {
        case 'CONG_KHAI': return STORAGE_BUCKETS.PUBLIC;
        case 'HOC_VU': return STORAGE_BUCKETS.ACADEMIC;
        case 'CA_NHAN': return STORAGE_BUCKETS.PERSONAL;
        case 'TAM': return STORAGE_BUCKETS.TEMP;
        default: return STORAGE_BUCKETS.ACADEMIC;
    }
};

const getArchiveZipSyncThreshold = (options = {}) => {
    const raw = options.syncThreshold ?? process.env.ARCHIVE_ZIP_SYNC_THRESHOLD;
    const parsed = Number.parseInt(raw, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : ARCHIVE_ZIP_SYNC_THRESHOLD;
};

/**
 * Program Director (GIAM_DOC_CHUONG_TRINH) or Technical Admin authority check for cross-user export job access.
 * Deliberately excludes non-creator THU_KY accounts to prevent IDOR.
 */
const hasDeanOrAdminExportAuthority = (user) => {
    if (!user) return false;
    const groups = Array.isArray(user.permissionGroups) ? user.permissionGroups : [];
    if (groups.includes('GIAM_DOC_CHUONG_TRINH') || groups.includes('QUAN_TRI_VIEN')) {
        return true;
    }
    return hasAnyCapability(user, [
        PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN,
        PERMISSIONS.USER_MANAGE,
    ]);
};

const canAccessExportJob = (user, job) => {
    if (!user || !job) return false;
    if (job.requestedById === user.id) return true;
    return hasDeanOrAdminExportAuthority(user);
};

const serializeExportJob = (job, extra = {}) => {
    if (!job) return null;
    const { resultAsset, ...rest } = job;
    return {
        ...rest,
        fileSizeBytes: job.fileSizeBytes != null ? Number(job.fileSizeBytes) : null,
        resultAsset: resultAsset
            ? {
                id: resultAsset.id,
                bucket: resultAsset.bucket,
                objectKey: resultAsset.objectKey,
                originalName: resultAsset.originalName,
            }
            : null,
        ...extra,
    };
};

const runWithConcurrency = async (items, concurrency, worker) => {
    if (!Array.isArray(items) || items.length === 0) return [];
    const limit = Math.max(1, Math.min(Number(concurrency) || 1, items.length));
    const results = new Array(items.length);
    let nextIndex = 0;

    const runWorker = async () => {
        while (nextIndex < items.length) {
            const currentIndex = nextIndex;
            nextIndex += 1;
            results[currentIndex] = await worker(items[currentIndex], currentIndex);
        }
    };

    await Promise.all(Array.from({ length: limit }, () => runWorker()));
    return results;
};

const toBuffer = async (data) => {
    if (!data) {
        throw new Error('Empty file data from storage');
    }
    if (Buffer.isBuffer(data)) return data;
    if (data instanceof Uint8Array) return Buffer.from(data);
    if (data instanceof ArrayBuffer) return Buffer.from(data);
    if (typeof data.arrayBuffer === 'function') {
        const arrBuf = await data.arrayBuffer();
        return Buffer.from(arrBuf);
    }
    if (typeof data === 'string') return Buffer.from(data);
    if (typeof data.pipe === 'function') {
        return new Promise((resolve, reject) => {
            const chunks = [];
            data.on('data', (chunk) => chunks.push(chunk));
            data.on('end', () => resolve(Buffer.concat(chunks)));
            data.on('error', reject);
        });
    }
    throw new Error('Unsupported data type returned from storage');
};

const MANIFEST_COLUMNS = Object.freeze([
    { header: 'STT', key: 'stt', width: 6 },
    { header: 'MSSV', key: 'studentCode', width: 16 },
    { header: 'Họ và tên', key: 'fullName', width: 24 },
    { header: 'Lớp', key: 'className', width: 16 },
    { header: 'Hội đồng bảo vệ', key: 'councilName', width: 24 },
    { header: 'Tên đề tài', key: 'topicTitle', width: 38 },
    { header: 'GVHD', key: 'mentorName', width: 22 },
    { header: 'Điểm tổng kết', key: 'finalScore', width: 14 },
    { header: 'Trạng thái lưu chiểu', key: 'submissionState', width: 24 },
    { header: 'Báo cáo PDF', key: 'reportPdf', width: 22 },
    { header: 'Báo cáo Word', key: 'reportWord', width: 22 },
    { header: 'Slide', key: 'slide', width: 22 },
    { header: 'Link Video demo', key: 'demoVideoUrl', width: 32 },
    { header: 'Link Mã nguồn', key: 'sourceCodeUrl', width: 32 },
    { header: 'Duyệt GVHD (Tầng 1)', key: 'mentorReviewStatus', width: 20 },
    { header: 'Duyệt Thư ký (Tầng 2)', key: 'academicAffairsReviewStatus', width: 22 },
    { header: 'Số Giấy xác nhận (Tầng 3)', key: 'certificateNumber', width: 24 },
    { header: 'Hạn nộp lưu chiểu', key: 'windowClosesAt', width: 16 },
    { header: 'Ghi chú', key: 'notes', width: 32 },
]);

/**
 * Shared ExcelJS workbook builder for both GET /api/archives/export-excel
 * and embedded DanhMucLuuChieu_{MaHocKy}.xlsx inside ZIP exports.
 */
function buildArchiveManifestWorkbook(rows = [], semesterCode = 'TatCa') {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Hệ thống Quản lý Đồ án - Viện Công nghệ Số';
    workbook.created = new Date();

    const safeSheetCode = sanitizeFolderSegment(semesterCode, 'LuuChieu').slice(0, 20);
    const worksheet = workbook.addWorksheet(`DanhMuc_${safeSheetCode}`.slice(0, 31));

    worksheet.columns = MANIFEST_COLUMNS.map((col) => ({
        header: col.header,
        key: col.key,
        width: col.width,
    }));

    const headerRow = worksheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A8A' },
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

    (Array.isArray(rows) ? rows : []).forEach((row, index) => {
        const archive = row.archive || null;
        const hasPdf = row.documentSummary?.hasPdf
            ?? Boolean(row.reportPdfFileUrl || row.reportFileUrl || archive?.reportPdfFileUrl || archive?.reportFileUrl);
        const hasWord = row.documentSummary?.hasWord
            ?? Boolean(row.reportWordFileUrl || archive?.reportWordFileUrl);
        const hasSlide = row.documentSummary?.hasSlide
            ?? Boolean(row.slideFileUrl || archive?.slideFileUrl);

        const rawScore = row.defenseResult?.finalScore;
        let finalScoreVal = '';
        if (rawScore !== null && rawScore !== undefined && rawScore !== '') {
            const num = Number(rawScore);
            finalScoreVal = Number.isFinite(num) ? num : sanitizeExcelCell(rawScore);
        }

        const windowClosesAt = row.windowClosesAt
            || row.deadlineSummary?.timeWindows?.windowClosesAt
            || archive?.windowClosesAt
            || null;
        let formattedDeadline = '';
        if (windowClosesAt) {
            const parsedDate = new Date(windowClosesAt);
            formattedDeadline = Number.isNaN(parsedDate.getTime())
                ? sanitizeExcelCell(windowClosesAt)
                : parsedDate.toISOString().slice(0, 10);
        }

        const rawNote = archive?.academicAffairsReviewNotes
            || archive?.mentorReviewNotes
            || archive?.reviewerNotes
            || archive?.windowReopenReason
            || '';

        worksheet.addRow({
            stt: index + 1,
            studentCode: sanitizeExcelCell(row.student?.code || row.student?.studentCode || ''),
            fullName: sanitizeExcelCell(row.student?.fullName || ''),
            className: sanitizeExcelCell(row.student?.className || row.student?.department || ''),
            councilName: sanitizeExcelCell(row.defenseCouncil?.name || row.registration?.defenseCouncil?.name || ''),
            topicTitle: sanitizeExcelCell(row.topic?.title || row.topic?.originalTitle || ''),
            mentorName: sanitizeExcelCell(row.mentor?.fullName || ''),
            finalScore: finalScoreVal,
            submissionState: sanitizeExcelCell(row.submissionState || row.status || 'NOT_SUBMITTED'),
            reportPdf: sanitizeExcelCell(hasPdf ? (row.reportPdfFileName || row.reportFileName || archive?.reportPdfFileName || archive?.reportFileName || 'Đã nộp') : 'Thiếu'),
            reportWord: sanitizeExcelCell(hasWord ? (row.reportWordFileName || archive?.reportWordFileName || 'Đã nộp') : 'Thiếu'),
            slide: sanitizeExcelCell(hasSlide ? (row.slideFileName || archive?.slideFileName || 'Đã nộp') : 'Thiếu'),
            demoVideoUrl: sanitizeExcelCell(row.demoVideoUrl || archive?.demoVideoUrl || ''),
            sourceCodeUrl: sanitizeExcelCell(row.sourceCodeUrl || archive?.sourceCodeUrl || ''),
            mentorReviewStatus: sanitizeExcelCell(row.mentorReviewStatus || archive?.mentorReviewStatus || 'PENDING'),
            academicAffairsReviewStatus: sanitizeExcelCell(row.academicAffairsReviewStatus || archive?.academicAffairsReviewStatus || 'PENDING'),
            certificateNumber: sanitizeExcelCell(row.certificateNumber || archive?.certificateNumber || ''),
            windowClosesAt: formattedDeadline,
            notes: sanitizeExcelCell(rawNote),
        });
    });

    worksheet.views = [{ state: 'frozen', ySplit: 1 }];
    worksheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: MANIFEST_COLUMNS.length },
    };

    return workbook;
}

async function resolveSemesterCode({ rows = [], semesterId = null, db = prismaClient } = {}) {
    const parsedSemesterId = Number.parseInt(semesterId, 10);
    if (Number.isInteger(parsedSemesterId) && parsedSemesterId > 0 && typeof db?.semester?.findUnique === 'function') {
        try {
            const semester = await db.semester.findUnique({
                where: { id: parsedSemesterId },
                select: { code: true, name: true },
            });
            if (semester?.code || semester?.name) {
                return sanitizeFolderSegment(semester.code || semester.name, 'HocKy');
            }
        } catch {
            // Fall through to row metadata
        }
    }

    const rowSemester = rows[0]?.topic?.semester || rows[0]?.registration?.topic?.semester || null;
    if (rowSemester?.code || rowSemester?.name) {
        return sanitizeFolderSegment(rowSemester.code || rowSemester.name, 'HocKy');
    }

    return 'TatCa';
}

function extractAssetIdFromUrl(fileUrl) {
    if (!fileUrl || typeof fileUrl !== 'string') return null;
    const match = fileUrl.match(ASSET_DOWNLOAD_PATH_REGEX);
    return match ? match[1] : null;
}

function resolveDocumentSourceForRow(row, docType) {
    const archive = row.archive || null;
    const versions = Array.isArray(archive?.documentVersions) ? archive.documentVersions : [];
    const findLatestVersion = (type) => versions.find((v) => v?.documentType === type) || null;

    switch (docType) {
        case 'REPORT_PDF': {
            const latest = findLatestVersion('REPORT_PDF');
            const fileUrl = latest?.fileUrl || archive?.reportPdfFileUrl || archive?.reportFileUrl || row.reportPdfFileUrl || row.reportFileUrl || null;
            const assetId = latest?.assetId || extractAssetIdFromUrl(fileUrl);
            return { assetId, fileUrl, fileName: latest?.fileName || archive?.reportPdfFileName || archive?.reportFileName || null };
        }
        case 'REPORT_WORD': {
            const latest = findLatestVersion('REPORT_WORD');
            const fileUrl = latest?.fileUrl || archive?.reportWordFileUrl || row.reportWordFileUrl || null;
            const assetId = latest?.assetId || extractAssetIdFromUrl(fileUrl);
            return { assetId, fileUrl, fileName: latest?.fileName || archive?.reportWordFileName || null };
        }
        case 'SLIDE_PPTX': {
            const latest = findLatestVersion('SLIDE_PPTX');
            const fileUrl = latest?.fileUrl || archive?.slideFileUrl || row.slideFileUrl || null;
            const assetId = latest?.assetId || extractAssetIdFromUrl(fileUrl);
            return { assetId, fileUrl, fileName: latest?.fileName || archive?.slideFileName || null };
        }
        case 'BM03': {
            const fileUrl = row.bm03Record?.finalPdfFileUrl || archive?.bm03FileUrl || null;
            const assetId = row.bm03Record?.finalPdfAssetId || extractAssetIdFromUrl(fileUrl);
            return { assetId, fileUrl, fileName: 'BM03.pdf' };
        }
        case 'BM04': {
            const fileUrl = row.bm04Evaluation?.finalPdfFileUrl || archive?.bm04FileUrl || null;
            const assetId = row.bm04Evaluation?.finalPdfAssetId || extractAssetIdFromUrl(fileUrl);
            return { assetId, fileUrl, fileName: 'BM04.pdf' };
        }
        case 'CLEARANCE_CERTIFICATE': {
            const fileUrl = archive?.certificatePdfUrl || row.certificatePdfUrl || null;
            const assetId = archive?.certificatePdfAssetId || extractAssetIdFromUrl(fileUrl);
            return { assetId, fileUrl, fileName: 'GiayXacNhan.pdf' };
        }
        default:
            return { assetId: null, fileUrl: null, fileName: null };
    }
}

function buildStudentFolderName(row) {
    const rawCode = row.student?.code || row.student?.studentCode || `REG${row.registrationId}`;
    const studentCode = sanitizeFolderSegment(rawCode, `REG${row.registrationId}`);
    const studentName = toAsciiPascalCase(row.student?.fullName || '');
    return studentName ? `${studentCode}_${studentName}` : studentCode;
}

function dedupeZipEntryPath(usedPaths, desiredPath) {
    if (!usedPaths.has(desiredPath)) {
        usedPaths.add(desiredPath);
        return desiredPath;
    }
    const parsed = path.posix.parse(desiredPath);
    let suffix = 2;
    let candidate = `${parsed.dir}/${parsed.name}_${suffix}${parsed.ext}`;
    while (usedPaths.has(candidate)) {
        suffix += 1;
        candidate = `${parsed.dir}/${parsed.name}_${suffix}${parsed.ext}`;
    }
    usedPaths.add(candidate);
    return candidate;
}

async function resolveExportRows(filters = {}, options = {}) {
    const {
        user = null,
        scope = 'SEMESTER',
        semesterId = null,
        councilId = null,
        registrationIds = null,
        status = 'ALL',
        search = '',
        includeUnsubmitted = true,
    } = filters;

    const reconciled = await archivalWorkflowService.getReconciledArchives({
        user,
        semesterId,
        councilId,
        status,
        search,
        includeUnsubmitted,
        paginate: false,
        includeForms: true,
    }, options);

    let rows = reconciled.items || [];

    if (scope === 'SINGLE' || scope === 'SELECTED' || (Array.isArray(registrationIds) && registrationIds.length > 0)) {
        const idSet = new Set((registrationIds || []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0));
        rows = rows.filter((row) => idSet.has(Number(row.registrationId)));
    }

    return rows;
}

async function writeArchiveZipToStream({
    rows = [],
    semesterCode = 'TatCa',
    documentTypes = VALID_EXPORT_DOCUMENT_TYPES,
    includeManifestExcel = true,
    outputStream,
    db = prismaClient,
    storage = defaultStorageAdapter,
    onStudentProcessed = null,
}) {
    const semesterFolder = sanitizeFolderSegment(semesterCode, 'HocKy');
    const usedZipPaths = new Set();
    const readmeLines = [
        `DANH SACH LIEN KET VA TAI LIEU THIEU / LOI - HOC KY: ${semesterFolder}`,
        `Thoi gian xuat: ${new Date().toISOString()}`,
        `Tong so ho so: ${rows.length}`,
        '========================================================================',
        '',
    ];
    const sha256Lines = [];

    const archive = archiver('zip', { zlib: { level: 6 } });

    const completionPromise = new Promise((resolve, reject) => {
        let settled = false;
        const fail = (err) => {
            if (!settled) {
                settled = true;
                reject(err);
            }
        };
        const succeed = () => {
            if (!settled) {
                settled = true;
                resolve();
            }
        };

        archive.on('warning', (err) => {
            if (err && err.code !== 'ENOENT') {
                fail(err);
            }
        });
        archive.on('error', fail);
        outputStream.on('error', fail);
        outputStream.on('close', succeed);
        outputStream.on('finish', succeed);
    });
    completionPromise.catch(() => {});

    archive.pipe(outputStream);

    for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const councilFolder = sanitizeFolderSegment(
            row.defenseCouncil?.name || row.registration?.defenseCouncil?.name || 'ChuaPhanHoiDong',
            'ChuaPhanHoiDong',
        );
        const studentFolder = buildStudentFolderName(row);
        const studentCode = row.student?.code || row.student?.studentCode || `REG-${row.registrationId}`;
        const studentFullName = row.student?.fullName || 'N/A';
        const demoVideoUrl = row.demoVideoUrl || row.archive?.demoVideoUrl || null;
        const sourceCodeUrl = row.sourceCodeUrl || row.archive?.sourceCodeUrl || null;

        const studentIssues = [];

        const fetchedDocs = await runWithConcurrency(documentTypes, STORAGE_DOWNLOAD_CONCURRENCY, async (docType) => {
            try {
                const source = resolveDocumentSourceForRow(row, docType);
                if (!source.assetId && !source.fileUrl) {
                    return { docType, ok: false, reason: 'Chưa nộp / Không có tài liệu' };
                }

                if (!source.assetId) {
                    return {
                        docType,
                        ok: false,
                        reason: `Chưa có StoredAsset trên Storage (URL: ${source.fileUrl})`,
                    };
                }

                const asset = await db.storedAsset.findUnique({
                    where: { id: source.assetId },
                });

                if (!asset || !asset.objectKey) {
                    return {
                        docType,
                        ok: false,
                        reason: `Không tìm thấy StoredAsset (${source.assetId})`,
                    };
                }

                const regMismatch = asset.registrationId != null && Number(asset.registrationId) !== Number(row.registrationId);
                const ownerMismatch = asset.registrationId == null
                    && asset.ownerUserId != null
                    && row.student?.id != null
                    && Number(asset.ownerUserId) !== Number(row.student.id);
                if (asset.bucket === 'TAM' || asset.bucket === 'TEMP' || regMismatch || ownerMismatch) {
                    return {
                        docType,
                        ok: false,
                        reason: `Tài sản số (${source.assetId}) không thuộc hồ sơ sinh viên này`,
                    };
                }

                const bucketName = mapEnumToBucket(asset.bucket);
                const rawDownload = await storage.download({
                    bucket: bucketName,
                    objectKey: asset.objectKey,
                });
                const fileBuffer = await toBuffer(rawDownload);
                const standardFileName = buildStandardDownloadFileName(asset, {
                    student: row.student,
                    documentType: docType,
                });

                return {
                    docType,
                    ok: true,
                    buffer: fileBuffer,
                    standardFileName,
                };
            } catch (err) {
                return {
                    docType,
                    ok: false,
                    reason: `Lỗi tải từ Storage: ${err?.message || 'Unknown error'}`,
                };
            }
        });

        for (const item of fetchedDocs) {
            if (item.ok) {
                const rawEntryPath = `${semesterFolder}/${councilFolder}/${studentFolder}/${item.standardFileName}`;
                const entryPath = dedupeZipEntryPath(usedZipPaths, rawEntryPath);
                archive.append(item.buffer, { name: entryPath });
                const fileHash = crypto.createHash('sha256').update(item.buffer).digest('hex');
                sha256Lines.push(`${fileHash}  ${entryPath}`);
            } else {
                studentIssues.push(`  - [THIẾU/LỖI] ${item.docType}: ${item.reason}`);
            }
        }

        readmeLines.push(`[${i + 1}] ${studentCode} - ${studentFullName} (Hội đồng: ${councilFolder})`);
        readmeLines.push(`  - Link Video demo: ${demoVideoUrl || 'Không có'}`);
        readmeLines.push(`  - Link Mã nguồn: ${sourceCodeUrl || 'Không có'}`);
        if (studentIssues.length > 0) {
            readmeLines.push(...studentIssues);
        } else {
            readmeLines.push('  - Tài liệu đã tải đầy đủ.');
        }
        readmeLines.push('');

        if (typeof onStudentProcessed === 'function') {
            await onStudentProcessed(i + 1, rows.length);
        }
    }

    if (includeManifestExcel) {
        const workbook = buildArchiveManifestWorkbook(rows, semesterFolder);
        const excelBuffer = Buffer.from(await workbook.xlsx.writeBuffer());
        const excelEntryPath = dedupeZipEntryPath(
            usedZipPaths,
            `${semesterFolder}/DanhMucLuuChieu_${semesterFolder}.xlsx`,
        );
        archive.append(excelBuffer, { name: excelEntryPath });
    }

    const readmeEntryPath = dedupeZipEntryPath(usedZipPaths, `${semesterFolder}/README_LINKS_AND_MISSING.txt`);
    archive.append(Buffer.from(readmeLines.join('\n'), 'utf8'), { name: readmeEntryPath });

    if (sha256Lines.length > 0) {
        const sha256EntryPath = dedupeZipEntryPath(usedZipPaths, `${semesterFolder}/SHA256SUMS.txt`);
        archive.append(Buffer.from(`${sha256Lines.join('\n')}\n`, 'utf8'), { name: sha256EntryPath });
    }

    await archive.finalize();
    await completionPromise;
}

function validateZipRequestInput(input = {}) {
    const scope = String(input.scope || '').trim().toUpperCase();
    if (!VALID_EXPORT_SCOPES.includes(scope)) {
        throw new WorkflowTransitionError(
            'INVALID_EXPORT_SCOPE',
            400,
            `scope phải là một trong các giá trị: ${VALID_EXPORT_SCOPES.join(', ')}.`,
        );
    }

    let documentTypes = [...VALID_EXPORT_DOCUMENT_TYPES];
    if (input.documentTypes !== undefined) {
        if (!Array.isArray(input.documentTypes) || input.documentTypes.length === 0) {
            throw new WorkflowTransitionError(
                'INVALID_DOCUMENT_TYPES',
                400,
                'documentTypes phải là mảng chứa ít nhất 1 loại tài liệu hợp lệ.',
            );
        }
        const normalized = [...new Set(input.documentTypes.map((d) => String(d).trim().toUpperCase()))];
        const invalid = normalized.filter((d) => !VALID_EXPORT_DOCUMENT_TYPES.includes(d));
        if (invalid.length > 0) {
            throw new WorkflowTransitionError(
                'INVALID_DOCUMENT_TYPES',
                400,
                `Loại tài liệu không hợp lệ: ${invalid.join(', ')}.`,
            );
        }
        documentTypes = normalized;
    }

    const rawRegIds = Array.isArray(input.registrationIds)
        ? input.registrationIds
        : (input.registrationId ? [input.registrationId] : []);
    const registrationIds = [...new Set(
        rawRegIds.map((id) => Number.parseInt(id, 10)).filter((id) => Number.isInteger(id) && id > 0),
    )];

    const semesterId = input.semesterId ? Number.parseInt(input.semesterId, 10) : null;
    const councilId = input.councilId ? Number.parseInt(input.councilId, 10) : null;

    if ((scope === 'SINGLE' || scope === 'SELECTED') && registrationIds.length === 0) {
        throw new WorkflowTransitionError(
            'REGISTRATION_IDS_REQUIRED',
            400,
            'Vui lòng chọn ít nhất một hồ sơ đăng ký để xuất ZIP.',
        );
    }
    if (scope === 'COUNCIL' && (!Number.isInteger(councilId) || councilId <= 0)) {
        throw new WorkflowTransitionError(
            'COUNCIL_ID_REQUIRED',
            400,
            'Vui lòng cung cấp councilId hợp lệ cho phạm vi COUNCIL.',
        );
    }

    return {
        scope,
        semesterId: Number.isInteger(semesterId) && semesterId > 0 ? semesterId : null,
        councilId: Number.isInteger(councilId) && councilId > 0 ? councilId : null,
        registrationIds,
        documentTypes,
        includeManifestExcel: input.includeManifestExcel !== false,
        status: input.status || 'ALL',
        search: input.search || '',
        includeUnsubmitted: input.includeUnsubmitted !== undefined ? input.includeUnsubmitted : true,
    };
}

// In-process queue enforcing MAX_CONCURRENT_ZIP_JOBS = 1
const pendingJobQueue = [];
let activeZipJobs = 0;
const queueIdleWaiters = [];

function notifyQueueWaitersIfIdle() {
    if (activeZipJobs === 0 && pendingJobQueue.length === 0) {
        while (queueIdleWaiters.length > 0) {
            const resolve = queueIdleWaiters.shift();
            resolve();
        }
    }
}

function waitForExportQueueIdle() {
    if (activeZipJobs === 0 && pendingJobQueue.length === 0) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        queueIdleWaiters.push(resolve);
    });
}

async function processArchiveExportJob(jobId, options = {}) {
    const db = options.db || prismaClient;
    const storage = options.storageAdapter || defaultStorageAdapter;
    const tempZipPath = path.join(os.tmpdir(), `archive_export_${sanitizeFolderSegment(jobId, 'job')}_${Date.now()}.zip`);
    let fileWriteStream = null;

    try {
        const job = await db.archiveExportJob.findUnique({ where: { id: jobId } });
        if (!job || job.status === 'EXPIRED') {
            return null;
        }

        await db.archiveExportJob.update({
            where: { id: jobId },
            data: { status: 'RUNNING' },
        });

        const filterPayload = job.filterPayload && typeof job.filterPayload === 'object' ? job.filterPayload : {};
        const rows = Array.isArray(options.rows)
            ? options.rows
            : await resolveExportRows({
                user: options.user || null,
                scope: job.scope,
                semesterId: job.semesterId,
                councilId: job.councilId,
                registrationIds: filterPayload.registrationIds,
                status: filterPayload.status,
                search: filterPayload.search,
                includeUnsubmitted: filterPayload.includeUnsubmitted ?? true,
            }, { db });

        const semesterCode = options.semesterCode
            || filterPayload.semesterCode
            || await resolveSemesterCode({ rows, semesterId: job.semesterId, db });
        const documentTypes = Array.isArray(filterPayload.documentTypes) && filterPayload.documentTypes.length > 0
            ? filterPayload.documentTypes
            : VALID_EXPORT_DOCUMENT_TYPES;
        const includeManifestExcel = filterPayload.includeManifestExcel !== false;

        fileWriteStream = fs.createWriteStream(tempZipPath);
        await writeArchiveZipToStream({
            rows,
            semesterCode,
            documentTypes,
            includeManifestExcel,
            outputStream: fileWriteStream,
            db,
            storage,
            onStudentProcessed: async (processedCount) => {
                if (typeof db.archiveExportJob?.update === 'function') {
                    await db.archiveExportJob.update({
                        where: { id: jobId },
                        data: { processedItems: processedCount },
                    });
                }
            },
        });

        const stats = await fs.promises.stat(tempZipPath);
        const fileSizeBytes = BigInt(stats.size);
        const sha256 = await computeFileSha256(tempZipPath);
        const zipBuffer = await fs.promises.readFile(tempZipPath);

        const objectKey = `exports/archive_export_${jobId}.zip`;
        const originalName = sanitizeDownloadFileName(`LuuChieu_${semesterCode}_${job.scope}.zip`, `archive_export_${jobId}.zip`);

        await storage.upload({
            bucket: STORAGE_BUCKETS.ACADEMIC,
            objectKey,
            data: zipBuffer,
            contentType: 'application/zip',
            upsert: true,
        });

        const assetId = crypto.randomUUID();
        const createdAsset = await db.storedAsset.create({
            data: {
                id: assetId,
                bucket: 'HOC_VU',
                objectKey,
                originalName,
                normalizedName: path.basename(objectKey),
                extension: 'zip',
                declaredMime: 'application/zip',
                detectedMime: 'application/zip',
                sizeBytes: fileSizeBytes,
                sha256,
                ownerUserId: job.requestedById,
                uploadedById: job.requestedById,
                semesterId: job.semesterId || null,
                documentType: 'ARCHIVE_EXPORT_ZIP',
                version: 1,
                visibility: 'PRIVATE',
                scanStatus: 'PASSED',
                verifiedAt: new Date(),
                status: 'ACTIVE',
                retentionUntil: job.expiresAt,
            },
        });

        const updatedJob = await db.archiveExportJob.update({
            where: { id: jobId },
            data: {
                status: 'COMPLETED',
                processedItems: rows.length,
                fileSizeBytes,
                resultAssetId: createdAsset.id,
                completedAt: new Date(),
            },
        });

        await safeNotify({
            userId: job.requestedById,
            type: 'SYSTEM',
            title: 'Gói ZIP hồ sơ lưu chiểu đã sẵn sàng tải xuống',
            content: `Tác vụ xuất gói ZIP lưu chiểu (${rows.length} hồ sơ, phạm vi ${job.scope}) đã hoàn tất. Liên kết tải có hiệu lực trong 24 giờ.`,
            referenceUrl: '/oversight/archives',
        }, 'archiveExportJob:completed');

        return updatedJob;
    } catch (err) {
        try {
            await db.archiveExportJob.update({
                where: { id: jobId },
                data: {
                    status: 'FAILED',
                    errorMessage: err?.message || 'Xuất gói ZIP thất bại.',
                },
            });
        } catch {
            // Ignore secondary failure while recording FAILED status
        }
        return null;
    } finally {
        if (fileWriteStream && !fileWriteStream.destroyed) {
            fileWriteStream.destroy();
        }
        await fs.promises.unlink(tempZipPath).catch(() => {});
    }
}

async function drainZipExportQueue() {
    if (activeZipJobs >= MAX_CONCURRENT_ZIP_JOBS || pendingJobQueue.length === 0) {
        notifyQueueWaitersIfIdle();
        return;
    }

    const next = pendingJobQueue.shift();
    activeZipJobs += 1;
    try {
        await processArchiveExportJob(next.jobId, next.options);
    } finally {
        activeZipJobs -= 1;
        setImmediate(() => {
            drainZipExportQueue();
        });
    }
}

function enqueueArchiveExportJob(jobId, options = {}) {
    pendingJobQueue.push({ jobId, options });
    setImmediate(() => {
        drainZipExportQueue();
    });
}

async function exportManifestExcel({ user, query = {} }, options = {}) {
    const db = options.db || prismaClient;
    const rows = await resolveExportRows({
        user,
        scope: 'SEMESTER',
        semesterId: query.semesterId,
        councilId: query.councilId,
        status: query.status,
        search: query.search,
        includeUnsubmitted: query.includeUnsubmitted !== undefined ? query.includeUnsubmitted : true,
    }, { db });

    const semesterCode = await resolveSemesterCode({
        rows,
        semesterId: query.semesterId,
        db,
    });

    const workbook = buildArchiveManifestWorkbook(rows, semesterCode);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const fileName = sanitizeDownloadFileName(`DanhMucLuuChieu_${semesterCode}.xlsx`, 'DanhMucLuuChieu.xlsx');

    return {
        buffer,
        fileName,
        semesterCode,
        totalRows: rows.length,
    };
}

async function prepareOrQueueZipExport({ user, body = {} }, options = {}) {
    const db = options.db || prismaClient;
    const parsed = validateZipRequestInput(body);
    const rows = await resolveExportRows({
        user,
        ...parsed,
    }, { db });

    if (rows.length === 0) {
        throw new WorkflowTransitionError(
            'NO_ARCHIVES_FOUND',
            404,
            'Không tìm thấy hồ sơ lưu chiểu nào phù hợp với điều kiện xuất.',
        );
    }

    const semesterCode = await resolveSemesterCode({
        rows,
        semesterId: parsed.semesterId,
        db,
    });
    const syncThreshold = getArchiveZipSyncThreshold(options);

    if (rows.length <= syncThreshold) {
        const fileName = sanitizeDownloadFileName(`LuuChieu_${semesterCode}_${parsed.scope}.zip`, 'LuuChieu.zip');
        return {
            mode: 'SYNC',
            rows,
            semesterCode,
            documentTypes: parsed.documentTypes,
            includeManifestExcel: parsed.includeManifestExcel,
            fileName,
            totalItems: rows.length,
        };
    }

    // Enforce max 3 open/recent jobs per user per day
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const dailyOrActiveCount = await db.archiveExportJob.count({
        where: {
            requestedById: user.id,
            OR: [
                { status: { in: ['PENDING', 'RUNNING'] } },
                { createdAt: { gte: startOfDay } },
            ],
        },
    });

    if (dailyOrActiveCount >= MAX_EXPORT_JOBS_PER_DAY) {
        throw new WorkflowTransitionError(
            'ARCHIVE_EXPORT_RATE_LIMIT',
            429,
            `Bạn đã vượt quá giới hạn tối đa ${MAX_EXPORT_JOBS_PER_DAY} yêu cầu xuất gói ZIP trong ngày hoặc đang xử lý.`,
        );
    }

    const expiresAt = new Date(Date.now() + EXPORT_JOB_TTL_MS);
    const job = await db.archiveExportJob.create({
        data: {
            semesterId: parsed.semesterId,
            councilId: parsed.councilId,
            requestedById: user.id,
            scope: parsed.scope,
            filterPayload: {
                ...parsed,
                semesterCode,
            },
            status: 'PENDING',
            totalItems: rows.length,
            processedItems: 0,
            expiresAt,
        },
    });

    enqueueArchiveExportJob(job.id, {
        db,
        storageAdapter: options.storageAdapter || defaultStorageAdapter,
        user,
        rows,
        semesterCode,
    });

    return {
        mode: 'ASYNC',
        jobId: job.id,
        status: job.status,
        totalItems: rows.length,
    };
}

async function listExportJobs({ user, query = {} }, options = {}) {
    const db = options.db || prismaClient;
    const isPrivileged = hasDeanOrAdminExportAuthority(user);
    const where = {};

    if (!isPrivileged) {
        where.requestedById = user.id;
    } else if (query.mine === 'true' || query.mine === true) {
        where.requestedById = user.id;
    }

    if (query.status) {
        where.status = String(query.status).trim().toUpperCase();
    }

    const take = Math.min(Math.max(Number.parseInt(query.limit, 10) || 20, 1), 100);
    const jobs = await db.archiveExportJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        include: {
            resultAsset: {
                select: {
                    id: true,
                    bucket: true,
                    objectKey: true,
                    originalName: true,
                },
            },
        },
    });

    return jobs.map((job) => serializeExportJob(job));
}

async function getExportJobStatus({ jobId, user }, options = {}) {
    const db = options.db || prismaClient;
    const storage = options.storageAdapter || defaultStorageAdapter;

    const job = await db.archiveExportJob.findUnique({
        where: { id: jobId },
        include: {
            resultAsset: {
                select: {
                    id: true,
                    bucket: true,
                    objectKey: true,
                    originalName: true,
                },
            },
        },
    });

    if (!job) {
        throw new WorkflowTransitionError('EXPORT_JOB_NOT_FOUND', 404, 'Không tìm thấy tác vụ xuất lưu chiểu.');
    }

    if (!canAccessExportJob(user, job)) {
        throw new WorkflowTransitionError(
            'FORBIDDEN',
            403,
            'Bạn không có quyền xem hoặc tải kết quả tác vụ xuất lưu chiểu của người khác.',
        );
    }

    let downloadUrl = null;
    const isNotExpired = !job.expiresAt || new Date(job.expiresAt).getTime() > Date.now();
    if (job.status === 'COMPLETED' && isNotExpired && job.resultAsset?.objectKey) {
        const signed = await storage.createSignedUrl({
            bucket: mapEnumToBucket(job.resultAsset.bucket),
            objectKey: job.resultAsset.objectKey,
            expiresInSeconds: 600,
            download: sanitizeDownloadFileName(
                job.resultAsset.originalName || `archive_export_${job.id}.zip`,
                `archive_export_${job.id}.zip`,
            ),
        });
        downloadUrl = signed?.signedUrl || null;
    }

    return serializeExportJob(job, { downloadUrl });
}

async function deleteExportJob({ jobId, user }, options = {}) {
    const db = options.db || prismaClient;
    const storage = options.storageAdapter || defaultStorageAdapter;

    const job = await db.archiveExportJob.findUnique({
        where: { id: jobId },
        include: {
            resultAsset: {
                select: {
                    id: true,
                    bucket: true,
                    objectKey: true,
                    originalName: true,
                },
            },
        },
    });

    if (!job) {
        throw new WorkflowTransitionError('EXPORT_JOB_NOT_FOUND', 404, 'Không tìm thấy tác vụ xuất lưu chiểu.');
    }

    if (!canAccessExportJob(user, job)) {
        throw new WorkflowTransitionError(
            'FORBIDDEN',
            403,
            'Bạn không có quyền xóa tác vụ xuất lưu chiểu của người khác.',
        );
    }

    if (job.resultAssetId && job.resultAsset?.objectKey) {
        await storage.remove({
            bucket: mapEnumToBucket(job.resultAsset.bucket),
            objectKey: job.resultAsset.objectKey,
        }).catch(() => {});

        if (typeof db.storedAsset?.update === 'function') {
            await db.storedAsset.update({
                where: { id: job.resultAssetId },
                data: {
                    status: 'PURGED',
                    deletedAt: new Date(),
                },
            }).catch(() => {});
        }
    }

    const updated = await db.archiveExportJob.update({
        where: { id: job.id },
        data: {
            status: 'EXPIRED',
            resultAssetId: null,
        },
    });

    return serializeExportJob(updated);
}

async function retryArchiveExportJob({ jobId, user }, options = {}) {
    const db = options.db || prismaClient;
    const job = await db.archiveExportJob.findUnique({ where: { id: jobId } });
    if (!job) {
        throw new WorkflowTransitionError('EXPORT_JOB_NOT_FOUND', 404, 'Không tìm thấy tác vụ xuất lưu chiểu.');
    }
    if (!canAccessExportJob(user, job)) {
        throw new WorkflowTransitionError('FORBIDDEN_EXPORT_JOB', 403, 'Bạn không có quyền thao tác tác vụ xuất này.');
    }
    if (job.status !== 'FAILED') {
        throw new WorkflowTransitionError('INVALID_JOB_STATUS_FOR_RETRY', 409, 'Chỉ có thể thử lại các tác vụ xuất ZIP bị lỗi (FAILED).');
    }

    const nextExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    if (typeof db.archiveExportJob.updateMany === 'function') {
        const claimed = await db.archiveExportJob.updateMany({
            where: { id: job.id, status: 'FAILED' },
            data: {
                status: 'PENDING',
                processedItems: 0,
                errorMessage: null,
                expiresAt: nextExpiresAt,
            },
        });
        if (!claimed || claimed.count === 0) {
            throw new WorkflowTransitionError('INVALID_JOB_STATUS_FOR_RETRY', 409, 'Tác vụ xuất ZIP đã được xử lý hoặc không còn ở trạng thái lỗi (FAILED).');
        }
    }

    const updated = typeof db.archiveExportJob.updateMany === 'function'
        ? (await db.archiveExportJob.findUnique({ where: { id: job.id } }))
        : await db.archiveExportJob.update({
            where: { id: job.id },
            data: {
                status: 'PENDING',
                processedItems: 0,
                errorMessage: null,
                expiresAt: nextExpiresAt,
            },
        });

    enqueueArchiveExportJob(job.id, {
        db,
        storageAdapter: options.storageAdapter,
        user,
    });

    return serializeExportJob(updated);
}

module.exports = {
    ARCHIVE_ZIP_SYNC_THRESHOLD,
    MAX_CONCURRENT_ZIP_JOBS,
    MAX_EXPORT_JOBS_PER_DAY,
    STORAGE_DOWNLOAD_CONCURRENCY,
    VALID_EXPORT_SCOPES,
    VALID_EXPORT_DOCUMENT_TYPES,
    sanitizeExcelCell,
    sanitizeDownloadFileName,
    hasDeanOrAdminExportAuthority,
    canAccessExportJob,
    buildArchiveManifestWorkbook,
    writeArchiveZipToStream,
    exportManifestExcel,
    prepareOrQueueZipExport,
    processArchiveExportJob,
    waitForExportQueueIdle,
    listExportJobs,
    getExportJobStatus,
    deleteExportJob,
    retryArchiveExportJob,
};

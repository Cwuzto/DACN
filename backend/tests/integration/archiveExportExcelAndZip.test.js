const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const yauzl = require('yauzl');

jest.mock('../../src/config/database', () => ({
    $transaction: jest.fn(),
    user: {
        findUnique: jest.fn(),
    },
    semester: {
        findUnique: jest.fn(),
    },
    topicRegistration: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    projectArchive: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
    },
    storedAsset: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    },
    archiveExportJob: {
        count: jest.fn(),
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    },
    notification: {
        create: jest.fn(),
        createMany: jest.fn(),
    },
}));

jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
}));

const request = require('supertest');
const prisma = require('../../src/config/database');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const { storageAdapter } = require('../../src/storage/supabaseStorageAdapter');
const archiveExportService = require('../../src/services/archiveExportService');
const { cleanupExpiredArchiveExportJobs } = require('../../src/jobs/archiveExportCleanupJob');

const permissionGroups = (...codes) => [{
    permissionGroup: {
        code: 'TEST_GROUP',
        permissions: codes.map((code) => ({ permission: { code } })),
    },
}];

const parseZipBuffer = (buffer) => new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zipfile) => {
        if (err) return reject(err);
        const entries = {};
        zipfile.readEntry();
        zipfile.on('entry', (entry) => {
            if (/\/$/.test(entry.fileName)) {
                zipfile.readEntry();
                return;
            }
            zipfile.openReadStream(entry, (streamErr, readStream) => {
                if (streamErr) return reject(streamErr);
                const chunks = [];
                readStream.on('data', (c) => chunks.push(c));
                readStream.on('end', () => {
                    entries[entry.fileName] = Buffer.concat(chunks);
                    zipfile.readEntry();
                });
                readStream.on('error', reject);
            });
        });
        zipfile.on('end', () => resolve(entries));
        zipfile.on('error', reject);
    });
});

const buildSampleRegistration = (id, overrides = {}) => ({
    id,
    studentId: 100 + id,
    semesterId: 1,
    defenseCouncilId: 5,
    status: 'DEFENSE_PASSED',
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    student: {
        id: 100 + id,
        code: `2224802010${String(id).padStart(3, '0')}`,
        fullName: `Tạ Gia Bảo ${id}`,
        department: 'D22CNTT01',
        ...(overrides.student || {}),
    },
    topic: {
        id: 200 + id,
        title: `Đề tài tốt nghiệp ${id}`,
        mentorId: 2,
        mentor: { id: 2, fullName: 'TS. Trần Văn B', code: 'GV002', academicTitle: 'TIEN_SI' },
        semester: { id: 1, code: 'HK1-2026-2027', name: 'HK1 2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-01-15') },
        projectCatalog: { id: 1, name: 'Đồ án tốt nghiệp' },
        ...(overrides.topic || {}),
    },
    semester: { id: 1, code: 'HK1-2026-2027', name: 'HK1 2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-01-15') },
    defenseCouncil: {
        id: 5,
        name: 'Hội đồng Bảo vệ 01',
        location: 'P.301',
        defenseDate: new Date('2026-12-01T00:00:00+07:00'),
        ...(overrides.defenseCouncil || {}),
    },
    defenseResult: { finalScore: 8.8, comments: 'Tốt', ...(overrides.defenseResult || {}) },
    bm03Record: overrides.bm03Record !== undefined ? overrides.bm03Record : null,
    bm04Evaluation: overrides.bm04Evaluation !== undefined ? overrides.bm04Evaluation : null,
    archive: overrides.archive !== undefined ? overrides.archive : null,
});

describe('Integration - Task 5: Archive Excel Manifest & Hybrid Streaming/Async ZIP Export', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-secret';

        prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
        prisma.notification.create.mockResolvedValue({ id: 1 });
        prisma.notification.createMany.mockResolvedValue({ count: 1 });
        prisma.semester.findUnique.mockResolvedValue({ id: 1, code: 'HK1-2026-2027', name: 'HK1 2026-2027' });

        jwt.verify.mockImplementation((token) => {
            if (token === 'student-token') return { userId: 10, role: 'STUDENT' };
            if (token === 'lecturer-token') return { userId: 2, role: 'LECTURER' };
            if (token === 'giao-vu-a-token') return { userId: 3, role: 'LECTURER' };
            if (token === 'giao-vu-b-token') return { userId: 5, role: 'LECTURER' };
            if (token === 'vien-truong-token') return { userId: 4, role: 'LECTURER' };
            if (token === 'admin-token') return { userId: 1, role: 'ADMIN' };
            throw new Error('invalid token');
        });

        prisma.user.findUnique.mockImplementation(async ({ where }) => {
            if (where.id === 10) {
                return { id: 10, role: 'STUDENT', isActive: true, fullName: 'Sinh viên A', code: '2224802010001' };
            }
            if (where.id === 2) {
                return {
                    id: 2,
                    role: 'LECTURER',
                    isActive: true,
                    fullName: 'GVHD Nguyễn',
                    permissionGroups: permissionGroups('FINAL_DOCUMENT_REVIEW', 'ARCHIVE_MENTOR_REVIEW'),
                };
            }
            if (where.id === 3) {
                return {
                    id: 3,
                    role: 'LECTURER',
                    isActive: true,
                    fullName: 'Giáo Vụ A',
                    permissionGroups: permissionGroups('ARCHIVE_ACADEMIC_AFFAIRS_REVIEW', 'ARCHIVE_WINDOW_MANAGE', 'ARCHIVE_EXPORT'),
                };
            }
            if (where.id === 5) {
                return {
                    id: 5,
                    role: 'LECTURER',
                    isActive: true,
                    fullName: 'Giáo Vụ B',
                    permissionGroups: permissionGroups('ARCHIVE_ACADEMIC_AFFAIRS_REVIEW', 'ARCHIVE_WINDOW_MANAGE', 'ARCHIVE_EXPORT'),
                };
            }
            if (where.id === 4) {
                return {
                    id: 4,
                    role: 'LECTURER',
                    isActive: true,
                    fullName: 'Viện Trưởng',
                    permissionGroups: permissionGroups('ARCHIVE_ACADEMIC_AFFAIRS_REVIEW', 'ARCHIVE_WINDOW_MANAGE', 'ARCHIVE_EXPORT', 'CLEARANCE_CERTIFICATE_SIGN'),
                };
            }
            if (where.id === 1) {
                return {
                    id: 1,
                    role: 'ADMIN',
                    isActive: true,
                    fullName: 'Admin Kỹ Thuật',
                    permissionGroups: permissionGroups('PROJECT_OVERSIGHT_MANAGE', 'VIEW_PROJECT_OVERSIGHT', 'ARCHIVE_EXPORT', 'USER_MANAGE'),
                };
            }
            return null;
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('1. Excel Manifest Export (GET /api/archives/export-excel)', () => {
        it('forbids users without ARCHIVE_EXPORT permission', async () => {
            const res = await request(app)
                .get('/api/archives/export-excel')
                .set('Authorization', 'Bearer student-token');

            expect(res.status).toBe(403);
        });

        it('exports 19-column Excel manifest including unsubmitted rows and escapes Formula Injection payloads', async () => {
            const regs = [
                buildSampleRegistration(1, {
                    student: { fullName: '=CMD|" /C calc"!A0', code: '+2224802010001' },
                    topic: { title: '-SUM(1,1) Đề tài AI' },
                    archive: {
                        id: 11,
                        status: 'COMPLETED',
                        submittedAt: new Date('2026-12-02T00:00:00Z'),
                        mentorReviewStatus: 'APPROVED',
                        academicAffairsReviewStatus: 'APPROVED',
                        certificateNumber: 'XNHT-20261201-1',
                        reportPdfFileUrl: '/api/assets/asset-pdf-1/download',
                        reportPdfFileName: 'BaoCao.pdf',
                        reportWordFileUrl: '/api/assets/asset-word-1/download',
                        reportWordFileName: 'BaoCao.docx',
                        slideFileUrl: '/api/assets/asset-slide-1/download',
                        slideFileName: 'Slide.pptx',
                        demoVideoUrl: 'https://youtu.be/demo1',
                        sourceCodeUrl: 'https://github.com/tdmu/demo1',
                        academicAffairsReviewNotes: '@SUM(A1:A2)',
                        documentVersions: [
                            { documentType: 'REPORT_PDF', versionNumber: 1, assetId: 'asset-pdf-1', fileName: 'BaoCao.pdf' },
                            { documentType: 'REPORT_WORD', versionNumber: 1, assetId: 'asset-word-1', fileName: 'BaoCao.docx' },
                            { documentType: 'SLIDE_PPTX', versionNumber: 1, assetId: 'asset-slide-1', fileName: 'Slide.pptx' },
                        ],
                    },
                }),
                buildSampleRegistration(2, {
                    student: { fullName: '\tNguyễn Văn B', code: '\r2224802010002' },
                    archive: null, // Unsubmitted!
                }),
            ];

            prisma.topicRegistration.findMany.mockResolvedValue(regs);
            prisma.semester.findUnique.mockResolvedValue({
                id: 1,
                code: 'HK1"2026\r\n',
                name: 'HK1 2026-2027',
            });

            const res = await request(app)
                .get('/api/archives/export-excel?semesterId=1&includeUnsubmitted=true')
                .set('Authorization', 'Bearer giao-vu-a-token')
                .buffer(true)
                .parse((response, callback) => {
                    const chunks = [];
                    response.on('data', (chunk) => chunks.push(chunk));
                    response.on('end', () => callback(null, Buffer.concat(chunks)));
                });

            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            expect(res.headers['content-disposition']).toMatch(/^attachment; filename="DanhMucLuuChieu_[^"\r\n]+\.xlsx"/);

            const workbook = new ExcelJS.Workbook();
            await workbook.xlsx.load(res.body);
            const sheet = workbook.worksheets[0];
            expect(sheet).toBeDefined();

            const headers = [];
            sheet.getRow(1).eachCell((cell) => headers.push(cell.value));
            expect(headers).toEqual([
                'STT',
                'MSSV',
                'Họ và tên',
                'Lớp',
                'Hội đồng bảo vệ',
                'Tên đề tài',
                'GVHD',
                'Điểm tổng kết',
                'Trạng thái lưu chiểu',
                'Báo cáo PDF',
                'Báo cáo Word',
                'Slide',
                'Link Video demo',
                'Link Mã nguồn',
                'Duyệt GVHD (Tầng 1)',
                'Duyệt Thư ký (Tầng 2)',
                'Số Giấy xác nhận (Tầng 3)',
                'Hạn nộp lưu chiểu',
                'Ghi chú',
            ]);

            expect(sheet.rowCount).toBe(3); // 1 header + 2 rows (including unsubmitted)

            const row1 = sheet.getRow(2);
            expect(row1.getCell(2).value).toBe("'+2224802010001");
            expect(row1.getCell(3).value).toBe("'=CMD|\" /C calc\"!A0");
            expect(row1.getCell(6).value).toBe("'-SUM(1,1) Đề tài AI");
            expect(row1.getCell(19).value).toBe("'@SUM(A1:A2)");

            const row2 = sheet.getRow(3);
            expect(String(row2.getCell(2).value).startsWith("'")).toBe(true);
            expect(String(row2.getCell(2).value)).toContain('2224802010002');
            expect(row2.getCell(3).value).toBe("'\tNguyễn Văn B");
            expect(row2.getCell(9).value).toBe('NOT_SUBMITTED');

            // Verify raw in-memory workbook cell prefixing before XML \r normalization
            const rawWb = archiveExportService.buildArchiveManifestWorkbook([
                {
                    registrationId: 99,
                    student: { code: '\r2224802010002', fullName: '\tTest' },
                    submissionState: 'NOT_SUBMITTED',
                },
            ], 'HK1');
            expect(rawWb.worksheets[0].getRow(2).getCell(2).value).toBe("'\r2224802010002");
        });
    });

    describe('2. Hybrid ZIP Export - Sync Mode (<= 25 items)', () => {
        it('streams ZIP directly with manifest, README_LINKS_AND_MISSING.txt, standard folder paths, and survives missing/broken storage files without 500', async () => {
            const regs = [
                buildSampleRegistration(1, {
                    student: { code: '2224802010927', fullName: 'Tạ Gia Bảo' },
                    defenseCouncil: { id: 5, name: 'Hội đồng Bảo vệ 01' },
                    bm03Record: { id: 301, finalPdfAssetId: 'asset-bm03-1', finalPdfFileUrl: '/api/assets/asset-bm03-1/download' },
                    bm04Evaluation: { id: 401, finalPdfAssetId: 'asset-bm04-1', finalPdfFileUrl: '/api/assets/asset-bm04-1/download' },
                    archive: {
                        id: 11,
                        status: 'COMPLETED',
                        submittedAt: new Date('2026-12-02T00:00:00Z'),
                        mentorReviewStatus: 'APPROVED',
                        academicAffairsReviewStatus: 'APPROVED',
                        certificateNumber: 'XNHT-1',
                        certificatePdfAssetId: 'asset-cert-1',
                        certificatePdfUrl: '/api/assets/asset-cert-1/download',
                        reportPdfFileUrl: '/api/assets/asset-pdf-1/download',
                        slideFileUrl: '/api/assets/asset-slide-broken/download',
                        demoVideoUrl: 'https://youtu.be/demo1',
                        sourceCodeUrl: 'https://github.com/tdmu/project1',
                        documentVersions: [
                            { documentType: 'REPORT_PDF', versionNumber: 1, assetId: 'asset-pdf-1', fileName: 'report.pdf' },
                            { documentType: 'SLIDE_PPTX', versionNumber: 1, assetId: 'asset-slide-broken', fileName: 'slide.pptx' },
                        ],
                    },
                }),
                buildSampleRegistration(2, {
                    student: { code: '2224802010999', fullName: 'Nguyễn Thị Cẩm' },
                    defenseCouncil: { id: 5, name: 'Hội đồng Bảo vệ 01' },
                    archive: null, // Missing all files
                }),
            ];

            prisma.topicRegistration.findMany.mockResolvedValue(regs);
            prisma.storedAsset.findUnique.mockImplementation(async ({ where }) => {
                const map = {
                    'asset-pdf-1': { id: 'asset-pdf-1', bucket: 'HOC_VU', objectKey: 'reg1/report.pdf', extension: 'pdf', documentType: 'REPORT_PDF', originalName: 'report.pdf' },
                    'asset-slide-broken': { id: 'asset-slide-broken', bucket: 'HOC_VU', objectKey: 'reg1/missing-slide.pptx', extension: 'pptx', documentType: 'SLIDE_PPTX', originalName: 'slide.pptx' },
                    'asset-bm03-1': { id: 'asset-bm03-1', bucket: 'HOC_VU', objectKey: 'reg1/bm03.pdf', extension: 'pdf', documentType: 'BM03', originalName: 'bm03.pdf' },
                    'asset-bm04-1': { id: 'asset-bm04-1', bucket: 'HOC_VU', objectKey: 'reg1/bm04.pdf', extension: 'pdf', documentType: 'BM04', originalName: 'bm04.pdf' },
                    'asset-cert-1': { id: 'asset-cert-1', bucket: 'HOC_VU', objectKey: 'reg1/cert.pdf', extension: 'pdf', documentType: 'CLEARANCE_CERTIFICATE', originalName: 'cert.pdf' },
                };
                return map[where.id] || null;
            });

            let inFlightDownloads = 0;
            let maxObservedConcurrency = 0;
            jest.spyOn(storageAdapter, 'download').mockImplementation(async ({ objectKey }) => {
                inFlightDownloads += 1;
                maxObservedConcurrency = Math.max(maxObservedConcurrency, inFlightDownloads);
                await new Promise((r) => setTimeout(r, 15));
                inFlightDownloads -= 1;

                if (objectKey.includes('missing-slide')) {
                    throw new Error('Object not found in Supabase Storage (404)');
                }
                return Buffer.from(`content-of-${objectKey}`);
            });

            const res = await request(app)
                .post('/api/archives/export-zip')
                .set('Authorization', 'Bearer giao-vu-a-token')
                .send({
                    scope: 'COUNCIL',
                    semesterId: 1,
                    councilId: 5,
                    documentTypes: ['REPORT_PDF', 'SLIDE_PPTX', 'BM03', 'BM04', 'CLEARANCE_CERTIFICATE'],
                    includeManifestExcel: true,
                })
                .buffer(true)
                .parse((response, callback) => {
                    const chunks = [];
                    response.on('data', (chunk) => chunks.push(chunk));
                    response.on('end', () => callback(null, Buffer.concat(chunks)));
                });

            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toContain('application/zip');
            expect(res.headers['content-disposition']).toMatch(/^attachment; filename="LuuChieu_[^"]+_COUNCIL\.zip"/);
            expect(maxObservedConcurrency).toBeLessThanOrEqual(3);

            const entries = await parseZipBuffer(res.body);
            const entryNames = Object.keys(entries);

            expect(entryNames).toContain('HK1-2026-2027/DanhMucLuuChieu_HK1-2026-2027.xlsx');
            expect(entryNames).toContain('HK1-2026-2027/README_LINKS_AND_MISSING.txt');
            expect(entryNames).toContain('HK1-2026-2027/Hoi_dong_Bao_ve_01/2224802010927_TaGiaBao/2224802010927_TaGiaBao_BaoCaoPDF.pdf');
            expect(entryNames).toContain('HK1-2026-2027/Hoi_dong_Bao_ve_01/2224802010927_TaGiaBao/2224802010927_TaGiaBao_BM03.pdf');
            expect(entryNames).toContain('HK1-2026-2027/Hoi_dong_Bao_ve_01/2224802010927_TaGiaBao/2224802010927_TaGiaBao_BM04.pdf');
            expect(entryNames).toContain('HK1-2026-2027/Hoi_dong_Bao_ve_01/2224802010927_TaGiaBao/2224802010927_TaGiaBao_GiayXacNhan.pdf');

            const readme = entries['HK1-2026-2027/README_LINKS_AND_MISSING.txt'].toString('utf8');
            expect(readme).toContain('https://youtu.be/demo1');
            expect(readme).toContain('https://github.com/tdmu/project1');
            expect(readme).toContain('SLIDE_PPTX');
            expect(readme).toContain('2224802010999');

            // Verify embedded Excel is valid
            const embeddedWb = new ExcelJS.Workbook();
            await embeddedWb.xlsx.load(entries['HK1-2026-2027/DanhMucLuuChieu_HK1-2026-2027.xlsx']);
            expect(embeddedWb.worksheets[0].rowCount).toBe(3);
        });

        it('returns 404 when 0 matching archive rows exist', async () => {
            prisma.topicRegistration.findMany.mockResolvedValue([]);

            const res = await request(app)
                .post('/api/archives/export-zip')
                .set('Authorization', 'Bearer giao-vu-a-token')
                .send({
                    scope: 'COUNCIL',
                    councilId: 999,
                    documentTypes: ['REPORT_PDF'],
                });

            expect(res.status).toBe(404);
        });
    });

    describe('3. Hybrid ZIP Export - Async Background Mode (> 25 items) & Rate Limit', () => {
        it('returns 202 Accepted for > 25 items, runs background worker to COMPLETED, uploads to Storage, notifies user, and cleans temp file', async () => {
            const regs = Array.from({ length: 26 }, (_, idx) =>
                buildSampleRegistration(idx + 1, {
                    archive: idx === 0 ? {
                        id: 500,
                        status: 'SUBMITTED',
                        reportPdfFileUrl: '/api/assets/asset-pdf-1/download',
                        documentVersions: [
                            { documentType: 'REPORT_PDF', versionNumber: 1, assetId: 'asset-pdf-1', fileName: 'report.pdf' },
                        ],
                    } : null,
                }),
            );

            prisma.topicRegistration.findMany.mockResolvedValue(regs);
            prisma.archiveExportJob.count.mockResolvedValue(0);

            let jobRecord = null;
            prisma.archiveExportJob.create.mockImplementation(async ({ data }) => {
                jobRecord = {
                    id: 'job-async-26',
                    ...data,
                    createdAt: new Date(),
                    completedAt: null,
                    resultAssetId: null,
                    fileSizeBytes: null,
                    errorMessage: null,
                };
                return jobRecord;
            });
            prisma.archiveExportJob.findUnique.mockImplementation(async ({ where }) => {
                if (jobRecord && where.id === jobRecord.id) return { ...jobRecord };
                return null;
            });
            prisma.archiveExportJob.update.mockImplementation(async ({ where, data }) => {
                if (jobRecord && where.id === jobRecord.id) {
                    jobRecord = { ...jobRecord, ...data };
                }
                return { ...jobRecord };
            });

            prisma.storedAsset.findUnique.mockImplementation(async ({ where }) => {
                if (where.id === 'asset-pdf-1') {
                    return { id: 'asset-pdf-1', bucket: 'HOC_VU', objectKey: 'reg1/report.pdf', extension: 'pdf', documentType: 'REPORT_PDF', originalName: 'report.pdf' };
                }
                return null;
            });

            let createdZipAsset = null;
            prisma.storedAsset.create.mockImplementation(async ({ data }) => {
                createdZipAsset = { ...data };
                return createdZipAsset;
            });

            jest.spyOn(storageAdapter, 'download').mockResolvedValue(Buffer.from('%PDF-1.4 sample'));
            const uploadSpy = jest.spyOn(storageAdapter, 'upload').mockResolvedValue({ path: 'exports/archive_export_job-async-26.zip' });

            const tmpFilesBefore = new Set(fs.readdirSync(os.tmpdir()));

            const res = await request(app)
                .post('/api/archives/export-zip')
                .set('Authorization', 'Bearer giao-vu-a-token')
                .send({
                    scope: 'SEMESTER',
                    semesterId: 1,
                    documentTypes: ['REPORT_PDF'],
                    includeManifestExcel: true,
                });

            expect(res.status).toBe(202);
            expect(res.body.mode).toBe('ASYNC');
            expect(res.body.jobId).toBe('job-async-26');
            expect(res.body.status).toBe('PENDING');
            expect(res.body.totalItems).toBe(26);

            // Wait for background queue to drain
            await archiveExportService.waitForExportQueueIdle();

            expect(jobRecord.status).toBe('COMPLETED');
            expect(jobRecord.resultAssetId).toBeTruthy();
            expect(Number(jobRecord.fileSizeBytes)).toBeGreaterThan(0);
            expect(jobRecord.completedAt).toBeInstanceOf(Date);
            expect(uploadSpy).toHaveBeenCalledWith(expect.objectContaining({
                bucket: 'hoc-vu',
                objectKey: 'exports/archive_export_job-async-26.zip',
                contentType: 'application/zip',
            }));
            expect(createdZipAsset).toEqual(expect.objectContaining({
                documentType: 'ARCHIVE_EXPORT_ZIP',
                bucket: 'HOC_VU',
                status: 'ACTIVE',
            }));
            expect(prisma.notification.create).toHaveBeenCalledWith(expect.objectContaining({
                data: expect.objectContaining({ userId: 3 }),
            }));

            // Verify no leftover temp ZIP files in os.tmpdir()
            const tmpFilesAfter = fs.readdirSync(os.tmpdir());
            const leftoverExports = tmpFilesAfter.filter((f) => !tmpFilesBefore.has(f) && f.includes('archive_export_'));
            expect(leftoverExports).toEqual([]);
        });

        it('returns 429 when user exceeds 3 export jobs per day', async () => {
            const regs = Array.from({ length: 26 }, (_, idx) => buildSampleRegistration(idx + 1));
            prisma.topicRegistration.findMany.mockResolvedValue(regs);
            prisma.archiveExportJob.count.mockResolvedValue(3);

            const res = await request(app)
                .post('/api/archives/export-zip')
                .set('Authorization', 'Bearer giao-vu-a-token')
                .send({
                    scope: 'SEMESTER',
                    semesterId: 1,
                    documentTypes: ['REPORT_PDF'],
                });

            expect(res.status).toBe(429);
        });

        it('marks job FAILED and cleans up temporary ZIP file in os.tmpdir() when Storage upload fails', async () => {
            let jobRecord = {
                id: 'job-fail-cleanup',
                semesterId: 1,
                councilId: null,
                requestedById: 3,
                scope: 'SEMESTER',
                filterPayload: { documentTypes: ['REPORT_PDF'], includeManifestExcel: true },
                status: 'PENDING',
                expiresAt: new Date(Date.now() + 86400000),
            };

            prisma.archiveExportJob.findUnique.mockResolvedValue(jobRecord);
            prisma.archiveExportJob.update.mockImplementation(async ({ data }) => {
                jobRecord = { ...jobRecord, ...data };
                return jobRecord;
            });
            prisma.topicRegistration.findMany.mockResolvedValue([buildSampleRegistration(1)]);
            jest.spyOn(storageAdapter, 'upload').mockRejectedValue(new Error('Supabase Storage 503 Unavailable'));

            const tmpFilesBefore = new Set(fs.readdirSync(os.tmpdir()));

            await archiveExportService.processArchiveExportJob('job-fail-cleanup', {
                db: prisma,
                storageAdapter,
            });

            expect(jobRecord.status).toBe('FAILED');
            expect(jobRecord.errorMessage).toContain('Supabase Storage 503 Unavailable');

            const tmpFilesAfter = fs.readdirSync(os.tmpdir());
            const leftoverExports = tmpFilesAfter.filter((f) => !tmpFilesBefore.has(f) && f.includes('archive_export_'));
            expect(leftoverExports).toEqual([]);
        });
    });

    describe('4. Export Job Endpoints & IDOR Protection', () => {
        const completedJob = {
            id: 'job-idor-1',
            semesterId: 1,
            councilId: null,
            requestedById: 3, // Giao Vu A
            scope: 'SEMESTER',
            filterPayload: {},
            status: 'COMPLETED',
            totalItems: 30,
            processedItems: 30,
            fileSizeBytes: BigInt(4096),
            resultAssetId: 'zip-asset-1',
            errorMessage: null,
            expiresAt: new Date(Date.now() + 86400000),
            createdAt: new Date(),
            completedAt: new Date(),
            resultAsset: {
                id: 'zip-asset-1',
                bucket: 'HOC_VU',
                objectKey: 'exports/archive_export_job-idor-1.zip',
                originalName: 'LuuChieu_HK1-2026-2027_SEMESTER.zip',
            },
        };

        it('allows creator (Giao Vu A), GIAM_DOC_CHUONG_TRINH, and ADMIN to get job + signed downloadUrl, but forbids non-creator Giao Vu B (403)', async () => {
            prisma.archiveExportJob.findUnique.mockResolvedValue(completedJob);
            jest.spyOn(storageAdapter, 'createSignedUrl').mockResolvedValue({
                signedUrl: 'https://supabase.test/signed/archive.zip',
            });

            // Non-creator Giao Vu B -> 403 FORBIDDEN
            const forbiddenRes = await request(app)
                .get('/api/archives/export-jobs/job-idor-1')
                .set('Authorization', 'Bearer giao-vu-b-token');
            expect(forbiddenRes.status).toBe(403);

            // Creator Giao Vu A -> 200 with downloadUrl
            const ownerRes = await request(app)
                .get('/api/archives/export-jobs/job-idor-1')
                .set('Authorization', 'Bearer giao-vu-a-token');
            expect(ownerRes.status).toBe(200);
            expect(ownerRes.body.data.downloadUrl).toBe('https://supabase.test/signed/archive.zip');
            expect(ownerRes.body.data.fileSizeBytes).toBe(4096);

            // GIAM_DOC_CHUONG_TRINH -> 200
            const deanRes = await request(app)
                .get('/api/archives/export-jobs/job-idor-1')
                .set('Authorization', 'Bearer vien-truong-token');
            expect(deanRes.status).toBe(200);

            // ADMIN -> 200
            const adminRes = await request(app)
                .get('/api/archives/export-jobs/job-idor-1')
                .set('Authorization', 'Bearer admin-token');
            expect(adminRes.status).toBe(200);
        });

        it('forbids non-creator Giao Vu B on DELETE /api/archives/export-jobs/:jobId and allows owner to delete storage object', async () => {
            prisma.archiveExportJob.findUnique.mockResolvedValue(completedJob);
            prisma.archiveExportJob.update.mockResolvedValue({ ...completedJob, status: 'EXPIRED', resultAssetId: null });
            prisma.storedAsset.update.mockResolvedValue({ id: 'zip-asset-1', status: 'PURGED' });
            const removeSpy = jest.spyOn(storageAdapter, 'remove').mockResolvedValue([]);

            const forbiddenRes = await request(app)
                .delete('/api/archives/export-jobs/job-idor-1')
                .set('Authorization', 'Bearer giao-vu-b-token');
            expect(forbiddenRes.status).toBe(403);
            expect(removeSpy).not.toHaveBeenCalled();

            const ownerRes = await request(app)
                .delete('/api/archives/export-jobs/job-idor-1')
                .set('Authorization', 'Bearer giao-vu-a-token');
            expect(ownerRes.status).toBe(200);
            expect(removeSpy).toHaveBeenCalledWith({
                bucket: 'hoc-vu',
                objectKey: 'exports/archive_export_job-idor-1.zip',
            });
            expect(prisma.archiveExportJob.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 'job-idor-1' },
                data: expect.objectContaining({ status: 'EXPIRED' }),
            }));
        });

        it('scopes GET /api/archives/export-jobs to caller for THU_KY and returns all for GIAM_DOC_CHUONG_TRINH', async () => {
            prisma.archiveExportJob.findMany.mockResolvedValue([completedJob]);

            const gvRes = await request(app)
                .get('/api/archives/export-jobs')
                .set('Authorization', 'Bearer giao-vu-b-token');
            expect(gvRes.status).toBe(200);
            expect(prisma.archiveExportJob.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
                where: expect.objectContaining({ requestedById: 5 }),
            }));

            const deanRes = await request(app)
                .get('/api/archives/export-jobs')
                .set('Authorization', 'Bearer vien-truong-token');
            expect(deanRes.status).toBe(200);
            const lastCallWhere = prisma.archiveExportJob.findMany.mock.calls.at(-1)[0].where;
            expect(lastCallWhere.requestedById).toBeUndefined();
        });
    });

    describe('5. Cleanup Cron Job (cleanupExpiredArchiveExportJobs)', () => {
        it('marks expired jobs as EXPIRED and deletes Storage objects + StoredAsset', async () => {
            const expiredJob = {
                id: 'job-expired-1',
                status: 'COMPLETED',
                expiresAt: new Date(Date.now() - 3600 * 1000),
                resultAssetId: 'zip-asset-exp-1',
                resultAsset: {
                    id: 'zip-asset-exp-1',
                    bucket: 'HOC_VU',
                    objectKey: 'exports/archive_export_job-expired-1.zip',
                },
            };

            prisma.archiveExportJob.findMany.mockResolvedValue([expiredJob]);
            prisma.archiveExportJob.update.mockResolvedValue({ ...expiredJob, status: 'EXPIRED' });
            prisma.storedAsset.update.mockResolvedValue({ id: 'zip-asset-exp-1', status: 'PURGED' });
            const removeSpy = jest.spyOn(storageAdapter, 'remove').mockResolvedValue([]);

            const summary = await cleanupExpiredArchiveExportJobs({
                db: prisma,
                storageAdapter,
                now: new Date(),
            });

            expect(summary.cleanedCount).toBe(1);
            expect(removeSpy).toHaveBeenCalledWith({
                bucket: 'hoc-vu',
                objectKey: 'exports/archive_export_job-expired-1.zip',
            });
            expect(prisma.storedAsset.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 'zip-asset-exp-1' },
                data: expect.objectContaining({ status: 'PURGED' }),
            }));
            expect(prisma.archiveExportJob.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 'job-expired-1' },
                data: expect.objectContaining({ status: 'EXPIRED', resultAssetId: null }),
            }));
        });
    });

    describe('6. Batch B: SHA256SUMS, Retry Job & Bulk Remind', () => {
        it('retries a FAILED archive export job via POST /api/archives/export-jobs/:jobId/retry', async () => {
            const failedJob = {
                id: 'job-failed-1',
                requestedById: 3,
                scope: 'SEMESTER',
                semesterId: 1,
                status: 'FAILED',
                totalItems: 30,
                processedItems: 10,
                filterPayload: { documentTypes: ['REPORT_PDF'] },
            };
            prisma.archiveExportJob.findUnique.mockResolvedValue(failedJob);
            prisma.archiveExportJob.update.mockResolvedValue({ ...failedJob, status: 'PENDING', processedItems: 0, errorMessage: null });

            const res = await request(app)
                .post('/api/archives/export-jobs/job-failed-1/retry')
                .set('Authorization', 'Bearer giao-vu-a-token');

            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('PENDING');
            await archiveExportService.waitForExportQueueIdle();
        });

        it('sends bulk reminders for incomplete/unsubmitted archives via POST /api/archives/bulk-remind', async () => {
            const unsubmittedReg = buildSampleRegistration(7, {
                archive: null,
                documentVersions: [],
            });
            prisma.topicRegistration.findMany.mockResolvedValue([unsubmittedReg]);
            prisma.notification.createMany.mockResolvedValue({ count: 1 });

            const res = await request(app)
                .post('/api/archives/bulk-remind')
                .set('Authorization', 'Bearer giao-vu-a-token')
                .send({ semesterId: 1, customMessage: 'Nộp lưu chiểu trước thứ 6.' });

            expect(res.status).toBe(200);
            expect(res.body.data.remindedCount).toBe(1);
            expect(res.body.data.targetStudentIds).toEqual([107]);
        });
    });
});

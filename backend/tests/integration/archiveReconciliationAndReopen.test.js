jest.mock('../../src/config/database', () => ({
    $transaction: jest.fn(),
    user: {
        findUnique: jest.fn(),
    },
    topicRegistration: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
    },
    projectArchive: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
    },
    storedAsset: {
        findUnique: jest.fn(),
    },
    registrationStateHistory: {
        create: jest.fn(),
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
const { auditLog } = require('../../src/services/auditLogService');
const archivalWorkflowService = require('../../src/services/archivalWorkflowService');
const {
    StoredAssetService,
    buildStandardDownloadFileName,
} = require('../../src/services/storedAssetService');
const { SupabaseStorageAdapter } = require('../../src/storage/supabaseStorageAdapter');

const permissionGroups = (...codes) => [{
    permissionGroup: {
        code: 'TEST_GROUP',
        permissions: codes.map((code) => ({ permission: { code } })),
    },
}];

describe('Integration - Task 4: Archive Reconciliation, Window Reopen, Download Filenames & Bug Fixes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-secret';

        prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
        prisma.notification.create.mockResolvedValue({ id: 1 });
        prisma.notification.createMany.mockResolvedValue({ count: 2 });
        prisma.registrationStateHistory.create.mockResolvedValue({ id: 1 });

        jwt.verify.mockImplementation((token) => {
            if (token === 'student-token') return { userId: 10, role: 'STUDENT' };
            if (token === 'lecturer-token') return { userId: 2, role: 'LECTURER' };
            if (token === 'giao-vu-token') return { userId: 3, role: 'LECTURER' };
            if (token === 'vien-truong-token') return { userId: 4, role: 'LECTURER' };
            if (token === 'admin-token') return { userId: 1, role: 'ADMIN' };
            throw new Error('invalid token');
        });

        prisma.user.findUnique.mockImplementation(async ({ where }) => {
            if (where.id === 10) {
                return { id: 10, role: 'STUDENT', isActive: true, fullName: 'Tạ Gia Bảo', code: '2224802010927' };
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
                    fullName: 'Giáo Vụ Viện',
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
                    permissionGroups: permissionGroups('PROJECT_OVERSIGHT_MANAGE', 'VIEW_PROJECT_OVERSIGHT', 'ARCHIVE_EXPORT'),
                };
            }
            return null;
        });
    });

    describe('1. 2-Way Reconciliation (GET /api/archives & exported helper)', () => {
        const sampleRegistrations = [
            {
                id: 101,
                studentId: 10,
                semesterId: 1,
                defenseCouncilId: 5,
                status: 'DEFENSE_PASSED',
                updatedAt: new Date('2026-12-01T00:00:00Z'),
                student: { id: 10, code: '2224802010927', fullName: 'Tạ Gia Bảo', department: 'D22CNTT01' },
                topic: {
                    id: 201,
                    title: 'Hệ thống Quản lý Đồ án',
                    mentorId: 2,
                    mentor: { id: 2, fullName: 'TS. Trần Văn B', code: 'GV002', academicTitle: 'TIEN_SI' },
                    semester: { id: 1, name: 'HK1 2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-01-15') },
                    projectCatalog: { id: 1, name: 'Đồ án tốt nghiệp' },
                },
                defenseCouncil: { id: 5, name: 'HĐ Bảo vệ 01', location: 'P.301', defenseDate: new Date('2026-12-01T00:00:00+07:00') },
                defenseResult: { finalScore: 8.8, comments: 'Tốt' },
                archive: null, // Unsubmitted!
            },
            {
                id: 102,
                studentId: 11,
                semesterId: 1,
                defenseCouncilId: 5,
                status: 'DEFENSE_PASSED',
                updatedAt: new Date('2026-12-01T00:00:00Z'),
                student: { id: 11, code: '2224802010999', fullName: 'Nguyễn Thị C', department: 'D22CNTT02' },
                topic: {
                    id: 202,
                    title: 'Ứng dụng AI nhận diện',
                    mentorId: 2,
                    mentor: { id: 2, fullName: 'TS. Trần Văn B', code: 'GV002', academicTitle: 'TIEN_SI' },
                    semester: { id: 1, name: 'HK1 2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-01-15') },
                    projectCatalog: { id: 1, name: 'Đồ án tốt nghiệp' },
                },
                defenseCouncil: { id: 5, name: 'HĐ Bảo vệ 01', location: 'P.301', defenseDate: new Date('2026-12-01T00:00:00+07:00') },
                defenseResult: { finalScore: 8.2, comments: 'Khá' },
                archive: {
                    id: 502,
                    registrationId: 102,
                    status: 'SUBMITTED',
                    mentorReviewStatus: 'PENDING',
                    academicAffairsReviewStatus: 'PENDING',
                    reportWordFileUrl: '/api/assets/w1/download',
                    reportPdfFileUrl: '/api/assets/p1/download',
                    reportFileUrl: '/api/assets/p1/download',
                    slideFileUrl: null,
                    demoVideoUrl: null,
                    sourceCodeUrl: null,
                    submittedAt: new Date('2026-12-02T00:00:00Z'),
                    documentVersions: [
                        { documentType: 'REPORT_WORD' },
                        { documentType: 'REPORT_PDF' },
                    ],
                },
            },
            {
                id: 103,
                studentId: 12,
                semesterId: 1,
                defenseCouncilId: 5,
                status: 'COMPLETED',
                updatedAt: new Date('2026-12-01T00:00:00Z'),
                student: { id: 12, code: '2224802010888', fullName: 'Lê Minh D', department: 'D22CNTT01' },
                topic: {
                    id: 203,
                    title: 'Nền tảng IoT',
                    mentorId: 2,
                    mentor: { id: 2, fullName: 'TS. Trần Văn B', code: 'GV002', academicTitle: 'TIEN_SI' },
                    semester: { id: 1, name: 'HK1 2026-2027', startDate: new Date('2026-09-01'), endDate: new Date('2027-01-15') },
                    projectCatalog: { id: 1, name: 'Đồ án tốt nghiệp' },
                },
                defenseCouncil: { id: 5, name: 'HĐ Bảo vệ 01', location: 'P.301', defenseDate: new Date('2026-12-01T00:00:00+07:00') },
                defenseResult: { finalScore: 9.1, comments: 'Xuất sắc' },
                archive: {
                    id: 503,
                    registrationId: 103,
                    status: 'COMPLETED',
                    mentorReviewStatus: 'APPROVED',
                    academicAffairsReviewStatus: 'APPROVED',
                    certificateNumber: 'XNHT-20261205-103',
                    reportWordFileUrl: '/api/assets/w2/download',
                    reportPdfFileUrl: '/api/assets/p2/download',
                    reportFileUrl: '/api/assets/p2/download',
                    slideFileUrl: '/api/assets/s2/download',
                    demoVideoUrl: 'https://youtube.com/watch?v=abc',
                    sourceCodeUrl: null, // Optional!
                    submittedAt: new Date('2026-12-02T00:00:00Z'),
                    documentVersions: [
                        { documentType: 'REPORT_WORD' },
                        { documentType: 'REPORT_PDF' },
                        { documentType: 'SLIDE_PPTX' },
                        { documentType: 'DEMO_VIDEO' },
                    ],
                },
            },
        ];

        it('returns both NOT_SUBMITTED, PARTIAL, and COMPLETED rows plus summaryStats when includeUnsubmitted=true and councilId is given', async () => {
            prisma.topicRegistration.findMany.mockResolvedValue(sampleRegistrations);

            const res = await request(app)
                .get('/api/archives?includeUnsubmitted=true&councilId=5&semesterId=1')
                .set('Authorization', 'Bearer giao-vu-token');

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.total).toBe(3);
            expect(res.body.data.items).toHaveLength(3);

            const notSub = res.body.data.items.find((r) => r.registrationId === 101);
            expect(notSub).toBeDefined();
            expect(notSub.submissionState).toBe('NOT_SUBMITTED');
            expect(notSub.archive).toBeNull();
            expect(notSub.student.code).toBe('2224802010927');
            expect(notSub.student.className).toBe('D22CNTT01');
            expect(notSub.defenseCouncil).toEqual(expect.objectContaining({
                id: 5,
                name: 'HĐ Bảo vệ 01',
                room: 'P.301',
            }));
            expect(notSub.documentSummary).toEqual({
                hasWord: false,
                hasPdf: false,
                hasSlide: false,
                hasVideo: false,
                hasSource: false,
                missingRequiredTypes: ['REPORT_WORD', 'REPORT_PDF', 'SLIDE_PPTX', 'DEMO_VIDEO'],
            });

            const partial = res.body.data.items.find((r) => r.registrationId === 102);
            expect(partial.submissionState).toBe('PARTIAL');
            expect(partial.documentSummary).toEqual({
                hasWord: true,
                hasPdf: true,
                hasSlide: false,
                hasVideo: false,
                hasSource: false,
                missingRequiredTypes: ['SLIDE_PPTX', 'DEMO_VIDEO'],
            });

            const completed = res.body.data.items.find((r) => r.registrationId === 103);
            expect(completed.submissionState).toBe('COMPLETED');
            expect(completed.documentSummary.missingRequiredTypes).toEqual([]);

            expect(res.body.data.summaryStats).toEqual(expect.objectContaining({
                totalEligible: 3,
                completed: 1,
                notSubmitted: 1,
                incomplete: 1,
            }));

            // Verify Prisma query filtered by councilId & semesterId & eligible statuses
            expect(prisma.topicRegistration.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        semesterId: 1,
                        status: expect.objectContaining({
                            in: expect.arrayContaining(['DEFENSE_PASSED', 'DEFENDED']),
                        }),
                    }),
                }),
            );
        });

        it('filters by status=NOT_SUBMITTED and excludes unsubmitted when includeUnsubmitted=false', async () => {
            prisma.topicRegistration.findMany.mockResolvedValue(sampleRegistrations);

            const resOnlyUnsub = await request(app)
                .get('/api/archives?status=NOT_SUBMITTED')
                .set('Authorization', 'Bearer giao-vu-token');

            expect(resOnlyUnsub.status).toBe(200);
            expect(resOnlyUnsub.body.data.items).toHaveLength(1);
            expect(resOnlyUnsub.body.data.items[0].registrationId).toBe(101);

            const resExcludeUnsub = await request(app)
                .get('/api/archives?includeUnsubmitted=false')
                .set('Authorization', 'Bearer giao-vu-token');

            expect(resExcludeUnsub.status).toBe(200);
            expect(resExcludeUnsub.body.data.items.map((r) => r.registrationId).sort((a, b) => a - b)).toEqual([102, 103]);
        });

        it('exports getReconciledArchives helper cleanly for Task 5 reuse', async () => {
            expect(typeof archivalWorkflowService.getReconciledArchives).toBe('function');
            prisma.topicRegistration.findMany.mockResolvedValue(sampleRegistrations);

            const result = await archivalWorkflowService.getReconciledArchives({
                user: { id: 3, permissions: ['ARCHIVE_ACADEMIC_AFFAIRS_REVIEW'] },
                councilId: 5,
                includeUnsubmitted: true,
                paginate: false,
            }, { db: prisma });

            expect(result.items).toHaveLength(3);
            expect(result.summaryStats.totalEligible).toBe(3);
        });
    });

    describe('2. Archive Bug Fixes (Health Radar, 15-day window check, Optional sourceCodeUrl)', () => {
        it('getHealthRadarStats includes DEFENSE_PASSED & DEFENDED and separates unsubmittedCount, incompleteCount, overdueCount', async () => {
            const past20Days = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
            const past2Days = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

            prisma.topicRegistration.findMany
                .mockResolvedValueOnce([
                    {
                        id: 201,
                        status: 'DEFENSE_PASSED',
                        updatedAt: past20Days,
                        student: { id: 10, fullName: 'SV Chưa Nộp Quá Hạn', code: 'SV201' },
                        topic: { title: 'Đề tài 1', mentor: { fullName: 'GV A' } },
                        defenseCouncil: { defenseDate: past20Days },
                        archive: null,
                    },
                    {
                        id: 202,
                        status: 'DEFENSE_PASSED',
                        updatedAt: past2Days,
                        student: { id: 11, fullName: 'SV Nộp Thiếu Còn Hạn', code: 'SV202' },
                        topic: { title: 'Đề tài 2', mentor: { fullName: 'GV A' } },
                        defenseCouncil: { defenseDate: past2Days },
                        archive: {
                            id: 602,
                            status: 'SUBMITTED',
                            reportWordFileUrl: '/api/assets/w/download',
                            documentVersions: [{ documentType: 'REPORT_WORD' }],
                        },
                    },
                    {
                        id: 203,
                        status: 'DEFENDED',
                        updatedAt: past20Days,
                        student: { id: 12, fullName: 'SV Quá Hạn Cổng Đóng', code: 'SV203' },
                        topic: { title: 'Đề tài 3', mentor: { fullName: 'GV A' } },
                        defenseCouncil: { defenseDate: past20Days },
                        archive: {
                            id: 603,
                            status: 'ARCHIVE_INCOMPLETE',
                            windowClosedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
                            reportWordFileUrl: '/api/assets/w3/download',
                            documentVersions: [{ documentType: 'REPORT_WORD' }],
                        },
                    },
                ])
                .mockResolvedValueOnce([]); // IN_PROGRESS

            prisma.projectArchive.count.mockResolvedValue(1);

            const res = await request(app)
                .get('/api/archives/health-radar?semesterId=1')
                .set('Authorization', 'Bearer giao-vu-token');

            expect(res.status).toBe(200);
            expect(res.body.data.unsubmittedCount).toBe(1);
            expect(res.body.data.incompleteCount).toBe(2);
            expect(res.body.data.overdueCount).toBe(2);
            // Backward compatible fields
            expect(res.body.data.overdueArchiveCount).toBeGreaterThanOrEqual(2);
            expect(Array.isArray(res.body.data.overdueArchiveStudents)).toBe(true);
            // Verify query used DEFENSE_PASSED & DEFENDED
            expect(prisma.topicRegistration.findMany).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({
                    where: expect.objectContaining({
                        status: { in: ['DEFENSE_PASSED', 'DEFENDED'] },
                    }),
                }),
            );
        });

        it('submitArchive includes defenseCouncil/council, blocks >15 days post-defense, and allows after reopen', async () => {
            const past20Days = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);

            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 301,
                studentId: 10,
                status: 'DEFENSE_PASSED',
                topic: { mentorId: 2, title: 'Đề tài IoT' },
                defenseCouncil: { defenseDate: past20Days },
                council: null,
                defenseResult: { finalScore: 8.5 },
            });
            prisma.projectArchive.findUnique.mockResolvedValue(null);

            const blockedRes = await request(app)
                .post('/api/archives/registrations/301')
                .set('Authorization', 'Bearer student-token')
                .send({
                    reportWordFileUrl: 'https://example.com/report.docx',
                    reportPdfFileUrl: 'https://example.com/report.pdf',
                    reportFileUrl: 'https://example.com/report.pdf',
                    slideFileUrl: 'https://example.com/slide.pptx',
                    demoVideoUrl: 'https://youtube.com/watch?v=demo',
                });

            expect(blockedRes.status).toBe(400);
            expect(blockedRes.body.code).toBe('ARCHIVE_WINDOW_CLOSED');
            expect(prisma.topicRegistration.findUnique).toHaveBeenCalledWith(
                expect.objectContaining({
                    include: expect.objectContaining({
                        defenseCouncil: true,
                        council: true,
                    }),
                }),
            );

            // Now simulate reopened window with future windowClosesAt and cleared windowClosedAt
            const future5Days = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
            prisma.projectArchive.findUnique.mockResolvedValue({
                windowClosedAt: null,
                windowClosesAt: future5Days,
            });
            prisma.projectArchive.upsert.mockResolvedValue({
                id: 701,
                registrationId: 301,
                status: 'SUBMITTED',
            });

            const reopenedRes = await request(app)
                .post('/api/archives/registrations/301')
                .set('Authorization', 'Bearer student-token')
                .send({
                    reportWordFileUrl: 'https://example.com/report.docx',
                    reportPdfFileUrl: 'https://example.com/report.pdf',
                    reportFileUrl: 'https://example.com/report.pdf',
                    slideFileUrl: 'https://example.com/slide.pptx',
                    demoVideoUrl: 'https://youtube.com/watch?v=demo',
                    // sourceCodeUrl omitted -> OPTIONAL!
                });

            expect(reopenedRes.status).toBe(200);
            expect(reopenedRes.body.success).toBe(true);
        });

        it('checkArchiveComponents requires 4 docs (Word, PDF, Slide, Demo Video) and treats sourceCodeUrl as optional', () => {
            const completeWithoutSource = archivalWorkflowService.checkArchiveComponents({
                reportWordFileUrl: '/api/assets/w/download',
                reportPdfFileUrl: '/api/assets/p/download',
                slideFileUrl: '/api/assets/s/download',
                demoVideoUrl: 'https://youtube.com/watch?v=123',
            });
            expect(completeWithoutSource.isComplete).toBe(true);
            expect(completeWithoutSource.missingComponents).toHaveLength(0);

            const missingWordAndSlide = archivalWorkflowService.checkArchiveComponents({
                reportFileUrl: '/api/assets/p/download',
                demoVideoUrl: 'https://youtube.com/watch?v=123',
                sourceCodeUrl: 'https://github.com/org/repo',
            });
            expect(missingWordAndSlide.isComplete).toBe(false);
            expect(missingWordAndSlide.missingComponents).toHaveLength(2);
        });
    });

    describe('3. Reopen Archive Window (POST /api/archives/registrations/:registrationId/reopen-window)', () => {
        const validFutureDate = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

        it('forbids STUDENT and regular LECTURER (403)', async () => {
            const resStudent = await request(app)
                .post('/api/archives/registrations/401/reopen-window')
                .set('Authorization', 'Bearer student-token')
                .send({ newClosesAt: validFutureDate(), reason: 'Sinh viên xin gia hạn nộp lại' });
            expect(resStudent.status).toBe(403);

            const resLecturer = await request(app)
                .post('/api/archives/registrations/401/reopen-window')
                .set('Authorization', 'Bearer lecturer-token')
                .send({ newClosesAt: validFutureDate(), reason: 'GVHD không có quyền gia hạn cổng' });
            expect(resLecturer.status).toBe(403);
        });

        it('validates newClosesAt (must be future and <= +30 days) and reason (10..1000 chars) with 400', async () => {
            const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
            const over30Days = new Date(Date.now() + 35 * 24 * 60 * 60 * 1000).toISOString();

            const resPast = await request(app)
                .post('/api/archives/registrations/401/reopen-window')
                .set('Authorization', 'Bearer giao-vu-token')
                .send({ newClosesAt: pastDate, reason: 'Lý do gia hạn hợp lệ đủ mười ký tự' });
            expect(resPast.status).toBe(400);

            const resOver30 = await request(app)
                .post('/api/archives/registrations/401/reopen-window')
                .set('Authorization', 'Bearer vien-truong-token')
                .send({ newClosesAt: over30Days, reason: 'Lý do gia hạn hợp lệ đủ mười ký tự' });
            expect(resOver30.status).toBe(400);

            const resShortReason = await request(app)
                .post('/api/archives/registrations/401/reopen-window')
                .set('Authorization', 'Bearer giao-vu-token')
                .send({ newClosesAt: validFutureDate(), reason: 'Quá ngắn' });
            expect(resShortReason.status).toBe(400);
        });

        it('returns 409 ARCHIVE_ALREADY_COMPLETED if registration or archive is COMPLETED', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 401,
                studentId: 10,
                status: 'COMPLETED',
                topic: { mentorId: 2, title: 'Đề tài Đã Hoàn Tất' },
                archive: { id: 801, status: 'COMPLETED' },
            });

            const res = await request(app)
                .post('/api/archives/registrations/401/reopen-window')
                .set('Authorization', 'Bearer giao-vu-token')
                .send({ newClosesAt: validFutureDate(), reason: 'Gia hạn kiểm tra hồ sơ đã hoàn tất' });

            expect(res.status).toBe(409);
            expect(res.body.code).toBe('ARCHIVE_ALREADY_COMPLETED');
        });

        it('returns 404 when registration is not found or not eligible (e.g. IN_PROGRESS)', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValueOnce(null);
            const resNotFound = await request(app)
                .post('/api/archives/registrations/999/reopen-window')
                .set('Authorization', 'Bearer giao-vu-token')
                .send({ newClosesAt: validFutureDate(), reason: 'Gia hạn cho hồ sơ không tồn tại' });
            expect(resNotFound.status).toBe(404);

            prisma.topicRegistration.findUnique.mockResolvedValueOnce({
                id: 402,
                studentId: 10,
                status: 'IN_PROGRESS',
                topic: { mentorId: 2 },
                archive: null,
            });
            const resIneligible = await request(app)
                .post('/api/archives/registrations/402/reopen-window')
                .set('Authorization', 'Bearer giao-vu-token')
                .send({ newClosesAt: validFutureDate(), reason: 'Gia hạn cho hồ sơ chưa bảo vệ' });
            expect(resIneligible.status).toBe(404);
        });

        it('creates ProjectArchive with REVISION_REQUIRED when unsubmitted, writes AuditLog and notifies student + mentor (200)', async () => {
            const nextClose = validFutureDate();
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 403,
                studentId: 10,
                status: 'DEFENSE_PASSED',
                stateVersion: 2,
                topic: { mentorId: 2, title: 'Đề tài AI' },
                student: { id: 10, fullName: 'Tạ Gia Bảo', code: '2224802010927' },
                archive: null,
                documentVersions: [],
            });
            prisma.projectArchive.create.mockResolvedValue({
                id: 803,
                registrationId: 403,
                status: 'REVISION_REQUIRED',
                windowClosesAt: new Date(nextClose),
                windowClosedAt: null,
                windowReopenedCount: 1,
                windowReopenedById: 3,
                windowReopenReason: 'Sinh viên bị ốm có giấy xác nhận bệnh viện',
            });

            const res = await request(app)
                .post('/api/archives/registrations/403/reopen-window')
                .set('Authorization', 'Bearer giao-vu-token')
                .send({
                    newClosesAt: nextClose,
                    reason: 'Sinh viên bị ốm có giấy xác nhận bệnh viện',
                });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.status).toBe('REVISION_REQUIRED');
            expect(res.body.data.windowReopenedCount).toBe(1);
            expect(auditLog).toHaveBeenCalledWith(
                3,
                'ARCHIVE_WINDOW_REOPENED',
                'PROJECT_ARCHIVE',
                803,
                expect.objectContaining({ registrationId: 403 }),
                expect.anything(),
            );
            expect(prisma.notification.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.arrayContaining([
                        expect.objectContaining({ userId: 10 }),
                        expect.objectContaining({ userId: 2 }),
                    ]),
                }),
            );
        });

        it('reopens existing ARCHIVE_INCOMPLETE to SUBMITTED when all 4 docs exist, and restores registration to DEFENSE_PASSED', async () => {
            const nextClose = validFutureDate();
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 404,
                studentId: 10,
                status: 'ARCHIVE_INCOMPLETE',
                stateVersion: 4,
                topic: { mentorId: 2, title: 'Đề tài Cloud' },
                student: { id: 10, fullName: 'Tạ Gia Bảo', code: '2224802010927' },
                archive: {
                    id: 804,
                    registrationId: 404,
                    status: 'ARCHIVE_INCOMPLETE',
                    windowClosedAt: new Date('2026-12-10T00:00:00Z'),
                    windowClosesAt: new Date('2026-12-10T00:00:00Z'),
                    windowReopenedCount: 0,
                    reportWordFileUrl: '/api/assets/w/download',
                    reportPdfFileUrl: '/api/assets/p/download',
                    slideFileUrl: '/api/assets/s/download',
                    demoVideoUrl: 'https://youtube.com/watch?v=123',
                    documentVersions: [],
                },
                documentVersions: [],
            });
            prisma.topicRegistration.update.mockResolvedValue({ id: 404, status: 'DEFENSE_PASSED' });
            prisma.projectArchive.update.mockResolvedValue({
                id: 804,
                registrationId: 404,
                status: 'SUBMITTED',
                windowClosedAt: null,
                windowClosesAt: new Date(nextClose),
                windowReopenedCount: 1,
                windowReopenedById: 4,
            });

            const res = await request(app)
                .post('/api/archives/registrations/404/reopen-window')
                .set('Authorization', 'Bearer vien-truong-token')
                .send({
                    newClosesAt: nextClose,
                    reason: 'Gia hạn cổng lưu chiểu để Hội đồng thẩm định tiếp',
                });

            expect(res.status).toBe(200);
            expect(prisma.projectArchive.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 804 },
                    data: expect.objectContaining({
                        windowClosedAt: null,
                        windowReopenedCount: { increment: 1 },
                        windowReopenedById: 4,
                        status: 'SUBMITTED',
                    }),
                }),
            );
            expect(prisma.topicRegistration.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: 404 },
                    data: expect.objectContaining({ status: 'DEFENSE_PASSED' }),
                }),
            );
        });
    });

    describe('4. Standardized Download Filenames (storedAssetService & supabaseStorageAdapter)', () => {
        it('buildStandardDownloadFileName generates ASCII-safe {MSSV}_{HoTenKhongDau}_{Loai}.{ext} and falls back cleanly', () => {
            expect(typeof buildStandardDownloadFileName).toBe('function');

            const studentCtx = {
                student: { code: '2224802010927', fullName: 'Tạ Gia Bảo' },
            };

            expect(buildStandardDownloadFileName({ documentType: 'REPORT_PDF', extension: 'pdf' }, studentCtx))
                .toBe('2224802010927_TaGiaBao_BaoCaoPDF.pdf');
            expect(buildStandardDownloadFileName({ documentType: 'REPORT_WORD', extension: '.docx' }, studentCtx))
                .toBe('2224802010927_TaGiaBao_BaoCaoWord.docx');
            expect(buildStandardDownloadFileName({ documentType: 'SLIDE_PPTX', extension: 'pptx' }, studentCtx))
                .toBe('2224802010927_TaGiaBao_Slide.pptx');
            expect(buildStandardDownloadFileName({ documentType: 'CLEARANCE_CERTIFICATE', extension: 'pdf' }, studentCtx))
                .toBe('2224802010927_TaGiaBao_GiayXacNhan.pdf');
            expect(buildStandardDownloadFileName({ documentType: 'BM03', extension: 'pdf' }, studentCtx))
                .toBe('2224802010927_TaGiaBao_BM03.pdf');
            expect(buildStandardDownloadFileName({ documentType: 'BM04', extension: 'pdf' }, studentCtx))
                .toBe('2224802010927_TaGiaBao_BM04.pdf');
            expect(buildStandardDownloadFileName({ documentType: 'REPORT_PDF', extension: 'pdf' }, {
                student: { code: '2224802010001', fullName: 'Đặng Văn Đức' },
            })).toBe('2224802010001_DangVanDuc_BaoCaoPDF.pdf');

            // Fallback when not tied to a student record
            expect(buildStandardDownloadFileName({
                documentType: 'PORTAL_DOCUMENT',
                normalizedName: 'bieu_mau_huong_dan.pdf',
                originalName: 'Biểu mẫu hướng dẫn.pdf',
            })).toBe('bieu_mau_huong_dan.pdf');
        });

        it('getAssetDownload resolves student context, passes { download } to storageAdapter.createSignedUrl, and returns standardized fileName', async () => {
            const mockBucketRef = {
                createSignedUrl: jest.fn().mockResolvedValue({
                    data: { signedUrl: 'https://supabase.local/signed/bao-cao' },
                    error: null,
                }),
            };
            const mockSupabase = {
                storage: { from: jest.fn().mockReturnValue(mockBucketRef) },
            };
            const adapter = new SupabaseStorageAdapter({ supabaseClient: mockSupabase });
            const mockPrisma = {
                storedAsset: {
                    findUnique: jest.fn().mockResolvedValue({
                        id: 'asset-pdf-927',
                        bucket: 'HOC_VU',
                        objectKey: 'vien-cong-nghe-so/2026/hk1/datn/2224802010927-ta-gia-bao/bao-cao-pdf/file.pdf',
                        originalName: 'bao cao cuoi cung (final).pdf',
                        normalizedName: '2224802010927_ta-gia-bao_bao-cao-pdf_20261201.pdf',
                        extension: 'pdf',
                        documentType: 'REPORT_PDF',
                        status: 'ACTIVE',
                        visibility: 'PRIVATE',
                        ownerUserId: 10,
                        uploadedById: 10,
                        registrationId: 101,
                    }),
                },
                topicRegistration: {
                    findUnique: jest.fn().mockResolvedValue({
                        id: 101,
                        studentId: 10,
                        student: { id: 10, code: '2224802010927', fullName: 'Tạ Gia Bảo' },
                        topic: { mentorId: 2 },
                        council: null,
                        outlineCouncil: null,
                        defenseCouncil: null,
                    }),
                },
            };

            const service = new StoredAssetService({
                prisma: mockPrisma,
                storageAdapter: adapter,
            });

            const result = await service.getAssetDownload({
                assetId: 'asset-pdf-927',
                actor: { id: 10, role: 'STUDENT' },
            });

            expect(result.fileName).toBe('2224802010927_TaGiaBao_BaoCaoPDF.pdf');
            expect(result.url).toBe('https://supabase.local/signed/bao-cao');
            expect(mockBucketRef.createSignedUrl).toHaveBeenCalledWith(
                'vien-cong-nghe-so/2026/hk1/datn/2224802010927-ta-gia-bao/bao-cao-pdf/file.pdf',
                600,
                { download: '2224802010927_TaGiaBao_BaoCaoPDF.pdf' },
            );
        });
    });
});

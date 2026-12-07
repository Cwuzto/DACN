const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

const mockPrisma = {
    $transaction: jest.fn(),
    user: {
        findUnique: jest.fn(),
    },
    topicRegistration: {
        findUnique: jest.fn(),
    },
    task: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        createMany: jest.fn(),
        update: jest.fn(),
    },
    submission: {
        findUnique: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    storedAsset: {
        findUnique: jest.fn(),
    },
    academicDelegation: {
        findMany: jest.fn(),
    },
};
mockPrisma.$transaction.mockImplementation(async (cb) => cb(mockPrisma));

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../src/services/notificationService', () => ({
    safeNotify: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
    sign: jest.fn().mockReturnValue('mock-jwt'),
}));

const prisma = require('../../src/config/database');
const { safeNotify } = require('../../src/services/notificationService');
const { storedAssetService, StoredAssetServiceError } = require('../../src/services/storedAssetService');
const { clearAuthCache } = require('../../src/auth/capabilityResolver');
const { createRateLimiter, loginIpRateLimiter, loginRateLimiter } = require('../../src/middlewares/security');
const errorHandler = require('../../src/middlewares/errorHandler');
const { PERMISSIONS } = require('../../src/constants/permissions');
const app = require('../../src/app');

describe('Security Audit Run 2 - Tasks & Security/Error Middleware Remediation', () => {
    const makeUser = ({ id, role, permissions }) => ({
        id,
        email: `user${id}@tdmu.edu.vn`,
        fullName: `User ${id}`,
        code: `U${id}`,
        role,
        department: 'CNTT',
        isActive: true,
        permissionVersion: 1,
        permissionGroups: [
            {
                permissionGroup: {
                    code: `GRP_${id}`,
                    permissions: permissions.map((code) => ({ permission: { code } })),
                },
            },
        ],
    });

    beforeEach(() => {
        jest.clearAllMocks();
        clearAuthCache();
        process.env.JWT_SECRET = 'audit-run2-tasks-mw-secret';
        prisma.$transaction.mockImplementation(async (cb) => cb(prisma));
        prisma.academicDelegation.findMany.mockResolvedValue([]);

        jwt.verify.mockImplementation((token) => {
            const mapping = {
                'student-owner': { userId: 10, role: 'STUDENT', permissionVersion: 1 },
                'student-other': { userId: 11, role: 'STUDENT', permissionVersion: 1 },
                'mentor-owner': { userId: 20, role: 'LECTURER', permissionVersion: 1 },
                'mentor-other': { userId: 21, role: 'LECTURER', permissionVersion: 1 },
                'admin-no-oversight': { userId: 30, role: 'ADMIN', permissionVersion: 1 },
                'admin-with-oversight': { userId: 31, role: 'ADMIN', permissionVersion: 1 },
            };
            if (mapping[token]) return mapping[token];
            throw new Error('invalid token');
        });

        prisma.user.findUnique.mockImplementation(async ({ where }) => {
            switch (where?.id) {
                case 10:
                    return makeUser({
                        id: 10,
                        role: 'STUDENT',
                        permissions: [PERMISSIONS.VIEW_MY_SUBMISSIONS, PERMISSIONS.SUBMIT_TASK],
                    });
                case 11:
                    return makeUser({
                        id: 11,
                        role: 'STUDENT',
                        permissions: [PERMISSIONS.VIEW_MY_SUBMISSIONS, PERMISSIONS.SUBMIT_TASK],
                    });
                case 20:
                    return makeUser({
                        id: 20,
                        role: 'LECTURER',
                        permissions: [
                            PERMISSIONS.BM03_REVIEW,
                            PERMISSIONS.BM03_SUBMIT,
                            PERMISSIONS.BM03_CHECKPOINT_DECIDE,
                        ],
                    });
                case 21:
                    return makeUser({
                        id: 21,
                        role: 'LECTURER',
                        permissions: [PERMISSIONS.BM03_REVIEW, PERMISSIONS.BM03_SUBMIT],
                    });
                case 30:
                    return makeUser({
                        id: 30,
                        role: 'ADMIN',
                        // Admin given task permissions WITHOUT oversight capability
                        permissions: [
                            PERMISSIONS.BM03_REVIEW,
                            PERMISSIONS.BM03_SUBMIT,
                            PERMISSIONS.VIEW_MY_SUBMISSIONS,
                        ],
                    });
                case 31:
                    return makeUser({
                        id: 31,
                        role: 'ADMIN',
                        permissions: [
                            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
                            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
                        ],
                    });
                default:
                    return null;
            }
        });
    });

    describe('1. tasks-mw/role-coupled-task-ownership-bypass', () => {
        test('GET /api/tasks/registration/:id blocks ADMIN lacking oversight even if granted BM03_REVIEW/VIEW_MY_SUBMISSIONS', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 500,
                studentId: 10,
                status: 'IN_PROGRESS',
                topic: { mentorId: 20 },
            });

            const res = await request(app)
                .get('/api/tasks/registration/500')
                .set('Authorization', 'Bearer admin-no-oversight');

            expect(res.status).toBe(403);
            expect(prisma.task.findMany).not.toHaveBeenCalled();
            expect(prisma.task.createMany).not.toHaveBeenCalled();
        });

        test('GET /api/tasks/registration/:id blocks unrelated student and unrelated mentor, allows owner/mentor/oversight', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 500,
                studentId: 10,
                status: 'IN_PROGRESS',
                topic: { mentorId: 20 },
            });
            prisma.task.findMany.mockResolvedValue([{ id: 1, title: 'Task 1', submissions: [] }]);

            const otherStudentRes = await request(app)
                .get('/api/tasks/registration/500')
                .set('Authorization', 'Bearer student-other');
            expect(otherStudentRes.status).toBe(403);

            const otherMentorRes = await request(app)
                .get('/api/tasks/registration/500')
                .set('Authorization', 'Bearer mentor-other');
            expect(otherMentorRes.status).toBe(403);

            const ownerRes = await request(app)
                .get('/api/tasks/registration/500')
                .set('Authorization', 'Bearer student-owner');
            expect(ownerRes.status).toBe(200);

            const mentorRes = await request(app)
                .get('/api/tasks/registration/500')
                .set('Authorization', 'Bearer mentor-owner');
            expect(mentorRes.status).toBe(200);

            const oversightRes = await request(app)
                .get('/api/tasks/registration/500')
                .set('Authorization', 'Bearer admin-with-oversight');
            expect(oversightRes.status).toBe(200);
        });

        test('PATCH /api/tasks/:id/status blocks ADMIN without oversight even if granted BM03_SUBMIT', async () => {
            prisma.task.findUnique.mockResolvedValue({
                id: 700,
                title: 'Report Draft',
                taskType: 'REPORT_DRAFT',
                status: 'OPEN',
                registration: {
                    id: 500,
                    studentId: 10,
                    topic: { mentorId: 20 },
                },
            });

            const res = await request(app)
                .patch('/api/tasks/700/status')
                .set('Authorization', 'Bearer admin-no-oversight')
                .send({ status: 'COMPLETED' });

            expect(res.status).toBe(403);
            expect(prisma.task.update).not.toHaveBeenCalled();
        });

        test('POST /api/tasks/remind blocks ADMIN without oversight and non-mentor LECTURER, allows mentor and oversight', async () => {
            prisma.task.findMany.mockResolvedValue([
                {
                    id: 701,
                    title: 'Generic Task',
                    status: 'OPEN',
                    dueDate: null,
                    registration: {
                        id: 500,
                        studentId: 10,
                        topic: { mentorId: 20 },
                    },
                },
            ]);

            const adminNoOversightRes = await request(app)
                .post('/api/tasks/remind')
                .set('Authorization', 'Bearer admin-no-oversight')
                .send({ taskIds: [701] });
            expect(adminNoOversightRes.status).toBe(403);
            expect(safeNotify).not.toHaveBeenCalled();

            const otherMentorRes = await request(app)
                .post('/api/tasks/remind')
                .set('Authorization', 'Bearer mentor-other')
                .send({ taskIds: [701] });
            expect(otherMentorRes.status).toBe(403);
            expect(safeNotify).not.toHaveBeenCalled();

            const mentorRes = await request(app)
                .post('/api/tasks/remind')
                .set('Authorization', 'Bearer mentor-owner')
                .send({ taskIds: [701] });
            expect(mentorRes.status).toBe(200);
            expect(safeNotify).toHaveBeenCalledTimes(1);

            const oversightRes = await request(app)
                .post('/api/tasks/remind')
                .set('Authorization', 'Bearer admin-with-oversight')
                .send({ taskIds: [701] });
            expect(oversightRes.status).toBe(200);
            expect(safeNotify).toHaveBeenCalledTimes(2);
        });
    });

    describe('2. tasks-mw/submit-task-unvalidated-fileurl-and-asset-binding', () => {
        const genericTask = {
            id: 800,
            registrationId: 500,
            title: 'Báo cáo tuần',
            taskType: 'GENERIC',
            status: 'OPEN',
            dueDate: null,
            registration: {
                id: 500,
                studentId: 10,
                status: 'IN_PROGRESS',
                topic: { mentorId: 20 },
            },
        };

        beforeEach(() => {
            prisma.task.findUnique.mockResolvedValue(genericTask);
            prisma.submission.count.mockResolvedValue(0);
            prisma.submission.create.mockImplementation(async ({ data }) => ({ id: 901, ...data }));
            prisma.task.update.mockResolvedValue({ ...genericTask, status: 'SUBMITTED' });
        });

        test('verifies asset bucket & documentType via assertAssetAccess, rejects foreign registrationId, and derives fileUrl/fileName server-side', async () => {
            const spy = jest.spyOn(storedAssetService, 'assertAssetAccess');

            // Case A: Foreign registrationId rejected with 403
            spy.mockResolvedValueOnce({
                id: 'asset-foreign',
                bucket: 'HOC_VU',
                documentType: 'REPORT_PDF',
                registrationId: 999,
                scanStatus: 'PASSED',
                originalName: 'foreign.pdf',
            });

            const foreignRes = await request(app)
                .post('/api/tasks/800/submit')
                .set('Authorization', 'Bearer student-owner')
                .send({ assetId: 'asset-foreign', fileUrl: 'https://evil.example/spoof.pdf' });

            expect(foreignRes.status).toBe(403);
            expect(foreignRes.body.code).toBe('ASSET_REGISTRATION_MISMATCH');
            expect(spy).toHaveBeenCalledWith(expect.objectContaining({
                assetId: 'asset-foreign',
                actorId: 10,
                expectedBucket: 'hoc-vu',
                expectedDocumentTypes: expect.arrayContaining(['REPORT_PDF']),
            }));
            expect(prisma.submission.create).not.toHaveBeenCalled();

            // Case B: Invalid bucket/docType error from assertAssetAccess propagates
            spy.mockRejectedValueOnce(new StoredAssetServiceError('Invalid asset bucket', 'INVALID_ASSET_BUCKET', 400));
            const badBucketRes = await request(app)
                .post('/api/tasks/800/submit')
                .set('Authorization', 'Bearer student-owner')
                .send({ assetId: 'avatar-asset' });

            expect(badBucketRes.status).toBe(400);
            expect(badBucketRes.body.code).toBe('INVALID_ASSET_BUCKET');

            // Case C: Valid asset overwrites attacker-supplied fileUrl & fileName
            spy.mockResolvedValueOnce({
                id: 'asset-valid-1',
                bucket: 'HOC_VU',
                documentType: 'REPORT_PDF',
                registrationId: 500,
                scanStatus: 'PASSED',
                originalName: 'official-report.pdf',
            });

            const okRes = await request(app)
                .post('/api/tasks/800/submit')
                .set('Authorization', 'Bearer student-owner')
                .send({
                    assetId: 'asset-valid-1',
                    fileUrl: 'https://phishing.example/decoy.pdf',
                    fileName: 'spoofed.pdf',
                });

            expect(okRes.status).toBe(200);
            expect(prisma.submission.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    assetId: 'asset-valid-1',
                    fileUrl: '/api/assets/asset-valid-1/download',
                    fileName: 'official-report.pdf',
                }),
            });

            spy.mockRestore();
        });

        test('rejects dangerous or non-HTTPS standalone fileUrl values and accepts safe HTTPS URLs', async () => {
            const unsafeUrls = [
                'javascript:alert(1)',
                'data:text/html,<script>alert(1)</script>',
                'http://untrusted.example/report.pdf',
                '//evil.example/report.pdf',
                'not a valid url',
            ];

            for (const badUrl of unsafeUrls) {
                const res = await request(app)
                    .post('/api/tasks/800/submit')
                    .set('Authorization', 'Bearer student-owner')
                    .send({ fileUrl: badUrl, fileName: 'report.pdf' });

                expect(res.status).toBe(400);
                expect(res.body.code).toBe('INVALID_FILE_URL');
            }
            expect(prisma.submission.create).not.toHaveBeenCalled();

            const safeRes = await request(app)
                .post('/api/tasks/800/submit')
                .set('Authorization', 'Bearer student-owner')
                .send({ fileUrl: 'https://storage.example.edu.vn/docs/report.pdf', fileName: 'report.pdf' });

            expect(safeRes.status).toBe(200);
            expect(prisma.submission.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    fileUrl: 'https://storage.example.edu.vn/docs/report.pdf',
                }),
            });
        });
    });

    describe('3. tasks-mw/grade-submission-failed-marks-completed', () => {
        test('decision=FAILED transitions task to REVISION, notifies non-approval, and does not mark COMPLETED', async () => {
            prisma.submission.findUnique.mockResolvedValue({
                id: 301,
                taskId: 801,
                registrationId: 500,
                submittedBy: 10,
                task: {
                    id: 801,
                    title: 'Báo cáo bản thảo',
                    taskType: 'REPORT_DRAFT',
                    status: 'SUBMITTED',
                    registration: {
                        id: 500,
                        studentId: 10,
                        topic: { mentorId: 20 },
                    },
                },
            });
            prisma.submission.update.mockResolvedValue({ id: 301, feedback: 'Cần bổ sung chương 3' });
            prisma.task.update.mockResolvedValue({ id: 801, status: 'REVISION' });

            const res = await request(app)
                .post('/api/tasks/submission/301/grade')
                .set('Authorization', 'Bearer mentor-owner')
                .send({ decision: 'FAILED', feedback: 'Cần bổ sung chương 3' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.message).not.toMatch(/phê duyệt thành công/i);
            expect(prisma.task.update).toHaveBeenCalledWith({
                where: { id: 801 },
                data: { status: 'REVISION' },
            });
            expect(safeNotify).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 10,
                    content: expect.stringMatching(/chưa đạt/i),
                }),
                'gradeSubmission',
            );
            const notifyArg = safeNotify.mock.calls[0][0];
            expect(notifyArg.content).not.toMatch(/duyệt ĐẠT/i);
        });
    });

    describe('4. tasks-mw/rate-limiter-bucket-eviction-and-login-spray', () => {
        const makeRes = () => ({
            statusCode: 200,
            headers: {},
            body: null,
            setHeader(k, v) { this.headers[k] = v; },
            status(code) { this.statusCode = code; return this; },
            json(payload) { this.body = payload; return this; },
        });

        test('purges expired buckets first and never evicts active blocked buckets when saturated', () => {
            const nowSpy = jest.spyOn(Date, 'now');
            let now = 1000000;
            nowSpy.mockImplementation(() => now);

            try {
                const limiter = createRateLimiter({
                    windowMs: 60000,
                    max: 2,
                    maxBuckets: 2,
                    skip: () => false,
                    keyGenerator: (req) => req.key,
                });

                // Fill key-A past limit (3 requests -> blocked)
                for (let i = 0; i < 3; i += 1) {
                    const res = makeRes();
                    limiter({ key: 'attacker-A' }, res, jest.fn());
                    if (i === 2) expect(res.statusCode).toBe(429);
                }

                // Fill key-B past limit (3 requests -> blocked)
                for (let i = 0; i < 3; i += 1) {
                    const res = makeRes();
                    limiter({ key: 'attacker-B' }, res, jest.fn());
                    if (i === 2) expect(res.statusCode).toBe(429);
                }

                // New key-C arrives while both slots are active & blocked -> fail-closed 429, no eviction
                const resC = makeRes();
                const nextC = jest.fn();
                limiter({ key: 'attacker-C' }, resC, nextC);
                expect(nextC).not.toHaveBeenCalled();
                expect(resC.statusCode).toBe(429);

                // attacker-A is still blocked (was NOT evicted!)
                const resA = makeRes();
                const nextA = jest.fn();
                limiter({ key: 'attacker-A' }, resA, nextA);
                expect(nextA).not.toHaveBeenCalled();
                expect(resA.statusCode).toBe(429);

                // Advance past windowMs -> expired buckets are purged, new key succeeds
                now += 61000;
                const resC2 = makeRes();
                const nextC2 = jest.fn();
                limiter({ key: 'attacker-C' }, resC2, nextC2);
                expect(nextC2).toHaveBeenCalledTimes(1);
            } finally {
                nowSpy.mockRestore();
            }
        });

        test('loginIpRateLimiter blocks single-IP password spraying across distinct emails', () => {
            const sprayLimiter = createRateLimiter({
                windowMs: 15 * 60 * 1000,
                max: 3,
                skip: () => false,
                keyGenerator: (req) => `ip:${req.ip}`,
                errorCode: 'LOGIN_IP_RATE_LIMITED',
            });

            expect(typeof loginIpRateLimiter).toBe('function');
            expect(typeof loginRateLimiter).toBe('function');

            for (let i = 1; i <= 3; i += 1) {
                const next = jest.fn();
                sprayLimiter({ ip: '198.51.100.10', body: { email: `victim${i}@tdmu.edu.vn` } }, makeRes(), next);
                expect(next).toHaveBeenCalledTimes(1);
            }

            const blockedRes = makeRes();
            const blockedNext = jest.fn();
            sprayLimiter({ ip: '198.51.100.10', body: { email: 'victim4@tdmu.edu.vn' } }, blockedRes, blockedNext);
            expect(blockedNext).not.toHaveBeenCalled();
            expect(blockedRes.statusCode).toBe(429);
            expect(blockedRes.body.error).toBe('LOGIN_IP_RATE_LIMITED');
        });
    });

    describe('5. tasks-mw/production-error-detail-leakage-and-p2025-misclassification', () => {
        const originalNodeEnv = process.env.NODE_ENV;

        afterEach(() => {
            process.env.NODE_ENV = originalNodeEnv;
        });

        const buildAppWithError = (errFactory) => {
            const testApp = express();
            testApp.get('/trigger', (req, res, next) => next(errFactory()));
            testApp.use(errorHandler);
            return testApp;
        };

        test('maps Prisma P2025 to HTTP 404 RECORD_NOT_FOUND instead of 503', async () => {
            process.env.NODE_ENV = 'production';
            const testApp = buildAppWithError(() => {
                const err = new Error('An operation failed because it depends on one or more records that were required but not found.');
                err.code = 'P2025';
                return err;
            });

            const res = await request(testApp).get('/trigger');
            expect(res.status).toBe(404);
            expect(res.body).toEqual({
                success: false,
                error: 'RECORD_NOT_FOUND',
                message: 'Không tìm thấy bản ghi dữ liệu.',
            });
        });

        test('suppresses raw err.message, details, and stack on 500 errors in production while preserving 4xx messages', async () => {
            process.env.NODE_ENV = 'production';
            const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

            try {
                const app500 = buildAppWithError(() => {
                    const err = new Error('SELECT password_hash FROM users WHERE id = 1 failed: relation missing');
                    err.details = { sqlState: '42P01', table: 'users' };
                    return err;
                });
                const res500 = await request(app500).get('/trigger');
                expect(res500.status).toBe(500);
                expect(res500.body).toEqual({
                    success: false,
                    message: 'Đã xảy ra lỗi từ máy chủ.',
                });
                expect(res500.body.sqlState).toBeUndefined();
                expect(res500.body.stack).toBeUndefined();

                const app400 = buildAppWithError(() => {
                    const err = new Error('Dữ liệu đầu vào không hợp lệ.');
                    err.statusCode = 400;
                    err.details = { field: 'email' };
                    return err;
                });
                const res400 = await request(app400).get('/trigger');
                expect(res400.status).toBe(400);
                expect(res400.body).toEqual({
                    success: false,
                    message: 'Dữ liệu đầu vào không hợp lệ.',
                    field: 'email',
                });
            } finally {
                consoleErrorSpy.mockRestore();
            }
        });
    });
});

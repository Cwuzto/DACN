const mockSemester = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
};

const mockTopic = {
    count: jest.fn(),
};

const mockTopicRegistration = {
    count: jest.fn(),
};

const mockCouncil = {
    count: jest.fn(),
};

const mockPeriodWorkflowPolicyVersion = {
    deleteMany: jest.fn(),
};

const mockProjectCatalog = {
    count: jest.fn(),
};

const mockRubricVersion = {
    count: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    deleteMany: jest.fn(),
};

const mockRubricCategory = {
    deleteMany: jest.fn(),
};

const mockUser = {
    findUnique: jest.fn(),
};

const mockStoredAsset = {
    findUnique: jest.fn().mockImplementation(async ({ where }) => ({
        id: where?.id || 'asset-bm01-tpl',
        status: 'ACTIVE',
        ownerUserId: 1,
        uploadedById: 1,
    })),
};

const mockPrisma = {
    user: mockUser,
    storedAsset: mockStoredAsset,
    semester: mockSemester,
    projectCatalog: mockProjectCatalog,
    topic: mockTopic,
    topicRegistration: mockTopicRegistration,
    council: mockCouncil,
    periodWorkflowPolicyVersion: mockPeriodWorkflowPolicyVersion,
    rubricVersion: mockRubricVersion,
    rubricCategory: mockRubricCategory,
    $transaction: jest.fn(async (cb) => {
        if (typeof cb === 'function') {
            return cb(mockPrisma);
        }
        return Promise.all(cb);
    }),
};

jest.mock('../../src/config/database', () => mockPrisma);

jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
}));

const request = require('supertest');
const prisma = require('../../src/config/database');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');

describe('Integration - semesters routes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'integration-secret';

        jwt.verify.mockImplementation((token) => {
            if (token === 'admin-token') return { userId: 1, role: 'ADMIN' };
            if (token === 'lecturer-token') return { userId: 2, role: 'LECTURER' };
            throw new Error('invalid token');
        });

        prisma.user.findUnique.mockImplementation(async ({ where }) => {
            if (where?.id === 1) {
                return {
                    id: 1,
                    email: 'admin@example.com',
                    fullName: 'Admin',
                    code: 'AD001',
                    role: 'ADMIN',
                    department: 'PDT',
                    isActive: true,
                    permissionGroups: [{
                        permissionGroup: {
                            code: 'QUAN_TRI_VIEN',
                            permissions: [
                                { permission: { code: 'SEMESTER_MANAGE' } },
                                { permission: { code: 'PROJECT_ASSIGNMENT_PUBLISH' } },
                            ],
                        },
                    }],
                };
            }
            if (where?.id === 2) {
                return {
                    id: 2,
                    email: 'lecturer@example.com',
                    fullName: 'Lecturer',
                    code: 'GV001',
                    role: 'LECTURER',
                    department: 'CNTT',
                    isActive: true,
                };
            }
            return null;
        });
    });

    test('GET /api/semesters returns semester list for authenticated user', async () => {
        prisma.semester.findMany.mockResolvedValue([
            {
                id: 1,
                name: 'HK1',
                startDate: new Date('2026-01-01T00:00:00.000Z'),
                endDate: new Date('2026-06-01T00:00:00.000Z'),
                registrationDeadline: new Date('2026-01-20T00:00:00.000Z'),
                defenseDate: null,
                status: 'ONGOING',
            },
        ]);

        const res = await request(app)
            .get('/api/semesters')
            .set('Authorization', 'Bearer admin-token');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Array.isArray(res.body.data)).toBe(true);
    });

    test('GET /api/semesters/readiness returns readiness status for SEMESTER_MANAGE user', async () => {
        prisma.projectCatalog.count.mockResolvedValue(1);
        prisma.rubricVersion.count.mockResolvedValue(1);
        prisma.rubricVersion.findFirst.mockResolvedValue({
            id: 7,
            version: 'v1_standard_14',
            title: 'Barem Chuẩn',
            status: 'ACTIVE',
            isActive: true,
            publishedAt: new Date('2026-01-10T00:00:00.000Z'),
            lockedAt: null,
            updatedAt: new Date('2026-01-10T00:00:00.000Z'),
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
        });

        const res = await request(app)
            .get('/api/semesters/readiness')
            .set('Authorization', 'Bearer admin-token');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.canCreate).toBe(true);
        expect(res.body.data.checks.projectCatalog).toEqual({ passed: true, count: 1, silent: true });
        expect(res.body.data.checks.rubric.passed).toBe(true);
        expect(res.body.data.checks.rubric.activeRubric.version).toBe('v1_standard_14');
    });

    test('GET /api/semesters/readiness rejects user without SEMESTER_MANAGE permission', async () => {
        const res = await request(app)
            .get('/api/semesters/readiness')
            .set('Authorization', 'Bearer lecturer-token');

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
    });

    test('POST /api/semesters rejects non-admin role', async () => {
        const res = await request(app)
            .post('/api/semesters')
            .set('Authorization', 'Bearer lecturer-token')
            .send({
                name: 'HK2',
                startDate: '2026-07-01T00:00:00.000Z',
                registrationDeadline: '2026-07-20T00:00:00.000Z',
                endDate: '2026-12-01T00:00:00.000Z',
            });

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
    });

    test('POST /api/semesters persists outline submission window and template asset', async () => {
        prisma.semester.create.mockResolvedValue({
            id: 2,
            name: 'HK2 2026',
            code: 'DATN-HK2-2026',
            startDate: new Date('2026-07-01T00:00:00.000Z'),
            endDate: new Date('2026-12-01T00:00:00.000Z'),
            registrationDeadline: new Date('2026-07-20T00:00:00.000Z'),
            outlineSubmissionOpenAt: new Date('2026-08-01T00:00:00.000Z'),
            outlineSubmissionDeadline: new Date('2026-08-15T00:00:00.000Z'),
            outlineTemplateAssetId: 'asset-bm01-tpl',
            outlineTemplateFileUrl: '/api/assets/asset-bm01-tpl/download',
            status: 'UPCOMING',
            registrationOpen: false,
        });

        const res = await request(app)
            .post('/api/semesters')
            .set('Authorization', 'Bearer admin-token')
            .send({
                name: 'HK2 2026',
                startDate: '2026-07-01T00:00:00.000Z',
                registrationDeadline: '2026-07-20T00:00:00.000Z',
                endDate: '2026-12-01T00:00:00.000Z',
                outlineSubmissionOpenAt: '2026-08-01T00:00:00.000Z',
                outlineSubmissionDeadline: '2026-08-15T00:00:00.000Z',
                outlineTemplateAssetId: 'asset-bm01-tpl',
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(prisma.semester.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                outlineSubmissionOpenAt: new Date('2026-08-01T00:00:00.000Z'),
                outlineSubmissionDeadline: new Date('2026-08-15T00:00:00.000Z'),
                outlineTemplateAssetId: 'asset-bm01-tpl',
                outlineTemplateFileUrl: '/api/assets/asset-bm01-tpl/download',
            }),
        }));
    });

    test('POST /api/semesters rejects invalid outline window order', async () => {
        const res = await request(app)
            .post('/api/semesters')
            .set('Authorization', 'Bearer admin-token')
            .send({
                name: 'HK2 2026',
                startDate: '2026-07-01T00:00:00.000Z',
                registrationDeadline: '2026-07-20T00:00:00.000Z',
                endDate: '2026-12-01T00:00:00.000Z',
                outlineSubmissionOpenAt: '2026-08-20T00:00:00.000Z',
                outlineSubmissionDeadline: '2026-08-10T00:00:00.000Z',
            });

        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_OUTLINE_WINDOWS');
    });

    test('PUT /api/semesters/:id updates outline submission window and template asset', async () => {
        prisma.semester.findUnique.mockResolvedValue({
            id: 1,
            name: 'HK1',
            startDate: new Date('2026-01-01T00:00:00.000Z'),
            endDate: new Date('2026-06-01T00:00:00.000Z'),
            registrationDeadline: new Date('2026-01-20T00:00:00.000Z'),
            outlineSubmissionOpenAt: null,
            outlineSubmissionDeadline: null,
            outlineTemplateAssetId: null,
            outlineTemplateFileUrl: null,
        });
        prisma.semester.update.mockResolvedValue({
            id: 1,
            name: 'HK1',
            startDate: new Date('2026-01-01T00:00:00.000Z'),
            endDate: new Date('2026-06-01T00:00:00.000Z'),
            registrationDeadline: new Date('2026-01-20T00:00:00.000Z'),
            outlineSubmissionOpenAt: new Date('2026-02-01T00:00:00.000Z'),
            outlineSubmissionDeadline: new Date('2026-02-15T00:00:00.000Z'),
            outlineTemplateAssetId: 'new-tpl-id',
            outlineTemplateFileUrl: '/api/assets/new-tpl-id/download',
            status: 'COMPLETED',
            registrationOpen: false,
        });

        const res = await request(app)
            .put('/api/semesters/1')
            .set('Authorization', 'Bearer admin-token')
            .send({
                outlineSubmissionOpenAt: '2026-02-01T00:00:00.000Z',
                outlineSubmissionDeadline: '2026-02-15T00:00:00.000Z',
                outlineTemplateAssetId: 'new-tpl-id',
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(prisma.semester.update).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 1 },
            data: expect.objectContaining({
                outlineSubmissionOpenAt: new Date('2026-02-01T00:00:00.000Z'),
                outlineSubmissionDeadline: new Date('2026-02-15T00:00:00.000Z'),
                outlineTemplateAssetId: 'new-tpl-id',
                outlineTemplateFileUrl: '/api/assets/new-tpl-id/download',
            }),
        }));
    });

    test('PATCH /api/semesters/:id/registration-toggle validates boolean payload', async () => {
        const res = await request(app)
            .patch('/api/semesters/1/registration-toggle')
            .set('Authorization', 'Bearer admin-token')
            .send({ registrationOpen: 'true' });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
    });

    test('PATCH /api/semesters/:id/registration-toggle rejects opening outside registration window', async () => {
        prisma.semester.findUnique.mockResolvedValue({
            id: 1,
            name: 'HK Future',
            startDate: new Date('2099-01-10T00:00:00.000Z'),
            registrationDeadline: new Date('2099-01-20T00:00:00.000Z'),
            endDate: new Date('2099-06-01T00:00:00.000Z'),
            defenseDate: null,
            registrationOpen: false,
        });
        const res = await request(app)
            .patch('/api/semesters/1/registration-toggle')
            .set('Authorization', 'Bearer admin-token')
            .send({ registrationOpen: true });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(typeof res.body.message).toBe('string');
        expect(res.body.message.length).toBeGreaterThan(0);
        expect(prisma.semester.update).not.toHaveBeenCalled();
    });

    test('DELETE /api/semesters/:id rejects non-admin role', async () => {
        const res = await request(app)
            .delete('/api/semesters/1')
            .set('Authorization', 'Bearer lecturer-token');

        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
    });

    test('DELETE /api/semesters/:id returns 409 PERIOD_NOT_EMPTY if academic records exist', async () => {
        prisma.semester.findUnique.mockResolvedValue({ id: 1, name: 'HK1' });
        prisma.topic.count.mockResolvedValue(0);
        prisma.topicRegistration.count.mockResolvedValue(2);
        prisma.council.count.mockResolvedValue(0);

        const res = await request(app)
            .delete('/api/semesters/1')
            .set('Authorization', 'Bearer admin-token');

        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.code).toBe('PERIOD_NOT_EMPTY');
        expect(prisma.semester.delete).not.toHaveBeenCalled();
    });

    test('DELETE /api/semesters/:id successfully deletes empty semester in transaction', async () => {
        prisma.semester.findUnique.mockResolvedValue({
            id: 1,
            name: 'HK1',
            lockedPolicyVersionId: 10,
            lockedDefenseRubricVersionId: null,
        });
        prisma.topic.count.mockResolvedValue(0);
        prisma.topicRegistration.count.mockResolvedValue(0);
        prisma.council.count.mockResolvedValue(0);
        prisma.rubricVersion.findMany.mockResolvedValue([]);

        const res = await request(app)
            .delete('/api/semesters/1')
            .set('Authorization', 'Bearer admin-token');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(prisma.$transaction).toHaveBeenCalled();
        expect(prisma.semester.update).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 1 },
            data: expect.objectContaining({
                lockedPolicyVersionId: null,
                lockedDefenseRubricVersionId: null,
            }),
        }));
        expect(prisma.periodWorkflowPolicyVersion.deleteMany).toHaveBeenCalledWith({
            where: { semesterId: 1 },
        });
        expect(prisma.semester.delete).toHaveBeenCalledWith({
            where: { id: 1 },
        });
    });
});

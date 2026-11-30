const mockSemester = {
    create: jest.fn(),
    findUnique: jest.fn(),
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

const mockPrisma = {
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

const prisma = require('../../src/config/database');
const semesterController = require('../../src/controllers/semesterController');
const { createMockReq, createMockRes, createNext } = require('../helpers/http');

describe('semesterController', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('createSemester stores midtermReportDate when provided', async () => {
        prisma.semester.create.mockImplementation(async ({ data }) => ({
            id: 1,
            ...data,
        }));

        const req = createMockReq({
            body: {
                name: 'HK1 2026',
                startDate: '2026-01-01T00:00:00.000Z',
                registrationDeadline: '2026-01-20T00:00:00.000Z',
                midtermReportDate: '2026-03-01T00:00:00.000Z',
                endDate: '2026-06-01T00:00:00.000Z',
                registrationOpen: true,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await semesterController.createSemester(req, res, next);

        expect(prisma.semester.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    midtermReportDate: new Date('2026-03-01T00:00:00.000Z'),
                }),
            })
        );
        expect(res.status).toHaveBeenCalledWith(201);
        expect(next).not.toHaveBeenCalled();
    });

    test('updateSemester can clear midtermReportDate', async () => {
        prisma.semester.findUnique.mockResolvedValue({
            id: 2,
            name: 'HK2 2026',
            startDate: new Date('2026-07-01T00:00:00.000Z'),
            registrationDeadline: new Date('2026-07-20T00:00:00.000Z'),
            midtermReportDate: new Date('2026-09-01T00:00:00.000Z'),
            defenseDate: null,
            endDate: new Date('2026-12-20T00:00:00.000Z'),
            registrationOpen: true,
        });
        prisma.semester.update.mockImplementation(async ({ data }) => ({
            id: 2,
            ...data,
        }));

        const req = createMockReq({
            params: { id: '2' },
            body: {
                midtermReportDate: null,
            },
        });
        const res = createMockRes();
        const next = createNext();

        await semesterController.updateSemester(req, res, next);

        expect(prisma.semester.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 2 },
                data: expect.objectContaining({
                    midtermReportDate: null,
                }),
            })
        );
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
        expect(next).not.toHaveBeenCalled();
    });

    test('toggleSemesterRegistration rejects non-boolean payload', async () => {
        const req = createMockReq({
            params: { id: '3' },
            body: { registrationOpen: 'true' },
        });
        const res = createMockRes();
        const next = createNext();

        await semesterController.toggleSemesterRegistration(req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(prisma.semester.update).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    test('deleteSemester blocks delete when related data exists with 409 PERIOD_NOT_EMPTY', async () => {
        prisma.semester.findUnique.mockResolvedValue({ id: 4, name: 'HK4' });
        prisma.topic.count.mockResolvedValue(1);
        prisma.topicRegistration.count.mockResolvedValue(0);
        prisma.council.count.mockResolvedValue(0);

        const req = createMockReq({
            params: { id: '4' },
        });
        const res = createMockRes();
        const next = createNext();

        await semesterController.deleteSemester(req, res, next);

        expect(res.status).toHaveBeenCalledWith(409);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            success: false,
            code: 'PERIOD_NOT_EMPTY',
        }));
        expect(prisma.semester.delete).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    test('deleteSemester cleans up policies and rubrics in transaction when empty', async () => {
        prisma.semester.findUnique.mockResolvedValue({
            id: 5,
            name: 'HK5',
            lockedPolicyVersionId: 10,
            lockedDefenseRubricVersionId: 20,
        });
        prisma.topic.count.mockResolvedValue(0);
        prisma.topicRegistration.count.mockResolvedValue(0);
        prisma.council.count.mockResolvedValue(0);
        prisma.rubricVersion.findMany.mockResolvedValue([{ id: 20 }]);

        const req = createMockReq({
            params: { id: '5' },
        });
        const res = createMockRes();
        const next = createNext();

        await semesterController.deleteSemester(req, res, next);

        expect(prisma.$transaction).toHaveBeenCalled();
        expect(prisma.semester.update).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 5 },
            data: expect.objectContaining({
                lockedPolicyVersionId: null,
                lockedDefenseRubricVersionId: null,
            }),
        }));
        expect(prisma.periodWorkflowPolicyVersion.deleteMany).toHaveBeenCalledWith({
            where: { semesterId: 5 },
        });
        expect(prisma.rubricCategory.deleteMany).toHaveBeenCalledWith({
            where: { rubricVersionId: { in: [20] } },
        });
        expect(prisma.rubricVersion.deleteMany).toHaveBeenCalledWith({
            where: { id: { in: [20] } },
        });
        expect(prisma.semester.delete).toHaveBeenCalledWith({
            where: { id: 5 },
        });
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            success: true,
        }));
        expect(next).not.toHaveBeenCalled();
    });

    test('getSemesterReadiness returns canCreate=true when active catalog and active rubric exist', async () => {
        const appliedDate = new Date('2026-02-15T08:30:00.000Z');
        prisma.projectCatalog.count.mockResolvedValue(2);
        prisma.rubricVersion.count.mockResolvedValue(1);
        prisma.rubricVersion.findFirst.mockResolvedValue({
            id: 11,
            version: 'v1_standard_14',
            title: 'Barem Chuẩn ĐATN',
            status: 'ACTIVE',
            isActive: true,
            publishedAt: null,
            lockedAt: appliedDate,
            updatedAt: new Date('2026-02-10T00:00:00.000Z'),
            createdAt: new Date('2026-02-01T00:00:00.000Z'),
        });

        const req = createMockReq();
        const res = createMockRes();
        const next = createNext();

        await semesterController.getSemesterReadiness(req, res, next);

        expect(prisma.projectCatalog.count).toHaveBeenCalledWith({ where: { isActive: true } });
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: {
                canCreate: true,
                checks: {
                    projectCatalog: {
                        passed: true,
                        count: 2,
                        silent: true,
                    },
                    rubric: {
                        passed: true,
                        count: 1,
                        activeRubric: {
                            id: 11,
                            name: 'Barem Chuẩn ĐATN',
                            title: 'Barem Chuẩn ĐATN',
                            version: 'v1_standard_14',
                            status: 'ACTIVE',
                            appliedAt: appliedDate,
                        },
                        actionPath: '/admin/rubric-management',
                    },
                },
            },
        });
        expect(next).not.toHaveBeenCalled();
    });

    test('getSemesterReadiness returns canCreate=false when active rubric is missing', async () => {
        prisma.projectCatalog.count.mockResolvedValue(1);
        prisma.rubricVersion.count.mockResolvedValue(0);
        prisma.rubricVersion.findFirst.mockResolvedValue(null);

        const req = createMockReq();
        const res = createMockRes();
        const next = createNext();

        await semesterController.getSemesterReadiness(req, res, next);

        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: {
                canCreate: false,
                checks: {
                    projectCatalog: {
                        passed: true,
                        count: 1,
                        silent: true,
                    },
                    rubric: {
                        passed: false,
                        count: 0,
                        activeRubric: null,
                        actionPath: '/admin/rubric-management',
                    },
                },
            },
        });
        expect(next).not.toHaveBeenCalled();
    });

    test('getSemesterReadiness returns canCreate=false when active projectCatalog is missing (silent check)', async () => {
        const publishedDate = new Date('2026-03-01T00:00:00.000Z');
        prisma.projectCatalog.count.mockResolvedValue(0);
        prisma.rubricVersion.count.mockResolvedValue(1);
        prisma.rubricVersion.findFirst.mockResolvedValue({
            id: 12,
            version: 'v2_2026',
            title: 'Barem 2026',
            status: 'ACTIVE',
            isActive: true,
            publishedAt: publishedDate,
            lockedAt: null,
            updatedAt: publishedDate,
            createdAt: publishedDate,
        });

        const req = createMockReq();
        const res = createMockRes();
        const next = createNext();

        await semesterController.getSemesterReadiness(req, res, next);

        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: {
                canCreate: false,
                checks: {
                    projectCatalog: {
                        passed: false,
                        count: 0,
                        silent: true,
                    },
                    rubric: {
                        passed: true,
                        count: 1,
                        activeRubric: {
                            id: 12,
                            name: 'Barem 2026',
                            title: 'Barem 2026',
                            version: 'v2_2026',
                            status: 'ACTIVE',
                            appliedAt: publishedDate,
                        },
                        actionPath: '/admin/rubric-management',
                    },
                },
            },
        });
        expect(next).not.toHaveBeenCalled();
    });
});

jest.mock('../../src/config/database', () => ({
    $transaction: jest.fn(),
    semester: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    topic: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
    },
    topicRegistration: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
    },
    projectCatalog: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
    },
    studentProjectEnrollment: {
        findFirst: jest.fn(),
    },
    periodWorkflowPolicyVersion: {
        findFirst: jest.fn(),
    },
    topicTitleAdjustment: {
        findUnique: jest.fn(),
        update: jest.fn(),
    },
    bm02aChangeRequest: {
        findUnique: jest.fn(),
    },
    topicAssignmentDecisionItem: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
    },
    topicAssignmentDecision: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    storedAsset: {
        findUnique: jest.fn(),
    },
    council: {
        findMany: jest.fn(),
        create: jest.fn(),
    },
    councilMember: {
        createMany: jest.fn(),
    },
}));

const express = require('express');
const request = require('supertest');
const prisma = require('../../src/config/database');
const topicController = require('../../src/controllers/topicController');
const registrationController = require('../../src/controllers/registrationController');
const semesterController = require('../../src/controllers/semesterController');
const outlineAutoSetupService = require('../../src/services/outlineAutoSetupService');
const academicDocumentService = require('../../src/services/academicDocumentService');
const { createMockReq, createMockRes, createNext } = require('../helpers/http');

describe('Audit Run-3 Batch 4 security remediations', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.$transaction.mockImplementation(async (cb) => cb(prisma));
    });

    describe('topicController proposal, title, and mentor-transfer bypass prevention', () => {
        test('rejects student topic proposal when semester registration is closed', async () => {
            prisma.topicRegistration.findFirst.mockResolvedValueOnce(null);
            prisma.semester.findUnique.mockResolvedValueOnce({
                id: 9,
                registrationOpen: false,
            });
            prisma.projectCatalog.findUnique.mockResolvedValueOnce({ id: 1, isActive: true });

            const req = createMockReq({
                user: { id: 20, role: 'STUDENT' },
                body: { title: 'De xuat moi', semesterId: 9, mentorId: 10, projectCatalogId: 1 },
            });
            const res = createMockRes();
            const next = createNext();

            await topicController.createTopic(req, res, next);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(prisma.topic.create).not.toHaveBeenCalled();
        });

        test('rejects student topic proposal when active StudentProjectEnrollment is missing', async () => {
            prisma.topicRegistration.findFirst.mockResolvedValueOnce(null);
            prisma.semester.findUnique.mockResolvedValueOnce({
                id: 9,
                registrationOpen: true,
            });
            prisma.projectCatalog.findUnique.mockResolvedValueOnce({ id: 1, isActive: true });
            prisma.studentProjectEnrollment.findFirst.mockResolvedValueOnce(null);

            const req = createMockReq({
                user: { id: 20, role: 'STUDENT' },
                body: { title: 'De xuat moi', semesterId: 9, mentorId: 10, projectCatalogId: 1 },
            });
            const res = createMockRes();
            const next = createNext();

            await topicController.createTopic(req, res, next);

            expect(res.status).toHaveBeenCalledWith(403);
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'STUDENT_ENROLLMENT_REQUIRED' })
            );
            expect(prisma.topic.create).not.toHaveBeenCalled();
        });

        test('blocks direct title and mentorId mutation on updateTopic when active registrations exist', async () => {
            prisma.topic.findUnique.mockResolvedValue({
                id: 50,
                title: 'Original Title',
                mentorId: 10,
                proposedById: 10,
                semesterId: 9,
            });
            prisma.topicRegistration.count.mockResolvedValue(1);

            const reqTitle = createMockReq({
                user: { id: 1, role: 'ADMIN', permissions: ['TOPIC_REVIEW'] },
                params: { id: '50' },
                body: { title: 'Bypassed Title' },
            });
            const resTitle = createMockRes();
            await topicController.updateTopic(reqTitle, resTitle, createNext());
            expect(resTitle.status).toHaveBeenCalledWith(409);
            expect(resTitle.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'TOPIC_TITLE_LOCKED_BY_ACTIVE_REGISTRATION' })
            );

            const reqMentor = createMockReq({
                user: { id: 1, role: 'ADMIN', permissions: ['TOPIC_REVIEW'] },
                params: { id: '50' },
                body: { mentorId: 11 },
            });
            const resMentor = createMockRes();
            await topicController.updateTopic(reqMentor, resMentor, createNext());
            expect(resMentor.status).toHaveBeenCalledWith(409);
            expect(resMentor.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'TOPIC_MENTOR_LOCKED_BY_ACTIVE_REGISTRATION' })
            );
            expect(prisma.topic.update).not.toHaveBeenCalled();
        });

        test('fails closed when approving student proposal without an active PeriodWorkflowPolicyVersion', async () => {
            prisma.topic.findUnique.mockResolvedValueOnce({
                id: 88,
                status: 'PENDING',
                mentorId: 15,
                proposedById: 99,
                semesterId: 9,
                projectCatalogId: 1,
                proposedBy: { id: 99, role: 'STUDENT' },
            });
            prisma.user.findUnique
                .mockResolvedValueOnce({ id: 99, role: 'STUDENT' })
                .mockResolvedValueOnce({ id: 15, role: 'LECTURER', isActive: true });
            prisma.topicRegistration.count.mockResolvedValueOnce(0);
            prisma.topic.update.mockResolvedValueOnce({ id: 88, status: 'APPROVED' });
            prisma.semester.findUnique.mockResolvedValueOnce({ id: 9, registrationOpen: true });
            prisma.studentProjectEnrollment.findFirst.mockResolvedValueOnce({ id: 500 });
            prisma.topicRegistration.findUnique.mockResolvedValueOnce(null);
            prisma.periodWorkflowPolicyVersion.findFirst.mockResolvedValueOnce(null);

            const req = createMockReq({
                user: { id: 15, role: 'LECTURER' },
                params: { id: '88' },
                body: { status: 'APPROVED' },
            });
            const res = createMockRes();

            await topicController.changeTopicStatus(req, res, createNext());

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'ACTIVE_WORKFLOW_POLICY_REQUIRED' })
            );
            expect(prisma.topicRegistration.create).not.toHaveBeenCalled();
        });
    });

    describe('registrationController.reviewTitleAdjustment BM02-A guard', () => {
        test('blocks approval with RENAME_TOPIC only and blocks post-decision title mutation', async () => {
            prisma.bm02aChangeRequest.findUnique.mockResolvedValue(null);
            prisma.topicTitleAdjustment.findUnique.mockResolvedValueOnce({
                id: 7,
                status: 'PENDING',
                registrationId: 40,
                newTitle: 'New Title',
                registration: {
                    id: 40,
                    status: 'APPROVED',
                    topicId: 50,
                    topic: { id: 50, mentorId: 10 },
                },
            });

            const reqForbidden = createMockReq({
                user: { id: 99, role: 'ADMIN', permissions: ['RENAME_TOPIC'] },
                params: { id: '7' },
                body: { action: 'APPROVE' },
            });
            const resForbidden = createMockRes();
            await registrationController.reviewTitleAdjustment(reqForbidden, resForbidden, createNext());
            expect(resForbidden.status).toHaveBeenCalledWith(403);

            prisma.topicTitleAdjustment.findUnique.mockResolvedValueOnce({
                id: 7,
                status: 'PENDING',
                registrationId: 40,
                newTitle: 'New Title',
                registration: {
                    id: 40,
                    status: 'DECISION_ISSUED',
                    topicId: 50,
                    topic: { id: 50, mentorId: 10 },
                },
            });

            const reqPostDecision = createMockReq({
                user: { id: 10, role: 'LECTURER', permissions: [] },
                params: { id: '7' },
                body: { action: 'APPROVE' },
            });
            const resPostDecision = createMockRes();
            await registrationController.reviewTitleAdjustment(reqPostDecision, resPostDecision, createNext());
            expect(resPostDecision.status).toHaveBeenCalledWith(409);
            expect(resPostDecision.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'BM02A_REQUIRED_AFTER_DECISION' })
            );
        });
    });

    describe('outlineAutoSetupService & councilRoutes hardening', () => {
        test('rejects proposedCouncils with invalid registrations or mentor COI', async () => {
            prisma.semester.findUnique.mockResolvedValue({ id: 9, defenseDate: null });
            prisma.council.findMany.mockResolvedValue([]);
            prisma.user.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }]);
            prisma.topicRegistration.findMany.mockResolvedValueOnce([
                { id: 100, topic: { mentorId: 2 } },
            ]);

            await expect(
                outlineAutoSetupService.runAutoOutlineCouncilSetupForSemester(9, {
                    proposedCouncils: [
                        {
                            members: [
                                { lecturerId: 1, roleInCouncil: 'CHAIRMAN' },
                                { lecturerId: 2, roleInCouncil: 'SECRETARY' },
                                { lecturerId: 3, roleInCouncil: 'REVIEWER' },
                            ],
                            registrationIds: [100],
                        },
                    ],
                })
            ).rejects.toThrow(/Giảng viên hướng dẫn/);

            expect(prisma.council.create).not.toHaveBeenCalled();
        });

        test('councilRoutes blocks DEFENSE_COUNCIL_MANAGE-only user from outline auto-assign and reopen', async () => {
            jest.resetModules();
            jest.doMock('../../src/middlewares/auth', () => ({
                ...jest.requireActual('../../src/middlewares/auth'),
                authenticate: (req, _res, next) => {
                    req.user = {
                        id: 50,
                        role: 'LECTURER',
                        permissions: ['DEFENSE_COUNCIL_MANAGE'],
                    };
                    next();
                },
            }));

            const councilRoutes = require('../../src/routes/councilRoutes');
            const app = express();
            app.use(express.json());
            app.use('/api/councils', councilRoutes);

            const res1 = await request(app)
                .post('/api/councils/auto-assign-outline/preview')
                .send({ semesterId: 9 });
            const res2 = await request(app)
                .post('/api/councils/auto-assign-outline')
                .send({ semesterId: 9 });
            const res3 = await request(app)
                .post('/api/councils/12/results/reopen')
                .send({ reason: 'test reopen' });

            expect(res1.status).toBe(403);
            expect(res2.status).toBe(403);
            expect(res3.status).toBe(403);
        });
    });

    describe('semesterController & academicDocumentService asset and URL validation', () => {
        test('createSemester rejects unsafe outlineTemplateFileUrl and unauthorized assetId', async () => {
            const reqUnsafe = createMockReq({
                user: { id: 1, role: 'ADMIN' },
                body: {
                    name: 'HK1 2026-2027',
                    startDate: '2026-09-01',
                    endDate: '2026-12-31',
                    registrationDeadline: '2026-09-15',
                    outlineTemplateFileUrl: 'javascript:alert(1)',
                },
            });
            const resUnsafe = createMockRes();
            await semesterController.createSemester(reqUnsafe, resUnsafe, createNext());
            expect(resUnsafe.status).toHaveBeenCalledWith(400);
            expect(resUnsafe.json).toHaveBeenCalledWith(
                expect.objectContaining({ code: 'INVALID_ATTACHMENT_URL' })
            );
            expect(prisma.semester.create).not.toHaveBeenCalled();

            prisma.storedAsset.findUnique.mockResolvedValueOnce({
                id: 'asset-other',
                status: 'ACTIVE',
                ownerUserId: 999,
                uploadedById: 999,
            });
            const reqForeignAsset = createMockReq({
                user: { id: 1, role: 'ADMIN' },
                body: {
                    name: 'HK1 2026-2027',
                    startDate: '2026-09-01',
                    endDate: '2026-12-31',
                    registrationDeadline: '2026-09-15',
                    outlineTemplateAssetId: 'asset-other',
                },
            });
            const resForeignAsset = createMockRes();
            await semesterController.createSemester(reqForeignAsset, resForeignAsset, createNext());
            expect(resForeignAsset.status).toHaveBeenCalledWith(403);
            expect(prisma.semester.create).not.toHaveBeenCalled();
        });

        test('academicDocumentService.createTopicDecision rejects unsafe fileUrl and enforces owned asset download path', async () => {
            prisma.topicAssignmentDecision.findUnique.mockResolvedValue(null);
            prisma.periodWorkflowPolicyVersion.findFirst.mockResolvedValue({ id: 1 });
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 10,
                semesterId: 9,
                status: 'BM02_APPROVED',
                periodPolicyVersionId: 1,
                currentBM02Submission: { id: 5, bm02ProposedTitle: 'Topic A', outcome: 'APPROVED' },
                student: { studentCode: 'SV001', fullName: 'Student A' },
                topic: { title: 'Topic A', mentor: { fullName: 'Mentor A' } },
            });
            prisma.topicAssignmentDecisionItem.findFirst.mockResolvedValue(null);
            prisma.topicAssignmentDecisionItem.findUnique.mockResolvedValue(null);

            await expect(
                academicDocumentService.createTopicDecision({
                    semesterId: 9,
                    decisionNumber: 'QD-01',
                    decisionDate: '2026-10-01',
                    fileUrl: 'data:text/html,<script>alert(1)</script>',
                    registrationIds: [10],
                    issuedById: 1,
                    idempotencyKey: 'idem-key-1',
                })
            ).rejects.toThrow(/Đường dẫn tệp đính kèm không hợp lệ/);

            prisma.storedAsset.findUnique.mockResolvedValueOnce({
                id: 'asset-dec-1',
                status: 'ACTIVE',
                documentType: 'ASSIGNMENT_DECISION',
                ownerUserId: 1,
                uploadedById: 1,
            });
            prisma.topicAssignmentDecision.create.mockResolvedValueOnce({
                id: 77,
                semesterId: 9,
                decisionNumber: 'QD-02',
                fileUrl: '/api/assets/asset-dec-1/download',
                assetId: 'asset-dec-1',
            });
            prisma.topicAssignmentDecisionItem.create.mockResolvedValueOnce({ id: 1 });

            await academicDocumentService.createTopicDecision({
                semesterId: 9,
                decisionNumber: 'QD-02',
                decisionDate: '2026-10-01',
                assetId: 'asset-dec-1',
                fileUrl: 'https://evil.example/phish.pdf',
                registrationIds: [10],
                issuedById: 1,
                idempotencyKey: 'idem-key-2',
            });

            expect(prisma.topicAssignmentDecision.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        assetId: 'asset-dec-1',
                        fileUrl: '/api/assets/asset-dec-1/download',
                    }),
                })
            );
        });
    });
});

const request = require('supertest');
const express = require('express');

const mockTopicAssignmentDecision = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
};
const mockTopicAssignmentDecisionItem = {
    findUnique: jest.fn(),
    create: jest.fn(),
    deleteMany: jest.fn(),
};
const mockTopicRegistration = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};
const mockAssignmentDecision = {
    findUnique: jest.fn(),
    create: jest.fn(),
};
const mockSemester = {
    findUnique: jest.fn(),
};
const mockIdempotencyRecord = {
    findUnique: jest.fn(),
    create: jest.fn(),
};
const mockTask = {
    findFirst: jest.fn(),
    create: jest.fn(),
};
const mockAuditLog = {
    create: jest.fn(),
};
const mockNotification = {
    create: jest.fn(),
};
const mockRegistrationStateHistory = {
    create: jest.fn(),
};
const mockPeriodWorkflowPolicyVersion = {
    findFirst: jest.fn(),
};
const mockUser = {
    findUnique: jest.fn(),
};
const mockStoredAsset = {
    findUnique: jest.fn().mockResolvedValue({
        id: 'asset-99',
        status: 'ACTIVE',
        documentType: 'ASSIGNMENT_DECISION',
        ownerUserId: 1,
        uploadedById: 1,
    }),
};

const mockTx = {
    topicAssignmentDecision: mockTopicAssignmentDecision,
    topicAssignmentDecisionItem: mockTopicAssignmentDecisionItem,
    topicRegistration: mockTopicRegistration,
    assignmentDecision: mockAssignmentDecision,
    semester: mockSemester,
    idempotencyRecord: mockIdempotencyRecord,
    task: mockTask,
    auditLog: mockAuditLog,
    notification: mockNotification,
    registrationStateHistory: mockRegistrationStateHistory,
    periodWorkflowPolicyVersion: mockPeriodWorkflowPolicyVersion,
    user: mockUser,
    storedAsset: mockStoredAsset,
};

jest.mock('../../src/config/database', () => ({
    ...mockTx,
    $transaction: jest.fn(async (cb) => cb(mockTx)),
}));

const mockSafeNotify = jest.fn().mockResolvedValue({ ok: true });
jest.mock('../../src/services/notificationService', () => ({
    safeNotify: (...args) => mockSafeNotify(...args),
    safeNotifyMany: jest.fn().mockResolvedValue({ ok: true, count: 0 }),
}));

const mockAuditLogFn = jest.fn().mockResolvedValue(undefined);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: (...args) => mockAuditLogFn(...args),
}));

jest.mock('../../src/services/bm02SignatureService', () => ({
    computeBM02PayloadHash: jest.fn(() => 'hash-bm02'),
    recordStudentBM02Signature: jest.fn(),
    verifyBM02SignatureChain: jest.fn().mockResolvedValue({ allValid: true }),
    signBM02Advisor: jest.fn(),
    signBM02Department: jest.fn(),
    getBM02Verification: jest.fn(),
}));

jest.mock('../../src/middlewares/auth', () => ({
    authenticate: (req, res, next) => {
        const token = req.headers.authorization || '';
        if (token.includes('admin')) {
            req.user = {
                id: 1,
                role: 'ADMIN',
                permissions: ['TOPIC_ASSIGNMENT_DECISION_ISSUE', 'PROJECT_ASSIGNMENT_PUBLISH', 'VIEW_TOPIC_ASSIGNMENT_DECISIONS'],
                permissionGroups: ['ADMIN'],
            };
        } else if (token.includes('mentor')) {
            req.user = {
                id: 20,
                role: 'LECTURER',
                permissions: ['BM02_ADVISOR_SIGN'],
                permissionGroups: ['GVHD'],
            };
        } else if (token.includes('student-10')) {
            req.user = {
                id: 10,
                role: 'STUDENT',
                permissions: ['SUBMIT_BM02'],
                permissionGroups: ['SINH_VIEN'],
            };
        } else {
            req.user = {
                id: 99,
                role: 'STUDENT',
                permissions: ['SUBMIT_BM02'],
                permissionGroups: ['SINH_VIEN'],
            };
        }
        next();
    },
    authorizePermission: (...required) => (req, res, next) => {
        if (req.user?.role === 'ADMIN') return next();
        const perms = req.user?.permissions || [];
        if (required.some((code) => perms.includes(code))) return next();
        return res.status(403).json({ success: false, message: 'Forbidden' });
    },
    authorize: () => (req, res, next) => next(),
    authorizeRoles: () => (req, res, next) => next(),
}));

const {
    listTopicDecisions,
    getTopicDecisionById,
    updateDraftTopicDecision,
    deleteDraftTopicDecision,
    publishTopicDecision,
    notifyTopicDecisionPublished,
} = require('../../src/services/academicDocumentService');
const { buildGuidanceWorkspace, buildTopicDecisionInfo } = require('../../src/services/guidanceWorkspaceService');
const bm02WorkflowRoutes = require('../../src/routes/bm02WorkflowRoutes');
const semesterController = require('../../src/controllers/semesterController');

const app = express();
app.use(express.json());
app.use('/api', bm02WorkflowRoutes);
const { authenticate } = require('../../src/middlewares/auth');
app.get('/api/semesters/:id', authenticate, semesterController.getSemesterById);
app.post('/api/semesters/:id/issue-decision', authenticate, semesterController.issuePeriodDecision);
app.use((err, req, res, _next) => {
    res.status(err.status || 500).json({ success: false, message: err.message });
});

describe('Topic Assignment Decision Lifecycle & Guidance Workspace Info', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockIdempotencyRecord.findUnique.mockResolvedValue(null);
        mockIdempotencyRecord.create.mockResolvedValue({});
        mockRegistrationStateHistory.create.mockResolvedValue({});
    });

    describe('1. listTopicDecisions & getTopicDecisionById', () => {
        test('listTopicDecisions returns all filtered decisions for superScope with normalized counts', async () => {
            const pubAt = new Date('2026-11-10T08:00:00.000Z');
            mockTopicAssignmentDecision.findMany.mockResolvedValue([
                {
                    id: 101,
                    semesterId: 3,
                    decisionNumber: 'QD-01',
                    status: 'PUBLISHED',
                    decisionPublishedAt: pubAt,
                    _count: { items: 5, appendices: 2 },
                },
            ]);

            const result = await listTopicDecisions({
                semesterId: 3,
                status: 'published',
                actorUserId: 1,
                isSuperScope: true,
            });

            expect(mockTopicAssignmentDecision.findMany).toHaveBeenCalledWith(expect.objectContaining({
                where: { semesterId: 3, status: 'PUBLISHED' },
                orderBy: { createdAt: 'desc' },
            }));
            expect(result).toHaveLength(1);
            expect(result[0].itemCount).toBe(5);
            expect(result[0].appendixCount).toBe(2);
            expect(result[0].titleAdjustmentDeadline.getTime()).toBe(pubAt.getTime() + 168 * 3600 * 1000);
        });

        test('listTopicDecisions restricts non-superScope to PUBLISHED decisions containing actor as student or mentor', async () => {
            mockTopicAssignmentDecision.findMany.mockResolvedValue([]);

            await listTopicDecisions({
                semesterId: 3,
                status: 'DRAFT',
                actorUserId: 20,
                isSuperScope: false,
            });

            expect(mockTopicAssignmentDecision.findMany).toHaveBeenCalledWith(expect.objectContaining({
                where: {
                    semesterId: 3,
                    status: 'PUBLISHED',
                    items: {
                        some: {
                            registration: {
                                OR: [
                                    { studentId: 20 },
                                    { topic: { mentorId: 20 } },
                                ],
                            },
                        },
                    },
                },
            }));
        });

        test('getTopicDecisionById throws 403 for non-superScope on DRAFT or unrelated PUBLISHED decision', async () => {
            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 101,
                status: 'DRAFT',
                items: [{ registration: { studentId: 10, topic: { mentorId: 20 } } }],
                appendices: [],
            });

            await expect(getTopicDecisionById({
                decisionId: 101,
                actorUserId: 10,
                isSuperScope: false,
            })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 102,
                status: 'PUBLISHED',
                items: [{ registration: { studentId: 10, topic: { mentorId: 20 } } }],
                appendices: [],
            });

            await expect(getTopicDecisionById({
                decisionId: 102,
                actorUserId: 99,
                isSuperScope: false,
            })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
        });

        test('getTopicDecisionById allows mentor and student on PUBLISHED decision containing them', async () => {
            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 102,
                status: 'PUBLISHED',
                decisionPublishedAt: new Date('2026-11-10T08:00:00.000Z'),
                items: [{ registration: { studentId: 10, topic: { mentorId: 20 } } }],
                appendices: [{ id: 1 }],
            });

            const res = await getTopicDecisionById({
                decisionId: 102,
                actorUserId: 20,
                isSuperScope: false,
            });
            expect(res.id).toBe(102);
            expect(res.itemCount).toBe(1);
            expect(res.appendixCount).toBe(1);
        });
    });

    describe('2. updateDraftTopicDecision & deleteDraftTopicDecision', () => {
        test('updateDraftTopicDecision updates metadata and items for DRAFT decision', async () => {
            mockTopicAssignmentDecision.findUnique
                .mockResolvedValueOnce({
                    id: 201,
                    semesterId: 3,
                    decisionNumber: 'QD-OLD',
                    status: 'DRAFT',
                    items: [{ id: 1, registrationId: 50 }],
                })
                .mockResolvedValueOnce(null); // duplicate decisionNumber check

            mockTopicRegistration.findUnique.mockResolvedValue({
                id: 50,
                semesterId: 3,
                currentBM02Submission: { id: 301, outcome: 'APPROVED', bm02ProposedTitle: 'Đề tài A' },
                topic: { title: 'Đề tài A', mentor: { fullName: 'TS. GVHD' } },
                student: { code: 'SV01', fullName: 'Nguyễn Văn A' },
            });
            mockTopicAssignmentDecisionItem.findUnique.mockResolvedValue({
                id: 1,
                decisionId: 201, // belongs to same decision -> allowed!
                registrationId: 50,
            });
            mockTopicAssignmentDecisionItem.deleteMany.mockResolvedValue({ count: 1 });
            mockTopicAssignmentDecisionItem.create.mockResolvedValue({ id: 2, decisionId: 201, registrationId: 50 });
            mockTopicAssignmentDecision.update.mockResolvedValue({
                id: 201,
                decisionNumber: 'QD-NEW',
                fileUrl: '/api/assets/asset-99/download',
                assetId: 'asset-99',
                status: 'DRAFT',
            });

            const updated = await updateDraftTopicDecision({
                decisionId: 201,
                decisionNumber: 'QD-NEW',
                assetId: 'asset-99',
                registrationIds: [50],
                actorUserId: 1,
            });

            expect(updated.decisionNumber).toBe('QD-NEW');
            expect(mockTopicAssignmentDecisionItem.deleteMany).toHaveBeenCalledWith({ where: { decisionId: 201 } });
            expect(mockTopicAssignmentDecisionItem.create).toHaveBeenCalledTimes(1);
        });

        test('updateDraftTopicDecision rejects PUBLISHED decision with 409', async () => {
            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 202,
                status: 'PUBLISHED',
                items: [],
            });

            await expect(updateDraftTopicDecision({
                decisionId: 202,
                decisionNumber: 'QD-EDIT',
                actorUserId: 1,
            })).rejects.toMatchObject({ status: 409, code: 'DECISION_ALREADY_PUBLISHED' });
        });

        test('deleteDraftTopicDecision deletes DRAFT decision, items, and writes auditLog', async () => {
            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 203,
                semesterId: 3,
                decisionNumber: 'QD-DEL',
                status: 'DRAFT',
                _count: { items: 2 },
            });
            mockTopicAssignmentDecisionItem.deleteMany.mockResolvedValue({ count: 2 });
            mockTopicAssignmentDecision.delete.mockResolvedValue({ id: 203 });

            const result = await deleteDraftTopicDecision({ decisionId: 203, actorUserId: 1 });

            expect(result.deleted).toBe(true);
            expect(mockTopicAssignmentDecisionItem.deleteMany).toHaveBeenCalledWith({ where: { decisionId: 203 } });
            expect(mockTopicAssignmentDecision.delete).toHaveBeenCalledWith({ where: { id: 203 } });
            expect(mockAuditLogFn).toHaveBeenCalledWith(
                1,
                'DELETE_DRAFT_TOPIC_DECISION',
                'TopicAssignmentDecision',
                203,
                expect.objectContaining({ decisionNumber: 'QD-DEL', itemCount: 2 }),
                null,
            );
        });

        test('deleteDraftTopicDecision rejects PUBLISHED decision with 409', async () => {
            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 204,
                status: 'PUBLISHED',
                _count: { items: 1 },
            });

            await expect(deleteDraftTopicDecision({
                decisionId: 204,
                actorUserId: 1,
            })).rejects.toMatchObject({ status: 409, code: 'DECISION_ALREADY_PUBLISHED' });
        });
    });

    describe('3. publishTopicDecision & notifyTopicDecisionPublished', () => {
        test('publishTopicDecision creates BM03_CHECKPOINT_1 & BM03_CHECKPOINT_2 and notifies students + grouped mentors', async () => {
            const pubAt = new Date('2026-11-20T09:00:00.000Z');
            mockTopicAssignmentDecision.findUnique
                .mockResolvedValueOnce({
                    id: 301,
                    status: 'DRAFT',
                    decisionNumber: 'QD-2026-301',
                    decisionDate: new Date('2026-11-18T00:00:00.000Z'),
                    policyVersionId: 12,
                    items: [
                        { id: 1, registrationId: 50, bm02SubmissionId: 501, approvedTitleSnapshot: 'Đề tài 1' },
                        { id: 2, registrationId: 51, bm02SubmissionId: 502, approvedTitleSnapshot: 'Đề tài 2' },
                    ],
                })
                // Second call inside notifyTopicDecisionPublished
                .mockResolvedValueOnce({
                    id: 301,
                    decisionNumber: 'QD-2026-301',
                    items: [
                        {
                            approvedTitleSnapshot: 'Đề tài 1',
                            registration: { id: 50, studentId: 10, topic: { id: 1, title: 'Đề tài 1', mentorId: 20 } },
                        },
                        {
                            approvedTitleSnapshot: 'Đề tài 2',
                            registration: { id: 51, studentId: 11, topic: { id: 2, title: 'Đề tài 2', mentorId: 20 } },
                        },
                    ],
                });

            mockTopicAssignmentDecision.update.mockResolvedValue({
                id: 301,
                status: 'PUBLISHED',
                decisionPublishedAt: pubAt,
                fileUrl: '/uploads/qd301.pdf',
                fileName: 'qd301.pdf',
            });
            mockTopicRegistration.findUnique
                .mockResolvedValueOnce({ id: 50, status: 'BM02_APPROVED', stateVersion: 1 })
                .mockResolvedValueOnce({ id: 51, status: 'BM02_APPROVED', stateVersion: 1 });
            mockTopicRegistration.updateMany.mockResolvedValue({ count: 1 });
            mockAssignmentDecision.findUnique.mockResolvedValue(null);
            mockAssignmentDecision.create.mockResolvedValue({ id: 901 });
            mockTask.findFirst.mockResolvedValue(null);
            mockTask.create.mockResolvedValue({ id: 1 });

            const result = await publishTopicDecision({
                decisionId: 301,
                publishedById: 1,
                decisionPublishedAt: pubAt,
                fileUrl: '/uploads/qd301.pdf',
                fileName: 'qd301.pdf',
                idempotencyKey: 'pub-301-key-001',
            });

            expect(result.status).toBe('PUBLISHED');
            // 2 students x 2 checkpoints (BM03_CHECKPOINT_1 & BM03_CHECKPOINT_2) = 4 tasks
            expect(mockTask.create).toHaveBeenCalledTimes(4);
            expect(mockTask.create).toHaveBeenCalledWith(expect.objectContaining({
                data: expect.objectContaining({ taskType: 'BM03_CHECKPOINT_1' }),
            }));
            expect(mockTask.create).toHaveBeenCalledWith(expect.objectContaining({
                data: expect.objectContaining({ taskType: 'BM03_CHECKPOINT_2' }),
            }));

            // 2 student notifications + 1 grouped mentor notification = 3 total
            expect(mockSafeNotify).toHaveBeenCalledTimes(3);
            expect(mockSafeNotify).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 10,
                    referenceUrl: '/student/dashboard',
                }),
                'notifyTopicDecisionPublished',
            );
            expect(mockSafeNotify).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 20,
                    referenceUrl: '/lecturer/students',
                    content: expect.stringContaining('2 sinh viên'),
                }),
                'notifyTopicDecisionPublished',
            );
        });
    });

    describe('4. HTTP Routes & issuePeriodDecision', () => {
        test('GET /api/topic-decisions and GET /api/topic-decisions/:id enforce scope', async () => {
            mockTopicAssignmentDecision.findMany.mockResolvedValue([]);
            const listRes = await request(app)
                .get('/api/topic-decisions?semesterId=3')
                .set('Authorization', 'Bearer student-10');
            expect(listRes.status).toBe(200);
            expect(mockTopicAssignmentDecision.findMany).toHaveBeenCalledWith(expect.objectContaining({
                where: expect.objectContaining({ status: 'PUBLISHED' }),
            }));

            mockTopicAssignmentDecision.findUnique.mockResolvedValue({
                id: 500,
                status: 'PUBLISHED',
                items: [{ registration: { studentId: 10, topic: { mentorId: 20 } } }],
                appendices: [],
            });
            const forbiddenRes = await request(app)
                .get('/api/topic-decisions/500')
                .set('Authorization', 'Bearer student-other');
            expect(forbiddenRes.status).toBe(403);

            const okRes = await request(app)
                .get('/api/topic-decisions/500')
                .set('Authorization', 'Bearer student-10');
            expect(okRes.status).toBe(200);
            expect(okRes.body.data.id).toBe(500);
        });

        test('PATCH & DELETE /api/topic-decisions/:id require decision permission', async () => {
            const patchForbidden = await request(app)
                .patch('/api/topic-decisions/500')
                .set('Authorization', 'Bearer student-10')
                .send({ decisionNumber: 'QD-X' });
            expect(patchForbidden.status).toBe(403);

            const deleteForbidden = await request(app)
                .delete('/api/topic-decisions/500')
                .set('Authorization', 'Bearer mentor');
            expect(deleteForbidden.status).toBe(403);
        });

        test('POST /api/semesters/:id/issue-decision filters registrationIds & topicAssignmentDecisionItem: null and sends notifications once', async () => {
            mockSemester.findUnique.mockResolvedValue({
                id: 3,
                code: 'DATN-HK1',
                name: 'HK1',
                lockedPolicyVersionId: 12,
            });
            mockTopicRegistration.findMany.mockResolvedValue([
                {
                    id: 50,
                    semesterId: 3,
                    studentId: 10,
                    status: 'BM02_APPROVED',
                    currentBM02Submission: { id: 301, outcome: 'APPROVED', bm02ProposedTitle: 'Đề tài X' },
                    topic: { id: 1, title: 'Đề tài X', mentorId: 20 },
                    student: { id: 10, fullName: 'SV A', code: 'SV01' },
                },
            ]);
            mockTopicRegistration.findUnique.mockResolvedValue({
                id: 50,
                semesterId: 3,
                studentId: 10,
                status: 'BM02_APPROVED',
                stateVersion: 1,
                currentBM02Submission: { id: 301, outcome: 'APPROVED', bm02ProposedTitle: 'Đề tài X' },
                topic: { id: 1, title: 'Đề tài X', mentorId: 20, mentor: { fullName: 'GVHD' } },
                student: { id: 10, fullName: 'SV A', code: 'SV01' },
            });
            mockTopicAssignmentDecisionItem.findUnique.mockResolvedValue(null);
            mockTopicAssignmentDecision.findUnique
                .mockResolvedValueOnce(null) // createTopicDecision duplicate check
                .mockResolvedValueOnce({
                    id: 777,
                    status: 'DRAFT',
                    decisionNumber: 'QD-SUBSET-01',
                    decisionDate: new Date('2026-11-20'),
                    policyVersionId: 12,
                    items: [{ id: 1, registrationId: 50, bm02SubmissionId: 301, approvedTitleSnapshot: 'Đề tài X' }],
                })
                .mockResolvedValueOnce({
                    id: 777,
                    decisionNumber: 'QD-SUBSET-01',
                    items: [
                        {
                            approvedTitleSnapshot: 'Đề tài X',
                            registration: { id: 50, studentId: 10, topic: { id: 1, title: 'Đề tài X', mentorId: 20 } },
                        },
                    ],
                });
            mockTopicAssignmentDecision.create.mockResolvedValue({
                id: 777,
                semesterId: 3,
                decisionNumber: 'QD-SUBSET-01',
                status: 'DRAFT',
            });
            mockTopicAssignmentDecisionItem.create.mockResolvedValue({ id: 1 });
            mockTopicAssignmentDecision.update.mockResolvedValue({
                id: 777,
                status: 'PUBLISHED',
                decisionPublishedAt: new Date('2026-11-21T08:00:00.000Z'),
                fileUrl: '/uploads/qd.pdf',
            });
            mockTopicRegistration.updateMany.mockResolvedValue({ count: 1 });
            mockAssignmentDecision.findUnique.mockResolvedValue(null);
            mockAssignmentDecision.create.mockResolvedValue({ id: 1 });
            mockTask.findFirst.mockResolvedValue(null);
            mockTask.create.mockResolvedValue({ id: 1 });

            const res = await request(app)
                .post('/api/semesters/3/issue-decision')
                .set('Authorization', 'Bearer admin')
                .set('Idempotency-Key', 'issue-subset-key-001')
                .send({
                    decisionNumber: 'QD-SUBSET-01',
                    decisionDate: '2026-11-20',
                    decisionPublishedAt: '2026-11-21T08:00:00.000Z',
                    decisionFileUrl: '/uploads/qd.pdf',
                    fileName: 'qd.pdf',
                    registrationIds: [50, 51],
                });

            expect(res.status).toBe(200);
            expect(res.body.data.decision.id).toBe(777);
            expect(res.body.data.decisionNumber).toBe('QD-SUBSET-01');
            expect(mockTopicRegistration.findMany).toHaveBeenCalledWith(expect.objectContaining({
                where: expect.objectContaining({
                    semesterId: 3,
                    topicAssignmentDecisionItem: null,
                    id: { in: [50, 51] },
                }),
            }));
            // 1 student + 1 mentor = 2 notifications (no duplicates!)
            expect(mockSafeNotify).toHaveBeenCalledTimes(2);
        });

        test('GET /api/semesters/:id includes topicAssignmentDecisions', async () => {
            mockSemester.findUnique.mockResolvedValue({
                id: 3,
                name: 'HK1',
                startDate: new Date('2026-09-01'),
                endDate: new Date('2027-01-31'),
                registrationOpen: true,
                topicAssignmentDecisions: [
                    { id: 777, decisionNumber: 'QD-01', status: 'PUBLISHED', _count: { items: 5 } },
                ],
            });

            const res = await request(app)
                .get('/api/semesters/3')
                .set('Authorization', 'Bearer admin');

            expect(res.status).toBe(200);
            expect(res.body.data.topicAssignmentDecisions).toHaveLength(1);
            expect(mockSemester.findUnique).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 3 },
                include: expect.objectContaining({
                    topicAssignmentDecisions: expect.any(Object),
                }),
            }));
        });
    });

    describe('5. guidanceWorkspaceService decision info', () => {
        test('buildGuidanceWorkspace and buildTopicDecisionInfo extract decision details and 168h deadline', () => {
            const pubAt = new Date('2026-11-15T10:00:00.000Z');
            const reg = {
                id: 50,
                status: 'DECISION_ISSUED',
                topic: { id: 1, title: 'Đề tài AI', mentorId: 20 },
                topicAssignmentDecisionItem: {
                    decisionId: 701,
                    decision: {
                        id: 701,
                        decisionNumber: 'QD-701',
                        decisionDate: new Date('2026-11-14T00:00:00.000Z'),
                        decisionPublishedAt: pubAt,
                        fileUrl: '/uploads/qd701.pdf',
                    },
                },
            };

            const info = buildTopicDecisionInfo(reg);
            expect(info).toEqual({
                decisionId: 701,
                decisionNumber: 'QD-701',
                decisionDate: new Date('2026-11-14T00:00:00.000Z'),
                decisionPublishedAt: pubAt,
                titleAdjustmentDeadline: new Date(pubAt.getTime() + 168 * 3600 * 1000),
                decisionFileUrl: '/uploads/qd701.pdf',
            });

            const ws = buildGuidanceWorkspace(reg, { id: 20, role: 'LECTURER', permissions: [] });
            expect(ws.topicDecision).toEqual(info);
            expect(ws.decisionId).toBe(701);
            expect(ws.decisionNumber).toBe('QD-701');
            expect(ws.decisionFileUrl).toBe('/uploads/qd701.pdf');
        });
    });
});

const request = require('supertest');
const jwt = require('jsonwebtoken');

const mockTopicRegistration = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};

const mockInstituteStopReview = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};

const mockInstituteDefenseReview = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};

const mockUser = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
};

const mockAcademicDelegation = {
    findFirst: jest.fn(),
    findMany: jest.fn(),
};

const mockAuditLog = {
    create: jest.fn(),
};

const mockNotification = {
    create: jest.fn(),
    createMany: jest.fn(),
};

const mockPrisma = {
    topicRegistration: mockTopicRegistration,
    instituteStopReview: mockInstituteStopReview,
    instituteDefenseReview: mockInstituteDefenseReview,
    user: mockUser,
    academicDelegation: mockAcademicDelegation,
    auditLog: mockAuditLog,
    notification: mockNotification,
    $transaction: jest.fn((callback) => callback(mockPrisma)),
};

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/realtimeNotificationHub', () => ({
    emitNotificationToUser: jest.fn(),
    emitNotificationToUsers: jest.fn(),
}));
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
    sign: jest.fn().mockReturnValue('mock-token'),
}));

const app = require('../../src/app');

function makeUser({ id, role = 'LECTURER', permissions = [], department = 'CNTT' }) {
    return {
        id,
        role,
        department,
        permissionVersion: 1,
        fullName: `User ${id}`,
        email: `user${id}@university.edu.vn`,
        code: `U${id}`,
        isActive: true,
        permissionGroups: permissions.length === 0 ? [] : [{
            permissionGroup: {
                code: `GROUP_${role}_${id}`,
                permissions: permissions.map((code) => ({ permission: { code } })),
            },
        }],
    };
}

function authAs(user) {
    process.env.JWT_SECRET = 'test-jwt-secret';
    jwt.verify.mockReturnValue({ userId: user.id, role: user.role, permissionVersion: 1 });
    mockUser.findUnique.mockResolvedValue(user);
    return 'Bearer mock-jwt-token';
}

describe('BM03 & BM04 GVHD respond-more-info workflow', () => {
    const advisorUser = makeUser({
        id: 101,
        role: 'LECTURER',
        permissions: ['BM03_STAGE_EVALUATE', 'BM03_MEETING_RECORD', 'BM04_CREATE_AND_SIGN', 'BM04_SUBMIT'],
    });
    const otherLecturer = makeUser({
        id: 202,
        role: 'LECTURER',
        permissions: ['BM03_STAGE_EVALUATE', 'BM03_MEETING_RECORD', 'BM04_CREATE_AND_SIGN', 'BM04_SUBMIT'],
    });

    const baseRegistration = {
        id: 500,
        semesterId: 1,
        status: 'STOP_REVIEW_PENDING',
        student: { id: 300, fullName: 'Nguyễn Văn Sinh', code: '2224802010001' },
        topic: {
            id: 400,
            title: 'Hệ thống hỗ trợ quản lý đồ án tốt nghiệp',
            mentorId: 101,
            mentor: { id: 101, fullName: 'TS. Giảng Viên A', department: 'CNTT' },
        },
    };

    beforeEach(() => {
        jest.clearAllMocks();
        mockAcademicDelegation.findFirst.mockResolvedValue(null);
        mockAcademicDelegation.findMany.mockResolvedValue([]);
        mockAuditLog.create.mockResolvedValue({ id: 9001 });
        mockNotification.createMany.mockResolvedValue({ count: 1 });
        mockUser.findMany.mockResolvedValue([
            { id: 901, department: 'CNTT', permissionGroups: [{ permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } }] },
        ]);
    });

    describe('POST /api/bm03/stop-reviews/:id/respond-more-info', () => {
        const stopReviewId = 71;

        it('200: assigned GVHD responds on MORE_INFO_REQUIRED -> resets status to STOP_REVIEW_PENDING, saves note/timestamp, writes AuditLog and Notification', async () => {
            const token = authAs(advisorUser);
            const pendingMoreInfo = {
                id: stopReviewId,
                bm03RecordId: 801,
                registrationId: baseRegistration.id,
                stage: 'MIDTERM',
                status: 'MORE_INFO_REQUIRED',
                moreInfoRequestedById: 901,
                moreInfoRequestNote: 'Cần bổ sung thêm minh chứng email nhắc nhở sinh viên.',
                registration: baseRegistration,
            };
            const updatedRecord = {
                ...pendingMoreInfo,
                status: 'STOP_REVIEW_PENDING',
                moreInfoResponseNote: 'Đã đính kèm 3 biên bản họp và log nhắc nhở sinh viên.',
                moreInfoRespondedAt: new Date('2026-12-18T10:00:00.000Z'),
            };

            mockInstituteStopReview.findUnique
                .mockResolvedValueOnce(pendingMoreInfo)
                .mockResolvedValueOnce(updatedRecord);
            mockInstituteStopReview.updateMany.mockResolvedValueOnce({ count: 1 });

            const res = await request(app)
                .post(`/api/bm03/stop-reviews/${stopReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: '  Đã đính kèm 3 biên bản họp và log nhắc nhở sinh viên.  ' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.status).toBe('STOP_REVIEW_PENDING');
            expect(res.body.data.moreInfoResponseNote).toBe('Đã đính kèm 3 biên bản họp và log nhắc nhở sinh viên.');

            expect(mockInstituteStopReview.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { id: stopReviewId, status: 'MORE_INFO_REQUIRED' },
                    data: expect.objectContaining({
                        status: 'STOP_REVIEW_PENDING',
                        moreInfoResponseNote: 'Đã đính kèm 3 biên bản họp và log nhắc nhở sinh viên.',
                        moreInfoRespondedAt: expect.any(Date),
                    }),
                }),
            );

            expect(mockAuditLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        userId: advisorUser.id,
                        action: 'BM03_STOP_REVIEW_MORE_INFO_RESPONDED',
                        entityType: 'InstituteStopReview',
                        entityId: String(stopReviewId),
                    }),
                }),
            );

            expect(mockNotification.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.arrayContaining([
                        expect.objectContaining({
                            userId: 901,
                            type: 'APPROVAL',
                        }),
                    ]),
                }),
            );
        });

        it('403: rejects wrong GVHD who is not registration.topic.mentorId', async () => {
            const token = authAs(otherLecturer);
            mockInstituteStopReview.findUnique.mockResolvedValueOnce({
                id: stopReviewId,
                bm03RecordId: 801,
                registrationId: baseRegistration.id,
                stage: 'MIDTERM',
                status: 'MORE_INFO_REQUIRED',
                registration: baseRegistration,
            });

            const res = await request(app)
                .post(`/api/bm03/stop-reviews/${stopReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Phản hồi bổ sung từ giảng viên khác không được phép.' });

            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
            expect(mockInstituteStopReview.updateMany).not.toHaveBeenCalled();
        });

        it('409: rejects when stop review status is not MORE_INFO_REQUIRED (e.g. STOP_REVIEW_PENDING or STOP_APPROVED)', async () => {
            const token = authAs(advisorUser);
            mockInstituteStopReview.findUnique.mockResolvedValueOnce({
                id: stopReviewId,
                bm03RecordId: 801,
                registrationId: baseRegistration.id,
                stage: 'MIDTERM',
                status: 'STOP_REVIEW_PENDING',
                registration: baseRegistration,
            });

            const resPending = await request(app)
                .post(`/api/bm03/stop-reviews/${stopReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Nội dung phản hồi hợp lệ dài trên 10 ký tự.' });

            expect(resPending.status).toBe(409);

            mockInstituteStopReview.findUnique.mockResolvedValueOnce({
                id: stopReviewId,
                bm03RecordId: 801,
                registrationId: baseRegistration.id,
                stage: 'MIDTERM',
                status: 'STOP_APPROVED',
                registration: baseRegistration,
            });

            const resApproved = await request(app)
                .post(`/api/bm03/stop-reviews/${stopReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Nội dung phản hồi hợp lệ dài trên 10 ký tự.' });

            expect(resApproved.status).toBe(409);
            expect(mockInstituteStopReview.updateMany).not.toHaveBeenCalled();
        });

        it('400: rejects empty or too short (<10 chars) responseNote', async () => {
            const token = authAs(advisorUser);
            mockInstituteStopReview.findUnique.mockResolvedValue({
                id: stopReviewId,
                bm03RecordId: 801,
                registrationId: baseRegistration.id,
                stage: 'MIDTERM',
                status: 'MORE_INFO_REQUIRED',
                registration: baseRegistration,
            });

            const resShort = await request(app)
                .post(`/api/bm03/stop-reviews/${stopReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: '   ngắn   ' });

            expect(resShort.status).toBe(400);

            const resEmpty = await request(app)
                .post(`/api/bm03/stop-reviews/${stopReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: '' });

            expect(resEmpty.status).toBe(400);
            expect(mockInstituteStopReview.updateMany).not.toHaveBeenCalled();
        });
    });

    describe('POST /api/bm04/defense-reviews/:id/respond-more-info', () => {
        const defenseReviewId = 81;
        const bm04Registration = {
            ...baseRegistration,
            status: 'BM04_REVIEW',
        };

        it('200: assigned GVHD responds on REQUEST_MORE_INFO defense review -> saves moreInfoResponseNote, transitions back to pending institute review, writes AuditLog and Notification', async () => {
            const token = authAs(advisorUser);
            const awaitingMoreInfo = {
                id: defenseReviewId,
                bm04EvaluationId: 901,
                registrationId: bm04Registration.id,
                status: 'PENDING_INSTITUTE_REVIEW',
                decision: 'REQUEST_MORE_INFO',
                moreInfoRequestedById: 901,
                moreInfoRequestNote: 'Vui lòng giải trình rõ tiêu chí sinh viên chưa đạt.',
                moreInfoResponseNote: null,
                registration: bm04Registration,
            };
            const updatedReview = {
                ...awaitingMoreInfo,
                status: 'PENDING_INSTITUTE_REVIEW',
                decision: 'MORE_INFO_RESPONDED',
                moreInfoResponseNote: 'Sinh viên chưa hoàn thành mô-đun kiểm thử và thiếu tài liệu thiết kế.',
            };

            mockInstituteDefenseReview.findUnique
                .mockResolvedValueOnce(awaitingMoreInfo)
                .mockResolvedValueOnce(updatedReview);
            mockInstituteDefenseReview.updateMany.mockResolvedValueOnce({ count: 1 });

            const res = await request(app)
                .post(`/api/bm04/defense-reviews/${defenseReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: '  Sinh viên chưa hoàn thành mô-đun kiểm thử và thiếu tài liệu thiết kế.  ' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.status).toBe('PENDING_INSTITUTE_REVIEW');
            expect(res.body.data.moreInfoResponseNote).toBe('Sinh viên chưa hoàn thành mô-đun kiểm thử và thiếu tài liệu thiết kế.');

            expect(mockInstituteDefenseReview.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        id: defenseReviewId,
                        status: 'PENDING_INSTITUTE_REVIEW',
                        decision: 'REQUEST_MORE_INFO',
                        moreInfoResponseNote: null,
                    },
                    data: expect.objectContaining({
                        status: 'PENDING_INSTITUTE_REVIEW',
                        decision: 'MORE_INFO_RESPONDED',
                        moreInfoResponseNote: 'Sinh viên chưa hoàn thành mô-đun kiểm thử và thiếu tài liệu thiết kế.',
                    }),
                }),
            );

            expect(mockAuditLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        userId: advisorUser.id,
                        action: 'BM04_DEFENSE_REVIEW_MORE_INFO_RESPONDED',
                        entityType: 'InstituteDefenseReview',
                        entityId: String(defenseReviewId),
                    }),
                }),
            );

            expect(mockNotification.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.arrayContaining([
                        expect.objectContaining({
                            userId: 901,
                            type: 'APPROVAL',
                        }),
                    ]),
                }),
            );
        });

        it('403: rejects wrong GVHD on BM04 respond-more-info', async () => {
            const token = authAs(otherLecturer);
            mockInstituteDefenseReview.findUnique.mockResolvedValueOnce({
                id: defenseReviewId,
                bm04EvaluationId: 901,
                registrationId: bm04Registration.id,
                status: 'PENDING_INSTITUTE_REVIEW',
                decision: 'REQUEST_MORE_INFO',
                moreInfoResponseNote: null,
                registration: bm04Registration,
            });

            const res = await request(app)
                .post(`/api/bm04/defense-reviews/${defenseReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Giảng viên khác không có quyền gửi phản hồi này.' });

            expect(res.status).toBe(403);
            expect(mockInstituteDefenseReview.updateMany).not.toHaveBeenCalled();
        });

        it('409: rejects when defense review is not awaiting more info (no REQUEST_MORE_INFO or already decided)', async () => {
            const token = authAs(advisorUser);
            mockInstituteDefenseReview.findUnique.mockResolvedValueOnce({
                id: defenseReviewId,
                bm04EvaluationId: 901,
                registrationId: bm04Registration.id,
                status: 'PENDING_INSTITUTE_REVIEW',
                decision: null,
                moreInfoResponseNote: null,
                registration: bm04Registration,
            });

            const resNoRequest = await request(app)
                .post(`/api/bm04/defense-reviews/${defenseReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Phản hồi bổ sung hợp lệ dài trên 10 ký tự.' });

            expect(resNoRequest.status).toBe(409);

            mockInstituteDefenseReview.findUnique.mockResolvedValueOnce({
                id: defenseReviewId,
                bm04EvaluationId: 901,
                registrationId: bm04Registration.id,
                status: 'NOT_ELIGIBLE_FOR_DEFENSE',
                decision: 'APPROVE_NOT_ELIGIBLE',
                moreInfoResponseNote: null,
                registration: bm04Registration,
            });

            const resDecided = await request(app)
                .post(`/api/bm04/defense-reviews/${defenseReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Phản hồi bổ sung hợp lệ dài trên 10 ký tự.' });

            expect(resDecided.status).toBe(409);
            expect(mockInstituteDefenseReview.updateMany).not.toHaveBeenCalled();
        });

        it('400: rejects short (<10 chars) responseNote on BM04 respond-more-info', async () => {
            const token = authAs(advisorUser);
            mockInstituteDefenseReview.findUnique.mockResolvedValueOnce({
                id: defenseReviewId,
                bm04EvaluationId: 901,
                registrationId: bm04Registration.id,
                status: 'PENDING_INSTITUTE_REVIEW',
                decision: 'REQUEST_MORE_INFO',
                moreInfoResponseNote: null,
                registration: bm04Registration,
            });

            const res = await request(app)
                .post(`/api/bm04/defense-reviews/${defenseReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: '12345' });

            expect(res.status).toBe(400);
            expect(mockInstituteDefenseReview.updateMany).not.toHaveBeenCalled();
        });

        it('409: concurrent/stale updateMany guard rejects when another request already responded (count === 0) without writing AuditLog or Notification', async () => {
            const token = authAs(advisorUser);
            mockInstituteDefenseReview.findUnique.mockResolvedValueOnce({
                id: defenseReviewId,
                bm04EvaluationId: 901,
                registrationId: bm04Registration.id,
                status: 'PENDING_INSTITUTE_REVIEW',
                decision: 'REQUEST_MORE_INFO',
                moreInfoRequestedById: 901,
                moreInfoResponseNote: null,
                registration: bm04Registration,
            });
            mockInstituteDefenseReview.updateMany.mockResolvedValueOnce({ count: 0 });

            const res = await request(app)
                .post(`/api/bm04/defense-reviews/${defenseReviewId}/respond-more-info`)
                .set('Authorization', token)
                .send({ responseNote: 'Phản hồi bổ sung hợp lệ bị xung đột đồng thời.' });

            expect(res.status).toBe(409);
            expect(res.body.success).toBe(false);
            expect(res.body.code).toBe('INVALID_STATUS');
            expect(mockInstituteDefenseReview.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        id: defenseReviewId,
                        status: 'PENDING_INSTITUTE_REVIEW',
                        decision: 'REQUEST_MORE_INFO',
                        moreInfoResponseNote: null,
                    },
                }),
            );
            expect(mockAuditLog.create).not.toHaveBeenCalled();
            expect(mockNotification.createMany).not.toHaveBeenCalled();
        });
    });
});

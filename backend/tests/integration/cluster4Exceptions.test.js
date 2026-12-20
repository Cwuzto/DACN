process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => ({
    user: { findUnique: jest.fn() },
    topicRegistration: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        updateMany: jest.fn(),
    },
    mentorTransfer: {
        findMany: jest.fn(),
    },
    individualDeadlineExtension: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    postDecisionWithdrawalRequest: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    notification: { create: jest.fn().mockResolvedValue({ id: 1 }), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    academicDelegation: { findMany: jest.fn().mockResolvedValue([]) },
    councilMember: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(),
    $queryRaw: jest.fn().mockResolvedValue([]),
}));

jest.mock('../../src/services/registrationTransitionService', () => ({
    transitionRegistration: jest.fn().mockResolvedValue({
        registrationId: 101,
        status: 'WITHDRAWN',
        stateVersion: 3,
        idempotent: false,
    }),
    WorkflowTransitionError: class WorkflowTransitionError extends Error {
        constructor(code, status = 409, message = code) {
            super(message);
            this.code = code;
            this.status = status;
        }
    },
}));

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');
const { getEffectiveDeadline } = require('../../src/services/deadlineExtensionService');
const { runOutlineOverdueSweep } = require('../../src/services/outlineSweepService');
const { transitionRegistration } = require('../../src/services/registrationTransitionService');

const makeToken = (user) => jwt.sign(
    { userId: user.id, role: user.role, email: user.email, permissionVersion: 1 },
    process.env.JWT_SECRET || 'test-secret-key',
    { expiresIn: '1h' },
);

const buildUser = ({ id, role, groupCode, permissions }) => ({
    id,
    code: `${groupCode}_${id}`,
    fullName: `${groupCode} User`,
    email: `${groupCode.toLowerCase()}_${id}@tdmu.edu.vn`,
    role,
    isActive: true,
    department: 'CNTT',
    permissionVersion: 1,
    councilMembers: [],
    permissionGroups: [
        {
            permissionGroup: {
                id: id * 10,
                code: groupCode,
                name: groupCode,
                permissions: (permissions || []).map((code) => ({ permission: { code } })),
            },
        },
    ],
});

const groupPerms = (code) => DEFAULT_GROUPS.find((g) => g.code === code)?.permissions || [];

const ADMIN_USER = buildUser({ id: 1, role: 'ADMIN', groupCode: 'QUAN_TRI_VIEN', permissions: groupPerms('QUAN_TRI_VIEN') });
const DEAN_USER = buildUser({ id: 2, role: 'LECTURER', groupCode: 'GIAM_DOC_CHUONG_TRINH', permissions: groupPerms('GIAM_DOC_CHUONG_TRINH') });
const THU_KY_USER = buildUser({ id: 3, role: 'LECTURER', groupCode: 'THU_KY', permissions: groupPerms('THU_KY') });
const ADVISOR_USER = buildUser({ id: 4, role: 'LECTURER', groupCode: 'LECTURER_BASE', permissions: ['VIEW_MENTOR_STUDENTS'] });
const STUDENT_USER = buildUser({ id: 5, role: 'STUDENT', groupCode: 'SYSTEM_STUDENT_BASE', permissions: groupPerms('SYSTEM_STUDENT_BASE') });
const OTHER_STUDENT = buildUser({ id: 6, role: 'STUDENT', groupCode: 'SYSTEM_STUDENT_BASE', permissions: groupPerms('SYSTEM_STUDENT_BASE') });

const USERS_BY_ID = {
    1: ADMIN_USER,
    2: DEAN_USER,
    3: THU_KY_USER,
    4: ADVISOR_USER,
    5: STUDENT_USER,
    6: OTHER_STUDENT,
};

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(USERS_BY_ID[where.id] || null));
    prisma.academicDelegation.findMany.mockResolvedValue([]);
});

describe('Cluster 4 Batch 1: 4A Mentor Transfer History, 4B Deadline Extensions, 4C Post-Decision Withdrawals', () => {
    test('4A: GET /api/registrations/:id/mentor-transfers returns history for owner student and blocks unrelated student', async () => {
        prisma.topicRegistration.findUnique.mockResolvedValue({
            id: 101,
            studentId: 5,
            student: { id: 5, department: 'CNTT' },
            topic: {
                id: 11,
                mentorId: 4,
                mentor: { id: 4, department: 'CNTT' },
                proposedBy: { id: 4, department: 'CNTT' },
            },
        });
        prisma.mentorTransfer.findMany.mockResolvedValue([
            {
                id: 71,
                registrationId: 101,
                previousMentorId: 99,
                newMentorId: 4,
                reason: 'GVHD cũ đi công tác nước ngoài',
                effectiveAt: new Date('2026-11-10T08:00:00Z'),
                previousMentor: { id: 99, fullName: 'TS. Trần Văn Cũ', code: 'GV099' },
                newMentor: { id: 4, fullName: 'TS. Nguyễn Mới', code: 'GV004' },
                approvedBy: { id: 3, fullName: 'Giáo vụ Khoa', code: 'GVU01' },
            },
        ]);

        const okRes = await request(app)
            .get('/api/registrations/101/mentor-transfers')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`);
        expect(okRes.status).toBe(200);
        expect(okRes.body.data).toHaveLength(1);
        expect(okRes.body.data[0].reason).toContain('công tác');

        const deniedRes = await request(app)
            .get('/api/registrations/101/mentor-transfers')
            .set('Authorization', `Bearer ${makeToken(OTHER_STUDENT)}`);
        expect(deniedRes.status).toBe(403);
    });

    test('4B: Student requests BM01_REVISION extension -> THU_KY approves -> QUAN_TRI_VIEN gets 403 -> getEffectiveDeadline & sweep respect it -> THU_KY revokes', async () => {
        const futureDate = new Date(Date.now() + 7 * 24 * 3600 * 1000);
        prisma.topicRegistration.findUnique.mockResolvedValue({
            id: 101,
            studentId: 5,
            semesterId: 2,
            status: 'BM01_NEEDS_REVISION',
            semester: { id: 2, code: 'HK1-2026', name: 'HK1', outlineSubmissionDeadline: null },
            outlineCouncil: { id: 9, revisionSubmissionDeadline: new Date(Date.now() - 3600 * 1000) },
            student: { id: 5, fullName: 'Nguyễn Sinh Viên', code: 'SV005' },
            topic: { id: 11, title: 'Đề tài AI', mentorId: 4, mentor: { id: 4, fullName: 'GVHD' } },
        });
        prisma.individualDeadlineExtension.findFirst.mockResolvedValue(null);
        prisma.individualDeadlineExtension.create.mockResolvedValue({
            id: 301,
            registrationId: 101,
            semesterId: 2,
            milestoneType: 'BM01_REVISION',
            requestedDeadline: futureDate,
            status: 'PENDING',
            requestedById: 5,
        });

        const createRes = await request(app)
            .post('/api/deadline-extensions')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
            .send({
                registrationId: 101,
                milestoneType: 'BM01_REVISION',
                requestedDeadline: futureDate.toISOString(),
                reason: 'Sinh viên nhập viện có giấy xác nhận của bệnh viện',
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.data.status).toBe('PENDING');

        // QUAN_TRI_VIEN (Technical Admin) must be blocked (403) from approving academic deadline extension
        const adminApproveRes = await request(app)
            .post('/api/deadline-extensions/301/approve')
            .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
            .send({ reviewNote: 'Admin duyệt thử' });
        expect(adminApproveRes.status).toBe(403);

        // THU_KY approves
        prisma.individualDeadlineExtension.findUnique.mockResolvedValue({
            id: 301,
            registrationId: 101,
            milestoneType: 'BM01_REVISION',
            requestedDeadline: futureDate,
            status: 'PENDING',
            registration: {
                studentId: 5,
                student: { id: 5, fullName: 'SV' },
                topic: { id: 11, title: 'AI', mentorId: 4 },
            },
        });
        prisma.individualDeadlineExtension.update.mockResolvedValue({
            id: 301,
            status: 'APPROVED',
            approvedDeadline: futureDate,
            reviewNote: 'Đồng ý gia hạn 7 ngày',
        });

        const gvApproveRes = await request(app)
            .post('/api/deadline-extensions/301/approve')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ reviewNote: 'Đồng ý gia hạn 7 ngày' });
        expect(gvApproveRes.status).toBe(200);
        expect(gvApproveRes.body.data.status).toBe('APPROVED');

        // getEffectiveDeadline returns extended deadline
        prisma.individualDeadlineExtension.findFirst.mockResolvedValue({
            id: 301,
            approvedDeadline: futureDate,
        });
        const eff = await getEffectiveDeadline({
            registrationId: 101,
            milestoneType: 'BM01_REVISION',
            defaultDeadline: new Date(Date.now() - 3600 * 1000),
            db: prisma,
        });
        expect(eff.effectiveDeadline.getTime()).toBe(futureDate.getTime());

        // outlineSweepService skips extended student
        prisma.$transaction.mockImplementation(async (fn) => fn(prisma));
        prisma.topicRegistration.findMany.mockResolvedValue([
            {
                id: 101,
                studentId: 5,
                topic: { title: 'Đề tài AI', mentorId: 4 },
                bm01Evaluations: [{ id: 88, revisionSubmissionId: null }],
                tasks: [],
            },
        ]);
        prisma.individualDeadlineExtension.findMany.mockResolvedValue([
            { registrationId: 101, approvedDeadline: futureDate },
        ]);
        const sweepResult = await runOutlineOverdueSweep({ db: prisma, now: new Date() });
        expect(sweepResult.terminatedCount).toBe(0);
        expect(prisma.topicRegistration.updateMany).not.toHaveBeenCalled();

        // THU_KY revokes
        prisma.individualDeadlineExtension.findUnique.mockResolvedValue({
            id: 301,
            registrationId: 101,
            milestoneType: 'BM01_REVISION',
            status: 'APPROVED',
            approvedDeadline: futureDate,
            registration: { studentId: 5, student: { id: 5 }, topic: { id: 11, mentorId: 4 } },
        });
        prisma.individualDeadlineExtension.update.mockResolvedValue({
            id: 301,
            status: 'REVOKED',
            reviewNote: 'Phát hiện minh chứng không hợp lệ',
        });
        const revokeRes = await request(app)
            .post('/api/deadline-extensions/301/revoke')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ reviewNote: 'Phát hiện minh chứng không hợp lệ' });
        expect(revokeRes.status).toBe(200);
        expect(revokeRes.body.data.status).toBe('REVOKED');
    });

    test('4C: Post-decision withdrawal full workflow & RBAC (Student -> Advisor -> THU_KY note -> GIAM_DOC_CHUONG_TRINH decision)', async () => {
        // Pre-decision registration (APPROVED) returns 409
        prisma.topicRegistration.findUnique.mockResolvedValueOnce({
            id: 100,
            studentId: 5,
            semesterId: 2,
            status: 'APPROVED',
            student: { id: 5, fullName: 'SV' },
            topic: { id: 10, title: 'Topic', mentorId: 4 },
        });
        const preRes = await request(app)
            .post('/api/post-decision-withdrawals')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
            .send({
                registrationId: 100,
                requestType: 'WITHDRAW',
                reason: 'Tôi muốn xin rút đề tài vì lý do sức khỏe cá nhân.',
            });
        expect(preRes.status).toBe(409);

        // Post-decision registration (IN_PROGRESS_BM03) succeeds
        prisma.topicRegistration.findUnique.mockResolvedValue({
            id: 101,
            studentId: 5,
            semesterId: 2,
            status: 'IN_PROGRESS_BM03',
            stateVersion: 2,
            student: { id: 5, fullName: 'SV005' },
            topic: { id: 11, title: 'Đề tài IoT', mentorId: 4 },
        });
        prisma.postDecisionWithdrawalRequest.findFirst.mockResolvedValue(null);
        prisma.postDecisionWithdrawalRequest.create.mockResolvedValue({
            id: 501,
            registrationId: 101,
            studentId: 5,
            requestType: 'DEFER',
            status: 'PENDING_ADVISOR',
            advisorId: 4,
            reason: 'Xin bảo lưu học kỳ do nhập ngũ nghĩa vụ quân sự.',
        });

        const createRes = await request(app)
            .post('/api/post-decision-withdrawals')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
            .send({
                registrationId: 101,
                requestType: 'DEFER',
                reason: 'Xin bảo lưu học kỳ do nhập ngũ nghĩa vụ quân sự.',
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.data.status).toBe('PENDING_ADVISOR');

        // Advisor confirms -> PENDING_INSTITUTE
        prisma.postDecisionWithdrawalRequest.findUnique.mockResolvedValue({
            id: 501,
            registrationId: 101,
            studentId: 5,
            advisorId: 4,
            requestType: 'DEFER',
            status: 'PENDING_ADVISOR',
            registration: {
                id: 101,
                status: 'IN_PROGRESS_BM03',
                stateVersion: 2,
                topic: { id: 11, title: 'Đề tài IoT', mentorId: 4 },
                student: { id: 5, fullName: 'SV005' },
            },
        });
        prisma.postDecisionWithdrawalRequest.update.mockResolvedValue({
            id: 501,
            status: 'PENDING_INSTITUTE',
            advisorComment: 'GVHD xác nhận sinh viên có giấy gọi nhập ngũ.',
        });

        const advRes = await request(app)
            .post('/api/post-decision-withdrawals/501/advisor-review')
            .set('Authorization', `Bearer ${makeToken(ADVISOR_USER)}`)
            .send({ advisorComment: 'GVHD xác nhận sinh viên có giấy gọi nhập ngũ.' });
        expect(advRes.status).toBe(200);
        expect(advRes.body.data.status).toBe('PENDING_INSTITUTE');

        // THU_KY records procedural note (200), but gets 403 on /decision
        prisma.postDecisionWithdrawalRequest.findUnique.mockResolvedValue({
            id: 501,
            registrationId: 101,
            studentId: 5,
            advisorId: 4,
            requestType: 'DEFER',
            status: 'PENDING_INSTITUTE',
            registration: {
                id: 101,
                status: 'IN_PROGRESS_BM03',
                stateVersion: 2,
                topic: { id: 11, title: 'Đề tài IoT', mentorId: 4 },
                student: { id: 5, fullName: 'SV005' },
            },
        });
        prisma.postDecisionWithdrawalRequest.update.mockResolvedValue({
            id: 501,
            status: 'PENDING_INSTITUTE',
            academicAffairsNote: 'Đã kiểm tra bản sao giấy gọi nhập ngũ hợp lệ.',
        });
        const gvNoteRes = await request(app)
            .post('/api/post-decision-withdrawals/501/academic-affairs-note')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ note: 'Đã kiểm tra bản sao giấy gọi nhập ngũ hợp lệ.' });
        expect(gvNoteRes.status).toBe(200);

        const gvDecideRes = await request(app)
            .post('/api/post-decision-withdrawals/501/decision')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ decision: 'APPROVE', decisionNumber: 'QĐ-01', reviewNote: 'Giáo vụ ký thử' });
        expect(gvDecideRes.status).toBe(403);

        const adminDecideRes = await request(app)
            .post('/api/post-decision-withdrawals/501/decision')
            .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
            .send({ decision: 'APPROVE', decisionNumber: 'QĐ-01', reviewNote: 'Admin ký thử' });
        expect(adminDecideRes.status).toBe(403);

        // GIAM_DOC_CHUONG_TRINH approves -> transitions registration to WITHDRAWN
        prisma.$transaction.mockImplementation(async (fn) => fn(prisma));
        prisma.postDecisionWithdrawalRequest.update.mockResolvedValue({
            id: 501,
            status: 'APPROVED',
            decisionNumber: 'QĐ-99/ĐH-DATN',
            finalReviewNote: 'Đồng ý cho sinh viên bảo lưu.',
        });
        const deanDecideRes = await request(app)
            .post('/api/post-decision-withdrawals/501/decision')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`)
            .send({
                decision: 'APPROVE',
                decisionNumber: 'QĐ-99/ĐH-DATN',
                reviewNote: 'Đồng ý cho sinh viên bảo lưu.',
            });
        expect(deanDecideRes.status).toBe(200);
        expect(deanDecideRes.body.data.status).toBe('APPROVED');
        expect(transitionRegistration).toHaveBeenCalledWith(
            expect.objectContaining({
                registrationId: 101,
                targetStatus: 'WITHDRAWN',
            }),
            expect.any(Object),
        );
    });
});

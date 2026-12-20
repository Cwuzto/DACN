process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => ({
    user: { findUnique: jest.fn() },
    topicRegistration: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
    },
    council: { findUnique: jest.fn() },
    defenseResult: {
        create: jest.fn(),
        update: jest.fn(),
    },
    defenseAbsenceRequest: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    defenseGradeAppeal: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
    },
    instituteStopReview: { findMany: jest.fn() },
    instituteDefenseReview: { findMany: jest.fn() },
    projectArchive: { findMany: jest.fn() },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    notification: { create: jest.fn().mockResolvedValue({ id: 1 }), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    academicDelegation: { findMany: jest.fn().mockResolvedValue([]) },
    councilMember: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn(),
    $queryRaw: jest.fn().mockResolvedValue([]),
}));

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');
const { runOverdueGovernanceReminderJob } = require('../../src/jobs/overdueGovernanceReminderJob');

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
const STUDENT_USER = buildUser({ id: 5, role: 'STUDENT', groupCode: 'SYSTEM_STUDENT_BASE', permissions: groupPerms('SYSTEM_STUDENT_BASE') });

const USERS_BY_ID = {
    1: ADMIN_USER,
    2: DEAN_USER,
    3: THU_KY_USER,
    5: STUDENT_USER,
};

beforeEach(() => {
    jest.clearAllMocks();
    prisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(USERS_BY_ID[where.id] || null));
    prisma.academicDelegation.findMany.mockResolvedValue([]);
});

describe('Cluster 4 Batch 2: 4D Excused Absence, 4E Grade Appeals, 4F Overdue Reminders', () => {
    test('4D: Excused defense absence -> THU_KY approves EXCUSED -> assigns supplementary defense council; QUAN_TRI_VIEN gets 403', async () => {
        prisma.topicRegistration.findUnique.mockResolvedValue({
            id: 201,
            studentId: 5,
            semesterId: 2,
            defenseCouncilId: 10,
            status: 'DEFENSE_ELIGIBLE',
            student: { id: 5, fullName: 'SV005' },
            topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
            defenseResult: null,
        });
        prisma.defenseAbsenceRequest.findFirst.mockResolvedValue(null);
        prisma.defenseAbsenceRequest.create.mockResolvedValue({
            id: 601,
            registrationId: 201,
            semesterId: 2,
            studentId: 5,
            originalCouncilId: 10,
            status: 'PENDING',
            reason: 'Nhập viện cấp cứu đúng ngày bảo vệ có giấy xác nhận bệnh viện.',
        });

        const createRes = await request(app)
            .post('/api/defense-absences')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
            .send({
                registrationId: 201,
                reason: 'Nhập viện cấp cứu đúng ngày bảo vệ có giấy xác nhận bệnh viện.',
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.data.status).toBe('PENDING');

        // QUAN_TRI_VIEN blocked
        const adminApprove = await request(app)
            .post('/api/defense-absences/601/approve-excused')
            .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
            .send({ reviewNote: 'Admin duyệt thử' });
        expect(adminApprove.status).toBe(403);

        // THU_KY approves EXCUSED
        prisma.$transaction.mockImplementation(async (fn) => fn(prisma));
        prisma.defenseAbsenceRequest.findUnique.mockResolvedValue({
            id: 601,
            registrationId: 201,
            semesterId: 2,
            studentId: 5,
            originalCouncilId: 10,
            status: 'PENDING',
            registration: {
                id: 201,
                status: 'AWAITING_SCORES',
                topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
                student: { id: 5, fullName: 'SV005' },
                defenseResult: null,
            },
        });
        prisma.defenseAbsenceRequest.update.mockResolvedValue({
            id: 601,
            status: 'APPROVED_EXCUSED',
        });

        const gvApprove = await request(app)
            .post('/api/defense-absences/601/approve-excused')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ reviewNote: 'Giấy ra viện hợp lệ' });
        expect(gvApprove.status).toBe(200);
        expect(gvApprove.body.data.status).toBe('APPROVED_EXCUSED');
        expect(prisma.defenseResult.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ attendanceStatus: 'EXCUSED' }),
            }),
        );

        // THU_KY assigns supplementary council
        prisma.defenseAbsenceRequest.findUnique.mockResolvedValue({
            id: 601,
            registrationId: 201,
            semesterId: 2,
            studentId: 5,
            originalCouncilId: 10,
            status: 'APPROVED_EXCUSED',
            registration: {
                id: 201,
                status: 'DEFENSE_ELIGIBLE',
                topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
                student: { id: 5, fullName: 'SV005' },
                defenseResult: { id: 77, attendanceStatus: 'EXCUSED' },
            },
        });
        prisma.council.findUnique.mockResolvedValue({
            id: 19,
            name: 'HĐ Bảo vệ Bổ sung 01',
            semesterId: 2,
            councilType: 'DEFENSE_COUNCIL',
            location: 'B204',
            members: [{ lecturerId: 99 }],
        });
        prisma.defenseAbsenceRequest.update.mockResolvedValue({
            id: 601,
            status: 'RESCHEDULED',
            supplementaryCouncilId: 19,
        });

        const assignRes = await request(app)
            .post('/api/defense-absences/601/assign-supplementary')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ supplementaryCouncilId: 19 });
        expect(assignRes.status).toBe(200);
        expect(assignRes.body.data.status).toBe('RESCHEDULED');
        expect(prisma.topicRegistration.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 201 },
                data: { defenseCouncilId: 19, status: 'DEFENSE_ELIGIBLE' },
            }),
        );
    });

    test('4E: Grade appeal workflow & RBAC (Student -> THU_KY academic-review -> GIAM_DOC_CHUONG_TRINH decision -> resolve)', async () => {
        prisma.topicRegistration.findUnique.mockResolvedValue({
            id: 201,
            studentId: 5,
            semesterId: 2,
            status: 'DEFENSE_PASSED',
            student: { id: 5, fullName: 'SV005' },
            topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
            defenseResult: { id: 77, finalScore: 7.4, roundedFinalScore: 7.5 },
        });
        prisma.defenseGradeAppeal.findFirst.mockResolvedValue(null);
        prisma.defenseGradeAppeal.create.mockResolvedValue({
            id: 701,
            registrationId: 201,
            studentId: 5,
            publishedScoreSnapshot: 7.5,
            status: 'PENDING',
            reason: 'Đề nghị rà soát lại tổng hợp điểm thành phần từ 3 thành viên hội đồng.',
        });

        const createRes = await request(app)
            .post('/api/grade-appeals')
            .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
            .send({
                registrationId: 201,
                reason: 'Đề nghị rà soát lại tổng hợp điểm thành phần từ 3 thành viên hội đồng.',
            });
        expect(createRes.status).toBe(201);
        expect(createRes.body.data.publishedScoreSnapshot).toBe(7.5);

        // THU_KY records academic review (200), but gets 403 on /decision
        prisma.defenseGradeAppeal.findUnique.mockResolvedValue({
            id: 701,
            registrationId: 201,
            studentId: 5,
            status: 'PENDING',
            registration: {
                topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
                defenseResult: { id: 77, scoreLocked: true },
            },
        });
        prisma.defenseGradeAppeal.update.mockResolvedValue({
            id: 701,
            status: 'UNDER_REVIEW',
            academicAffairsNote: 'Đơn nộp trong thời hạn 7 ngày.',
        });

        const gvReview = await request(app)
            .post('/api/grade-appeals/701/academic-review')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ note: 'Đơn nộp trong thời hạn 7 ngày.' });
        expect(gvReview.status).toBe(200);
        expect(gvReview.body.data.status).toBe('UNDER_REVIEW');

        const gvDecide = await request(app)
            .post('/api/grade-appeals/701/decision')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ decision: 'APPROVE_REGRADE', finalDecisionNote: 'Giáo vụ duyệt thử' });
        expect(gvDecide.status).toBe(403);

        const adminDecide = await request(app)
            .post('/api/grade-appeals/701/decision')
            .set('Authorization', `Bearer ${makeToken(ADMIN_USER)}`)
            .send({ decision: 'APPROVE_REGRADE', finalDecisionNote: 'Admin duyệt thử' });
        expect(adminDecide.status).toBe(403);

        // GIAM_DOC_CHUONG_TRINH approves regrade -> unlocks DefenseResult
        prisma.$transaction.mockImplementation(async (fn) => fn(prisma));
        prisma.defenseGradeAppeal.findUnique.mockResolvedValue({
            id: 701,
            registrationId: 201,
            studentId: 5,
            status: 'UNDER_REVIEW',
            registration: {
                topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
                defenseResult: { id: 77, scoreLocked: true },
            },
        });
        prisma.defenseGradeAppeal.update.mockResolvedValue({
            id: 701,
            status: 'APPROVED_REGRADE',
        });

        const deanDecide = await request(app)
            .post('/api/grade-appeals/701/decision')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`)
            .send({ decision: 'APPROVE_REGRADE', finalDecisionNote: 'Chấp thuận mở khóa chấm lại' });
        expect(deanDecide.status).toBe(200);
        expect(prisma.defenseResult.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { registrationId: 201 },
                data: { scoreLocked: false },
            }),
        );

        // GIAM_DOC_CHUONG_TRINH resolves appeal with updatedScoreSnapshot
        prisma.defenseGradeAppeal.findUnique.mockResolvedValue({
            id: 701,
            registrationId: 201,
            studentId: 5,
            status: 'APPROVED_REGRADE',
            finalDecisionNote: 'Chấp thuận mở khóa chấm lại',
        });
        prisma.defenseGradeAppeal.update.mockResolvedValue({
            id: 701,
            status: 'RESOLVED',
            updatedScoreSnapshot: 8.2,
        });

        const resolveRes = await request(app)
            .post('/api/grade-appeals/701/resolve')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`)
            .send({ updatedScoreSnapshot: 8.2, finalDecisionNote: 'Chốt điểm sau phúc khảo 8.2' });
        expect(resolveRes.status).toBe(200);
        expect(resolveRes.body.data.status).toBe('RESOLVED');
        expect(resolveRes.body.data.updatedScoreSnapshot).toBe(8.2);
    });

    test('4D-INV11: Chặn xếp hội đồng bảo vệ bổ sung nếu GVHD là thành viên hội đồng (409)', async () => {
        prisma.defenseAbsenceRequest.findUnique.mockResolvedValue({
            id: 602,
            registrationId: 202,
            studentId: 5,
            semesterId: 2,
            status: 'APPROVED_EXCUSED',
            registration: {
                topic: { id: 15, title: 'Đề tài Blockchain', mentorId: 4 },
                student: { id: 5, fullName: 'SV005' },
                defenseResult: { id: 77, attendanceStatus: 'EXCUSED' },
            },
        });
        prisma.council.findUnique.mockResolvedValue({
            id: 20,
            name: 'HĐ Bảo vệ Bổ sung Trùng GVHD',
            semesterId: 2,
            councilType: 'DEFENSE_COUNCIL',
            location: 'B205',
            members: [{ lecturerId: 4 }],
        });

        const res = await request(app)
            .post('/api/defense-absences/602/assign-supplementary')
            .set('Authorization', `Bearer ${makeToken(THU_KY_USER)}`)
            .send({ supplementaryCouncilId: 20 });
        expect(res.status).toBe(409);
    });

    test('4E-FLIP: Phúc khảo điểm lật từ DEFENSE_FAILED sang DEFENSE_PASSED sẽ cập nhật DefenseResult, trạng thái và mở cổng lưu chiểu 14 ngày', async () => {
        prisma.defenseGradeAppeal.findUnique.mockResolvedValue({
            id: 702,
            registrationId: 203,
            studentId: 5,
            status: 'APPROVED_REGRADE',
            finalDecisionNote: 'Phúc khảo đạt',
            registration: {
                id: 203,
                status: 'DEFENSE_FAILED',
                stateVersion: 4,
                defenseResult: { id: 88, finalScore: 4.5, roundedFinalScore: 4.5, scoreLocked: false },
                archive: null,
            },
        });
        prisma.defenseResult.update.mockResolvedValue({ id: 88, roundedFinalScore: 6.5, scoreLocked: true });
        prisma.topicRegistration.update.mockResolvedValue({ id: 203, status: 'DEFENSE_PASSED', stateVersion: 5 });
        prisma.projectArchive.upsert = jest.fn().mockResolvedValue({ id: 901, status: 'NOT_SUBMITTED' });
        prisma.registrationStateHistory = { create: jest.fn().mockResolvedValue({ id: 1 }) };
        prisma.defenseGradeAppeal.update.mockResolvedValue({
            id: 702,
            status: 'RESOLVED',
            updatedScoreSnapshot: 6.5,
        });

        const resolveRes = await request(app)
            .post('/api/grade-appeals/702/resolve')
            .set('Authorization', `Bearer ${makeToken(DEAN_USER)}`)
            .send({ updatedScoreSnapshot: 6.5, finalDecisionNote: 'Chốt điểm sau phúc khảo 6.5' });
        expect(resolveRes.status).toBe(200);
        expect(prisma.defenseResult.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { registrationId: 203 },
                data: expect.objectContaining({ finalScore: 6.5, roundedFinalScore: 6.5, scoreLocked: true }),
            }),
        );
        expect(prisma.topicRegistration.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 203 },
                data: expect.objectContaining({ status: 'DEFENSE_PASSED' }),
            }),
        );
        expect(prisma.projectArchive.upsert).toHaveBeenCalled();
    });

    test('4F: runOverdueGovernanceReminderJob detects overdue MORE_INFO, archive review, and council member scores', async () => {
        prisma.instituteStopReview.findMany.mockResolvedValue([
            { id: 1, registrationId: 101, registration: { student: { fullName: 'SV A' }, topic: { mentorId: 11 } } },
        ]);
        prisma.instituteDefenseReview.findMany.mockResolvedValue([
            { id: 2, registrationId: 102, registration: { student: { fullName: 'SV B' }, topic: { mentorId: 12 } } },
        ]);
        prisma.projectArchive.findMany.mockResolvedValue([
            { id: 3, registrationId: 103, registration: { student: { fullName: 'SV C' }, topic: { mentorId: 13 } } },
        ]);
        prisma.topicRegistration.findMany.mockResolvedValue([
            {
                id: 104,
                student: { fullName: 'SV D' },
                defenseCouncil: {
                    id: 5,
                    name: 'HĐ 01',
                    members: [{ lecturerId: 21 }, { lecturerId: 22 }],
                },
                memberScores: [{ memberId: 21 }], // 21 locked, 22 overdue
            },
        ]);

        const result = await runOverdueGovernanceReminderJob({
            db: prisma,
            now: new Date('2026-12-19T00:00:00Z'),
        });

        expect(result).toEqual({
            moreInfoOverdue: 2,
            archiveOverdue: 1,
            councilScoreOverdue: 1,
            totalNotifications: 4,
        });
    });
});


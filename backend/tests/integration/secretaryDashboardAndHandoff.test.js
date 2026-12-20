process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => ({
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    semester: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
    },
    topicRegistration: {
        count: jest.fn(),
        findMany: jest.fn(),
    },
    topicAssignmentDecision: {
        count: jest.fn(),
        findMany: jest.fn(),
    },
    administrativeDecision: {
        count: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
    },
    projectArchive: {
        count: jest.fn(),
    },
    individualDeadlineExtension: {
        count: jest.fn(),
    },
    defenseAbsenceRequest: {
        count: jest.fn(),
    },
    auditLog: {
        findMany: jest.fn(),
        create: jest.fn(),
    },
    notification: {
        createMany: jest.fn(),
    },
    academicDelegation: {
        findMany: jest.fn().mockResolvedValue([]),
    },
    councilMember: {
        findMany: jest.fn().mockResolvedValue([]),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
}));

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');

const makeToken = (user) => jwt.sign(
    { userId: user.id, role: user.role, email: user.email, permissionVersion: 1 },
    process.env.JWT_SECRET || 'test-secret-key',
    { expiresIn: '1h' },
);

const groupPerms = (code) => DEFAULT_GROUPS.find((g) => g.code === code)?.permissions || [];

const buildUser = ({ id, role, groupCode, permissions, department = 'Công Nghệ Thông Tin', fullName }) => ({
    id,
    code: `${groupCode}_${id}`,
    fullName: fullName || `${groupCode} User`,
    email: `${groupCode.toLowerCase()}_${id}@tdmu.edu.vn`,
    role,
    isActive: true,
    department,
    permissionVersion: 1,
    councilMembers: [],
    permissionGroups: groupCode
        ? [
            {
                permissionGroup: {
                    id: id * 10,
                    code: groupCode,
                    name: groupCode,
                    permissions: (permissions || []).map((code) => ({ permission: { code } })),
                },
            },
        ]
        : [],
});

const SECRETARY_USER = buildUser({
    id: 101,
    role: 'LECTURER',
    groupCode: 'THU_KY',
    permissions: groupPerms('THU_KY'),
    fullName: 'Nguyễn Thị Thư Ký',
});

const DIRECTOR_USER = buildUser({
    id: 102,
    role: 'LECTURER',
    groupCode: 'GIAM_DOC_CHUONG_TRINH',
    permissions: groupPerms('GIAM_DOC_CHUONG_TRINH'),
    department: 'bộ môn công nghệ thông tin',
    fullName: 'TS. Trần Giám Đốc',
});

const DIRECTOR_NO_DEPT = buildUser({
    id: 103,
    role: 'LECTURER',
    groupCode: 'GIAM_DOC_CHUONG_TRINH',
    permissions: groupPerms('GIAM_DOC_CHUONG_TRINH'),
    department: '',
    fullName: 'TS. Không Ngành',
});

const LECTURER_USER = buildUser({
    id: 104,
    role: 'LECTURER',
    groupCode: 'GIANG_VIEN',
    permissions: groupPerms('GIANG_VIEN'),
    fullName: 'ThS. Giảng Viên Thường',
});

const STUDENT_USER = buildUser({
    id: 105,
    role: 'STUDENT',
    groupCode: 'SYSTEM_STUDENT_BASE',
    permissions: groupPerms('SYSTEM_STUDENT_BASE'),
    fullName: 'Lê Sinh Viên',
});

const USERS_BY_ID = {
    [SECRETARY_USER.id]: SECRETARY_USER,
    [DIRECTOR_USER.id]: DIRECTOR_USER,
    [DIRECTOR_NO_DEPT.id]: DIRECTOR_NO_DEPT,
    [LECTURER_USER.id]: LECTURER_USER,
    [STUDENT_USER.id]: STUDENT_USER,
};

describe('Integration - Secretary Queue & Department Handoff', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(USERS_BY_ID[where?.id] || null));
        prisma.academicDelegation.findMany.mockResolvedValue([]);
        prisma.councilMember.findMany.mockResolvedValue([]);
    });

    describe('GET /api/dashboard/secretary-queue', () => {
        it('returns 200 with full kpis, missingScanDecisions, and recentHandoffs for THU_KY', async () => {
            prisma.semester.findFirst.mockResolvedValue({
                id: 12,
                code: 'HK1-2627',
                name: 'Học kỳ 1 2026-2027',
                status: 'ONGOING',
            });
            prisma.topicRegistration.count
                .mockResolvedValueOnce(7) // bm02ReadyForDecisionCount
                .mockResolvedValueOnce(15); // eligibleDefenseCount
            prisma.topicAssignmentDecision.count.mockResolvedValue(1);
            prisma.administrativeDecision.count.mockResolvedValue(2);
            prisma.topicAssignmentDecision.findMany.mockResolvedValue([
                {
                    id: 50,
                    decisionNumber: '012/QĐ-GĐT-2026',
                    decisionDate: new Date('2026-10-01T00:00:00.000Z'),
                    decisionPublishedAt: new Date('2026-10-02T08:00:00.000Z'),
                    createdAt: new Date('2026-10-02T08:00:00.000Z'),
                },
            ]);
            prisma.administrativeDecision.findMany.mockResolvedValue([
                {
                    id: 60,
                    decisionNumber: '015/QĐ-VCN-2026',
                    title: 'Về việc thành lập Hội đồng bảo vệ đợt 1',
                    decisionType: 'COUNCIL_ESTABLISHMENT',
                    signedDate: new Date('2026-10-05T00:00:00.000Z'),
                    createdAt: new Date('2026-10-05T08:00:00.000Z'),
                },
            ]);
            prisma.administrativeDecision.findFirst.mockResolvedValue(null);
            prisma.projectArchive.count.mockResolvedValue(4);
            prisma.individualDeadlineExtension.count.mockResolvedValue(3);
            prisma.defenseAbsenceRequest.count.mockResolvedValue(2);
            prisma.auditLog.findMany.mockResolvedValue([
                {
                    id: 901,
                    action: 'DEPARTMENT_HANDOFF_TO_SECRETARY',
                    entityType: 'Semester',
                    entityId: '12',
                    details: {
                        department: 'Công Nghệ Thông Tin',
                        milestone: 'TOPIC_ASSIGNMENT',
                        readyCount: 7,
                        note: 'Đã kiểm tra đủ chữ ký BM02',
                        directorName: 'TS. Trần Giám Đốc',
                    },
                    createdAt: new Date('2026-10-06T09:00:00.000Z'),
                    user: { id: 102, fullName: 'TS. Trần Giám Đốc', department: 'Công Nghệ Thông Tin' },
                },
            ]);

            const res = await request(app)
                .get('/api/dashboard/secretary-queue')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`);

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.semester).toEqual({
                id: 12,
                code: 'HK1-2627',
                name: 'Học kỳ 1 2026-2027',
                status: 'ONGOING',
            });
            expect(res.body.data.kpis).toEqual({
                bm02ReadyForDecisionCount: 7,
                decisionsMissingScanCount: 3,
                eligibleDefensePendingDecisionCount: 15,
                hasDefenseEligibilityDecision: false,
                archivesPendingSecretaryCount: 4,
                pendingExtensionsCount: 3,
                pendingAbsencesCount: 2,
            });
            expect(res.body.data.missingScanDecisions).toHaveLength(2);
            expect(res.body.data.missingScanDecisions[0]).toMatchObject({
                kind: 'ADMINISTRATIVE',
                id: 60,
                decisionNumber: '015/QĐ-VCN-2026',
                decisionType: 'COUNCIL_ESTABLISHMENT',
            });
            expect(res.body.data.missingScanDecisions[1]).toMatchObject({
                kind: 'TOPIC_ASSIGNMENT',
                id: 50,
                decisionNumber: '012/QĐ-GĐT-2026',
                decisionType: 'TOPIC_ASSIGNMENT',
            });
            expect(res.body.data.recentHandoffs).toHaveLength(1);
            expect(res.body.data.recentHandoffs[0]).toMatchObject({
                id: 901,
                department: 'Công Nghệ Thông Tin',
                milestone: 'TOPIC_ASSIGNMENT',
                readyCount: 7,
                note: 'Đã kiểm tra đủ chữ ký BM02',
                directorName: 'TS. Trần Giám Đốc',
            });
        });

        it('returns eligibleDefensePendingDecisionCount = 0 when DEFENSE_ELIGIBILITY decision is already ISSUED', async () => {
            prisma.semester.findUnique.mockResolvedValue({
                id: 12,
                code: 'HK1-2627',
                name: 'Học kỳ 1 2026-2027',
                status: 'DEFENSE',
            });
            prisma.topicRegistration.count
                .mockResolvedValueOnce(0)
                .mockResolvedValueOnce(20);
            prisma.topicAssignmentDecision.count.mockResolvedValue(0);
            prisma.administrativeDecision.count.mockResolvedValue(0);
            prisma.topicAssignmentDecision.findMany.mockResolvedValue([]);
            prisma.administrativeDecision.findMany.mockResolvedValue([]);
            prisma.administrativeDecision.findFirst.mockResolvedValue({ id: 77 });
            prisma.projectArchive.count.mockResolvedValue(0);
            prisma.individualDeadlineExtension.count.mockResolvedValue(0);
            prisma.defenseAbsenceRequest.count.mockResolvedValue(0);
            prisma.auditLog.findMany.mockResolvedValue([]);

            const res = await request(app)
                .get('/api/dashboard/secretary-queue?semesterId=12')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`);

            expect(res.status).toBe(200);
            expect(res.body.data.kpis.hasDefenseEligibilityDecision).toBe(true);
            expect(res.body.data.kpis.eligibleDefensePendingDecisionCount).toBe(0);
        });

        it('returns 403 for STUDENT and regular GVHD', async () => {
            const studentRes = await request(app)
                .get('/api/dashboard/secretary-queue')
                .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`);
            expect(studentRes.status).toBe(403);

            const lecturerRes = await request(app)
                .get('/api/dashboard/secretary-queue')
                .set('Authorization', `Bearer ${makeToken(LECTURER_USER)}`);
            expect(lecturerRes.status).toBe(403);
        });
    });

    describe('POST /api/dashboard/department-handoff', () => {
        it('returns 201 for GIAM_DOC_CHUONG_TRINH, writes AuditLog, and notifies THU_KY users', async () => {
            prisma.semester.findUnique.mockResolvedValue({
                id: 12,
                code: 'HK1-2627',
                name: 'Học kỳ 1 2026-2027',
                status: 'ONGOING',
            });
            prisma.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 1,
                    student: { department: 'Công Nghệ Thông Tin', studentProfile: { major: 'Công Nghệ Thông Tin' } },
                    topic: { mentor: { department: 'Công Nghệ Thông Tin' }, proposedBy: null },
                },
                {
                    id: 2,
                    student: { department: 'Công Nghệ Thông Tin', studentProfile: { major: 'Kỹ thuật Phần mềm' } },
                    topic: { mentor: { department: 'Bộ môn Công Nghệ Thông Tin' }, proposedBy: null },
                },
                {
                    id: 3,
                    student: { department: 'Hệ thống Thông tin', studentProfile: { major: 'Hệ thống Thông tin' } },
                    topic: { mentor: { department: 'Hệ thống Thông tin' }, proposedBy: null },
                },
            ]);
            prisma.auditLog.create.mockResolvedValue({ id: 500 });
            prisma.user.findMany.mockResolvedValue([
                { id: 101 },
                { id: 109 },
            ]);
            prisma.notification.createMany.mockResolvedValue({ count: 2 });

            const res = await request(app)
                .post('/api/dashboard/department-handoff')
                .set('Authorization', `Bearer ${makeToken(DIRECTOR_USER)}`)
                .send({
                    semesterId: 12,
                    milestone: 'TOPIC_ASSIGNMENT',
                    note: '  Đã rà soát xong 2 SV ngành CNTT  ',
                });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.data).toMatchObject({
                semesterId: 12,
                department: 'Công Nghệ Thông Tin',
                milestone: 'TOPIC_ASSIGNMENT',
                readyCount: 2,
                notifiedSecretariesCount: 2,
                note: 'Đã rà soát xong 2 SV ngành CNTT',
            });
            expect(res.body.data.createdAt).toBeDefined();

            expect(prisma.auditLog.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        userId: DIRECTOR_USER.id,
                        action: 'DEPARTMENT_HANDOFF_TO_SECRETARY',
                        entityType: 'Semester',
                        entityId: '12',
                        details: expect.objectContaining({
                            department: 'Công Nghệ Thông Tin',
                            milestone: 'TOPIC_ASSIGNMENT',
                            readyCount: 2,
                            note: 'Đã rà soát xong 2 SV ngành CNTT',
                            directorName: 'TS. Trần Giám Đốc',
                        }),
                    }),
                }),
            );

            expect(prisma.notification.createMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.arrayContaining([
                        expect.objectContaining({
                            userId: 101,
                            title: '[Ngành Công Nghệ Thông Tin] Giám đốc chương trình đã chốt danh sách giao đề tài (BM02)',
                            referenceUrl: '/admin/project-periods/12',
                        }),
                        expect.objectContaining({
                            userId: 109,
                            referenceUrl: '/admin/project-periods/12',
                        }),
                    ]),
                }),
            );
        });

        it('returns 403 for THU_KY and STUDENT', async () => {
            const secretaryRes = await request(app)
                .post('/api/dashboard/department-handoff')
                .set('Authorization', `Bearer ${makeToken(SECRETARY_USER)}`)
                .send({ semesterId: 12, milestone: 'TOPIC_ASSIGNMENT' });
            expect(secretaryRes.status).toBe(403);

            const studentRes = await request(app)
                .post('/api/dashboard/department-handoff')
                .set('Authorization', `Bearer ${makeToken(STUDENT_USER)}`)
                .send({ semesterId: 12, milestone: 'TOPIC_ASSIGNMENT' });
            expect(studentRes.status).toBe(403);
        });

        it('returns 400 for invalid milestone or missing department on director', async () => {
            const badMilestoneRes = await request(app)
                .post('/api/dashboard/department-handoff')
                .set('Authorization', `Bearer ${makeToken(DIRECTOR_USER)}`)
                .send({ semesterId: 12, milestone: 'INVALID_MILESTONE' });
            expect(badMilestoneRes.status).toBe(400);

            const noDeptRes = await request(app)
                .post('/api/dashboard/department-handoff')
                .set('Authorization', `Bearer ${makeToken(DIRECTOR_NO_DEPT)}`)
                .send({ semesterId: 12, milestone: 'DEFENSE_ELIGIBILITY' });
            expect(noDeptRes.status).toBe(400);
        });

        it('returns 404 when semester does not exist', async () => {
            prisma.semester.findUnique.mockResolvedValue(null);

            const res = await request(app)
                .post('/api/dashboard/department-handoff')
                .set('Authorization', `Bearer ${makeToken(DIRECTOR_USER)}`)
                .send({ semesterId: 9999, milestone: 'DEFENSE_ELIGIBILITY' });
            expect(res.status).toBe(404);
        });
    });
});

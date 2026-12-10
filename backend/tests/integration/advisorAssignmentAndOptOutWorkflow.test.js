const request = require('supertest');
const XLSX = require('xlsx');

const mockSemester = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
};

const mockUser = {
    findUnique: jest.fn(),
    findMany: jest.fn(),
};

const mockTopic = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};

const mockTopicRegistration = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
};

const mockStudentProjectEnrollment = {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    updateMany: jest.fn(),
};

const mockLecturerProjectAssignment = {
    findFirst: jest.fn(),
    findMany: jest.fn(),
};

const mockStudentAdvisorAssignment = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    upsert: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};

const mockSemesterOptOutRequest = {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    groupBy: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
};

const mockPeriodWorkflowPolicyVersion = {
    findMany: jest.fn(),
    findFirst: jest.fn(),
};

const mockProjectCatalog = {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
};

const mockPrisma = {
    semester: mockSemester,
    user: mockUser,
    topic: mockTopic,
    topicRegistration: mockTopicRegistration,
    studentProjectEnrollment: mockStudentProjectEnrollment,
    lecturerProjectAssignment: mockLecturerProjectAssignment,
    studentAdvisorAssignment: mockStudentAdvisorAssignment,
    semesterOptOutRequest: mockSemesterOptOutRequest,
    periodWorkflowPolicyVersion: mockPeriodWorkflowPolicyVersion,
    projectCatalog: mockProjectCatalog,
    auditLog: { create: jest.fn().mockResolvedValue({ id: 1 }) },
    notification: { create: jest.fn().mockResolvedValue({ id: 1 }), createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    academicDelegation: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(async (cb) => cb(mockPrisma)),
};

jest.mock('../../src/config/database', () => mockPrisma);

jest.mock('../../src/services/notificationService', () => ({
    safeNotify: jest.fn().mockResolvedValue({ ok: true }),
    safeNotifyMany: jest.fn().mockResolvedValue({ ok: true }),
}));

jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue({ id: 1 }),
}));

jest.mock('../../src/utils/studentAccountRestriction', () => ({
    hasCompletedGraduationProject: jest.fn().mockResolvedValue(false),
    STUDENT_RESTRICTION_MESSAGE: 'Restricted',
}));

jest.mock('jsonwebtoken', () => ({
    verify: jest.fn((token) => {
        const prefix = 'mock-token-';
        if (typeof token === 'string' && token.startsWith(prefix)) {
            const id = parseInt(token.slice(prefix.length), 10);
            return { userId: id, permissionVersion: 1 };
        }
        throw new Error('Invalid token');
    }),
    sign: jest.fn((payload) => `mock-token-${payload.userId || payload.id}`),
}));

const app = require('../../src/app');
const { PERMISSIONS } = require('../../src/constants/permissions');
const { computeAssignedTopicDeadline } = require('../../src/services/advisorAssignmentService');
const { runPendingRegistrationAutoRejectJob } = require('../../src/jobs/pendingRegistrationReminderJob');

const signToken = (user) => `mock-token-${user.id}`;

const adminUser = {
    id: 1,
    email: 'admin@tdmu.edu.vn',
    fullName: 'Quản trị Viện',
    code: 'ADMIN01',
    role: 'ADMIN',
    isActive: true,
    permissionVersion: 1,
    permissionGroups: [
        {
            permissionGroup: {
                permissions: [
                    { permission: { code: PERMISSIONS.MENTOR_ASSIGN } },
                    { permission: { code: PERMISSIONS.ENROLLMENT_MANAGE } },
                    { permission: { code: PERMISSIONS.VIEW_PROJECT_ENROLLMENTS } },
                ],
            },
        },
    ],
};

const studentUser = {
    id: 11,
    email: 'sv11@student.tdmu.edu.vn',
    fullName: 'Nguyễn Văn A',
    code: 'SV011',
    role: 'STUDENT',
    isActive: true,
    permissionVersion: 1,
    permissionGroups: [
        {
            permissionGroup: {
                permissions: [
                    { permission: { code: PERMISSIONS.VIEW_MY_REGISTRATION } },
                    { permission: { code: PERMISSIONS.REGISTER_TOPIC } },
                ],
            },
        },
    ],
};

const otherStudentUser = {
    ...studentUser,
    id: 12,
    email: 'sv12@student.tdmu.edu.vn',
    fullName: 'Trần Thị B',
    code: 'SV012',
};

const lecturerUser = {
    id: 50,
    email: 'gv50@tdmu.edu.vn',
    fullName: 'TS. Lê Văn C',
    code: 'GV050',
    role: 'LECTURER',
    isActive: true,
    permissionVersion: 1,
    permissionGroups: [
        {
            permissionGroup: {
                permissions: [
                    { permission: { code: PERMISSIONS.MENTOR_REQUEST_REVIEW } },
                    { permission: { code: PERMISSIONS.TOPIC_REVIEW } },
                ],
            },
        },
    ],
};

const usersById = new Map([
    [1, adminUser],
    [11, studentUser],
    [12, otherStudentUser],
    [50, lecturerUser],
]);

describe('Advisor Assignment, 23:59 Day-5 Grace Window & Opt-Out Workflow', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockTopicRegistration.findMany.mockReset();
        mockStudentAdvisorAssignment.findMany.mockReset();
        mockLecturerProjectAssignment.findMany.mockReset();
        mockUser.findUnique.mockImplementation(async ({ where }) => usersById.get(where?.id) || null);
    });

    it('computes assigned advisor registration deadline as 23:59:59.999 UTC+7 on the 5th day after registrationDeadline', () => {
        // 2026-12-10 17:00:00+07:00 == 2026-12-10T10:00:00.000Z
        const deadline = computeAssignedTopicDeadline({
            registrationDeadline: '2026-12-10T10:00:00.000Z',
            assignedTopicRegistrationDays: 5,
        });

        // Expected: 2026-12-15 23:59:59.999+07:00 == 2026-12-15T16:59:59.999Z
        expect(deadline.toISOString()).toBe('2026-12-15T16:59:59.999Z');
    });

    it('allows student to submit opt-out request (ignoring client enrollmentId) and blocks when already APPROVED', async () => {
        const token = signToken(studentUser);
        mockSemester.findUnique.mockResolvedValue({ id: 5, name: 'HK1 2026-2027', status: 'ONGOING' });
        mockStudentProjectEnrollment.findFirst.mockResolvedValue({ id: 777, projectCatalogId: 10 });
        mockTopicRegistration.findUnique.mockResolvedValue({ id: 9, status: 'PENDING' });
        mockSemesterOptOutRequest.findFirst.mockResolvedValue(null);
        mockSemesterOptOutRequest.create.mockImplementation(async ({ data }) => ({
            id: 301,
            ...data,
            semester: { id: 5, code: 'DATN-HK1', name: 'HK1 2026-2027' },
        }));

        const res = await request(app)
            .post('/api/semester-opt-outs')
            .set('Authorization', `Bearer ${token}`)
            .send({
                semesterId: 5,
                enrollmentId: 999999, // Forged IDOR attempt
                reason: 'Em xin phép tạm hoãn sang học kỳ sau vì chưa đủ điều kiện.',
            });

        expect(res.status).toBe(201);
        expect(mockSemesterOptOutRequest.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    studentId: 11,
                    enrollmentId: 777,
                }),
            }),
        );

        // Now block if student already has APPROVED registration
        mockTopicRegistration.findUnique.mockResolvedValue({ id: 9, status: 'APPROVED' });
        const blockedRes = await request(app)
            .post('/api/semester-opt-outs')
            .set('Authorization', `Bearer ${token}`)
            .send({
                semesterId: 5,
                reason: 'Thử gửi sau khi đã được duyệt đề tài.',
            });

        expect(blockedRes.status).toBe(400);
        expect(blockedRes.body.code).toBe('TOPIC_ALREADY_APPROVED');
    });

    it('blocks withdrawing another student opt-out request and cancels enrollment/assignment on APPROVE', async () => {
        const otherToken = signToken(otherStudentUser);
        mockSemesterOptOutRequest.findUnique.mockResolvedValue({
            id: 301,
            studentId: 11,
            semesterId: 5,
            status: 'PENDING',
        });

        const idorWithdraw = await request(app)
            .patch('/api/semester-opt-outs/301/withdraw')
            .set('Authorization', `Bearer ${otherToken}`);
        expect(idorWithdraw.status).toBe(404);

        // Admin approves request 301
        const adminToken = signToken(adminUser);
        mockSemesterOptOutRequest.findUnique.mockResolvedValue({
            id: 301,
            studentId: 11,
            semesterId: 5,
            status: 'PENDING',
            semester: { id: 5, name: 'HK1 2026-2027' },
            student: { id: 11, fullName: 'Nguyễn Văn A', code: 'SV011' },
        });
        mockTopicRegistration.findUnique.mockResolvedValue({ id: 88, status: 'PENDING' });
        mockSemesterOptOutRequest.updateMany.mockResolvedValue({ count: 1 });
        mockStudentProjectEnrollment.updateMany.mockResolvedValue({ count: 1 });
        mockStudentAdvisorAssignment.updateMany.mockResolvedValue({ count: 1 });
        mockTopicRegistration.update.mockResolvedValue({ id: 88, status: 'WITHDRAWN' });
        mockTopic.updateMany.mockResolvedValue({ count: 0 });

        const approveRes = await request(app)
            .patch('/api/semester-opt-outs/301/review')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ action: 'APPROVE' });

        expect(approveRes.status).toBe(200);
        expect(mockStudentProjectEnrollment.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { studentId: 11, semesterId: 5, status: 'ACTIVE' },
                data: { status: 'CANCELLED' },
            }),
        );
        expect(mockStudentAdvisorAssignment.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                data: { status: 'CANCELLED' },
            }),
        );
        expect(mockTopicRegistration.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 88 },
                data: expect.objectContaining({ status: 'WITHDRAWN' }),
            }),
        );
    });

    it('escapes formula injection characters in opt-out Excel export', async () => {
        const adminToken = signToken(adminUser);
        mockSemester.findUnique.mockResolvedValue({ id: 5, code: 'DATN-HK1', name: 'HK1 2026-2027' });
        mockSemesterOptOutRequest.findMany.mockResolvedValue([
            {
                id: 302,
                reason: '=HYPERLINK("http://evil.example","Click")',
                reviewNote: '+1+1',
                status: 'PENDING',
                createdAt: new Date(),
                student: { code: 'SV011', fullName: '@Attacker', studentProfile: { className: 'D22' } },
                reviewedBy: null,
            },
        ]);

        const res = await request(app)
            .get('/api/semester-opt-outs/semester/5/export-excel?type=opt_out')
            .set('Authorization', `Bearer ${adminToken}`)
            .buffer(true)
            .parse((r, cb) => {
                const chunks = [];
                r.on('data', (c) => chunks.push(c));
                r.on('end', () => cb(null, Buffer.concat(chunks)));
            });

        expect(res.status).toBe(200);
        const wb = XLSX.read(res.body, { type: 'buffer' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
        expect(rows[0]['Lý do không tham gia']).toBe('\'=HYPERLINK("http://evil.example","Click")');
        expect(rows[0]['Họ và tên']).toBe('\'@Attacker');
        expect(rows[0]['Ghi chú xử lý']).toBe('\'+1+1');
    });

    it('generates balanced advisor suggestions and commits assignments with quota verification', async () => {
        const adminToken = signToken(adminUser);
        const now = Date.now();
        const pastRegDeadline = new Date(now - 24 * 60 * 60 * 1000);
        const semesterEnd = new Date(now + 90 * 24 * 60 * 60 * 1000);

        mockSemester.findUnique.mockResolvedValue({
            id: 5,
            code: 'DATN-HK1',
            name: 'HK1 2026-2027',
            startDate: new Date(now - 20 * 24 * 60 * 60 * 1000),
            endDate: semesterEnd,
            registrationDeadline: pastRegDeadline,
            registrationOpen: true,
            assignedTopicRegistrationDays: 5,
            status: 'ONGOING',
        });

        mockStudentProjectEnrollment.findMany.mockResolvedValue([
            {
                id: 1,
                studentId: 11,
                projectCatalogId: 10,
                student: { id: 11, fullName: 'Nguyễn Văn A', code: 'SV011', studentProfile: { className: 'D22', major: 'CNTT' } },
                projectCatalog: { id: 10, code: 'DATN', name: 'Đồ án tốt nghiệp' },
            },
            {
                id: 2,
                studentId: 12,
                projectCatalogId: 10,
                student: { id: 12, fullName: 'Trần Thị B', code: 'SV012', studentProfile: { className: 'D22', major: 'CNTT' } },
                projectCatalog: { id: 10, code: 'DATN', name: 'Đồ án tốt nghiệp' },
            },
        ]);
        mockTopicRegistration.findMany.mockResolvedValue([]);
        mockStudentAdvisorAssignment.findMany.mockResolvedValue([]);
        mockSemesterOptOutRequest.findMany.mockResolvedValue([]);
        mockLecturerProjectAssignment.findMany.mockResolvedValue([
            {
                lecturerId: 50,
                plannedQuota: 10,
                projectCatalogId: 10,
                lecturer: { id: 50, fullName: 'TS. Lê Văn C', code: 'GV050', academicTitle: 'TIEN_SI' },
                projectCatalog: { id: 10, code: 'DATN', name: 'Đồ án tốt nghiệp' },
            },
            {
                lecturerId: 51,
                plannedQuota: 10,
                projectCatalogId: 10,
                lecturer: { id: 51, fullName: 'ThS. Phạm Văn D', code: 'GV051', academicTitle: 'THAC_SI' },
                projectCatalog: { id: 10, code: 'DATN', name: 'Đồ án tốt nghiệp' },
            },
        ]);
        mockTopicRegistration.findMany.mockReset();
        // Lecturer 50 has 2 students, Lecturer 51 has 0 students
        mockTopicRegistration.findMany
            .mockResolvedValueOnce([]) // dashboard activeRegistrations
            .mockResolvedValueOnce([{ studentId: 101 }, { studentId: 102 }]) // countActiveOccupied for 50
            .mockResolvedValueOnce([]) // workload regs for 50
            .mockResolvedValueOnce([]) // countActiveOccupied for 51
            .mockResolvedValueOnce([]); // workload regs for 51

        const suggestRes = await request(app)
            .post('/api/advisor-assignments/semester/5/suggest')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});

        expect(suggestRes.status).toBe(200);
        expect(suggestRes.body.data.suggestions).toHaveLength(2);
        // First student should go to Lecturer 51 (0 load < 2 load)
        expect(suggestRes.body.data.suggestions[0].mentorId).toBe(51);

        // Now test commitAdvisorAssignments
        mockTopicRegistration.findMany.mockReset();
        mockTopicRegistration.findMany.mockResolvedValue([]);
        mockUser.findMany.mockResolvedValue([{ id: 50, fullName: 'TS. Lê Văn C', code: 'GV050' }]);
        mockLecturerProjectAssignment.findMany.mockResolvedValue([{ lecturerId: 50, plannedQuota: 10 }]);
        mockStudentAdvisorAssignment.upsert.mockResolvedValue({
            id: 901,
            semesterId: 5,
            studentId: 11,
            mentorId: 50,
            status: 'ASSIGNED',
            registrationDeadline: new Date(now + 4 * 24 * 60 * 60 * 1000),
            student: { id: 11, fullName: 'Nguyễn Văn A', code: 'SV011' },
            mentor: { id: 50, fullName: 'TS. Lê Văn C', code: 'GV050' },
        });

        const assignRes = await request(app)
            .post('/api/advisor-assignments/semester/5/assign')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                assignments: [{ studentId: 11, mentorId: 50 }],
            });

        expect(assignRes.status).toBe(200);
        expect(mockStudentAdvisorAssignment.upsert).toHaveBeenCalledTimes(1);
    });

    it('allows assigned student to register topic of assigned mentor within 5-day grace window and blocks wrong mentor', async () => {
        const stuToken = signToken(studentUser);
        const now = Date.now();
        const graceDeadline = new Date(now + 3 * 24 * 60 * 60 * 1000);

        mockSemester.findUnique.mockResolvedValue({
            id: 5,
            name: 'HK1 2026-2027',
            status: 'ONGOING',
            startDate: new Date(now - 20 * 24 * 60 * 60 * 1000),
            endDate: new Date(now + 90 * 24 * 60 * 60 * 1000),
            registrationDeadline: new Date(now - 2 * 60 * 60 * 1000), // Closed 2 hours ago
            registrationOpen: true,
            assignedTopicRegistrationDays: 5,
        });
        mockStudentProjectEnrollment.findFirst.mockResolvedValue({ id: 777 });
        mockStudentAdvisorAssignment.findUnique.mockResolvedValue({
            id: 901,
            studentId: 11,
            semesterId: 5,
            mentorId: 50,
            status: 'ASSIGNED',
            registrationDeadline: graceDeadline,
            mentor: { id: 50, fullName: 'TS. Lê Văn C', code: 'GV050' },
        });
        mockPeriodWorkflowPolicyVersion.findMany.mockResolvedValue([{ id: 42, version: 1, isActive: true }]);
        mockTopicRegistration.findUnique.mockResolvedValue(null);

        // 1. Selecting topic of DIFFERENT mentor (51 != 50) -> 400 ASSIGNED_MENTOR_MISMATCH
        mockTopic.findUnique.mockResolvedValue({
            id: 201,
            title: 'Đề tài GV khác',
            status: 'APPROVED',
            semesterId: 5,
            mentorId: 51,
            projectCatalogId: 10,
            mentor: { id: 51, academicTitle: 'THAC_SI' },
            projectCatalog: { id: 10, name: 'DATN' },
            _count: { registrations: 0 },
        });

        const mismatchRes = await request(app)
            .post('/api/registrations')
            .set('Authorization', `Bearer ${stuToken}`)
            .send({ topicId: 201, semesterId: 5 });

        expect(mismatchRes.status).toBe(400);
        expect(mismatchRes.body.code).toBe('ASSIGNED_MENTOR_MISMATCH');

        // 2. Selecting topic of ASSIGNED mentor (50) even when mentor already has 9 other students + this student = 10/10
        mockTopic.findUnique.mockResolvedValue({
            id: 202,
            title: 'Đề tài GV được phân công',
            status: 'APPROVED',
            semesterId: 5,
            mentorId: 50,
            projectCatalogId: 10,
            mentor: { id: 50, academicTitle: 'TIEN_SI' },
            projectCatalog: { id: 10, name: 'DATN' },
            _count: { registrations: 0 },
        });
        mockLecturerProjectAssignment.findFirst.mockResolvedValue({ lecturerId: 50, semesterId: 5, plannedQuota: 10, status: 'ACTIVE' });
        mockTopicRegistration.findMany.mockResolvedValue(
            Array.from({ length: 9 }, (_, i) => ({
                id: 500 + i,
                studentId: 300 + i,
                semesterId: 5,
                assignmentStatus: 'ACTIVE',
                effectiveAt: new Date(now - 5 * 24 * 60 * 60 * 1000),
                topic: {
                    id: 600 + i,
                    mentorId: 50,
                    semester: {
                        id: 5,
                        name: 'HK1 2026-2027',
                        startDate: new Date(now - 20 * 24 * 60 * 60 * 1000),
                        endDate: new Date(now + 90 * 24 * 60 * 60 * 1000),
                    },
                },
            })),
        );
        mockStudentAdvisorAssignment.findMany.mockResolvedValue([
            {
                id: 901,
                studentId: 11,
                semesterId: 5,
                mentorId: 50,
                status: 'ASSIGNED',
                assignedAt: new Date(now - 60 * 60 * 1000),
                semester: {
                    id: 5,
                    name: 'HK1 2026-2027',
                    startDate: new Date(now - 20 * 24 * 60 * 60 * 1000),
                    endDate: new Date(now + 90 * 24 * 60 * 60 * 1000),
                },
            },
        ]);
        mockTopicRegistration.create.mockResolvedValue({
            id: 999,
            topicId: 202,
            studentId: 11,
            semesterId: 5,
            status: 'PENDING',
            topic: { title: 'Đề tài GV được phân công', mentor: { fullName: 'TS. Lê Văn C' }, projectCatalog: { id: 10, name: 'DATN' } },
        });
        mockTopic.updateMany.mockResolvedValue({ count: 0 });
        mockStudentAdvisorAssignment.updateMany.mockResolvedValue({ count: 1 });

        const okRes = await request(app)
            .post('/api/registrations')
            .set('Authorization', `Bearer ${stuToken}`)
            .send({ topicId: 202, semesterId: 5 });

        expect(okRes.status).toBe(201);
        expect(mockStudentAdvisorAssignment.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { studentId: 11, semesterId: 5, status: 'ASSIGNED' },
                data: { status: 'TOPIC_REGISTERED' },
            }),
        );
    });

    it('does not auto-reject PENDING registration within 5-day grace window, and expires after grace deadline', async () => {
        const now = Date.now();
        const futureGrace = new Date(now + 2 * 24 * 60 * 60 * 1000);
        const expiredGrace = new Date(now - 60 * 60 * 1000);

        mockTopicRegistration.findMany.mockResolvedValue([
            {
                id: 701,
                studentId: 11,
                semesterId: 5,
                status: 'PENDING',
                student: { id: 11, fullName: 'SV Còn Hạn', code: 'SV011' },
                topic: {
                    title: 'Đề tài còn hạn 5 ngày',
                    mentorId: 50,
                    semester: { name: 'HK1', registrationDeadline: new Date(now - 2 * 24 * 60 * 60 * 1000) },
                },
            },
            {
                id: 702,
                studentId: 12,
                semesterId: 5,
                status: 'PENDING',
                student: { id: 12, fullName: 'SV Quá Hạn', code: 'SV012' },
                topic: {
                    title: 'Đề tài quá hạn 5 ngày',
                    mentorId: 50,
                    semester: { name: 'HK1', registrationDeadline: new Date(now - 6 * 24 * 60 * 60 * 1000) },
                },
            },
        ]);

        mockStudentAdvisorAssignment.findMany.mockResolvedValue([
            { id: 901, studentId: 11, semesterId: 5, mentorId: 50, status: 'TOPIC_REGISTERED', registrationDeadline: futureGrace },
            { id: 902, studentId: 12, semesterId: 5, mentorId: 50, status: 'TOPIC_REGISTERED', registrationDeadline: expiredGrace },
        ]);
        mockTopicRegistration.updateMany.mockResolvedValue({ count: 1 });
        mockStudentAdvisorAssignment.updateMany.mockResolvedValue({ count: 1 });

        const summary = await runPendingRegistrationAutoRejectJob();

        expect(summary.rejected).toBe(1);
        expect(mockTopicRegistration.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 702, status: 'PENDING' },
                data: expect.objectContaining({ status: 'REJECTED' }),
            }),
        );
        expect(mockStudentAdvisorAssignment.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 902, status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] } },
                data: { status: 'EXPIRED' },
            }),
        );
    });
});

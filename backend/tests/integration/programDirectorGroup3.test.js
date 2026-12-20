process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-key';

const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/config/database', () => {
    const mockDb = {
        user: {
            findUnique: jest.fn(),
            findMany: jest.fn(),
            update: jest.fn(),
        },
        semester: {
            findFirst: jest.fn(),
            findUnique: jest.fn(),
        },
        lecturerProjectAssignment: {
            findMany: jest.fn(),
        },
        topicRegistration: {
            findMany: jest.fn(),
        },
        studentProjectEnrollment: {
            findMany: jest.fn(),
        },
        academicDelegation: {
            findMany: jest.fn(),
            findUnique: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
        },
        councilMember: {
            findMany: jest.fn().mockResolvedValue([]),
        },
        auditLog: {
            create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        notification: {
            create: jest.fn().mockResolvedValue({ id: 1 }),
        },
    };
    mockDb.$transaction = jest.fn(async (callback) => callback(mockDb));
    return mockDb;
});

jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../src/services/notificationService', () => ({
    safeNotify: jest.fn().mockResolvedValue(undefined),
}));

const prisma = require('../../src/config/database');
const app = require('../../src/app');
const { DEFAULT_GROUPS, grantablePermissionCodes } = require('../../src/constants/permissions');
const { clearAuthCache } = require('../../src/middlewares/auth');

const makeToken = (user) => jwt.sign(
    { userId: user.id, role: user.role, email: user.email, permissionVersion: user.permissionVersion || 1 },
    process.env.JWT_SECRET || 'test-secret-key',
    { expiresIn: '1h' },
);

const groupPerms = (code) => DEFAULT_GROUPS.find((g) => g.code === code)?.permissions || [];

const buildUser = ({ id, role, groupCode, permissions, department, fullName, code }) => ({
    id,
    code: code || `${groupCode || role}_${id}`,
    fullName: fullName || `${groupCode || role} User ${id}`,
    email: `${(groupCode || role).toLowerCase()}_${id}@tdmu.edu.vn`,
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
                    permissions: (permissions || []).map((permCode) => ({ permission: { code: permCode } })),
                },
            },
        ]
        : [],
});

const DIRECTOR_KHMT = buildUser({
    id: 401,
    role: 'LECTURER',
    groupCode: 'GIAM_DOC_CHUONG_TRINH',
    permissions: groupPerms('GIAM_DOC_CHUONG_TRINH'),
    department: 'Khoa học máy tính',
    fullName: 'TS. Nguyễn Văn Giám Đốc',
    code: 'GV_GDCT_KHMT',
});

const LECTURER_SAME_DEPT_VARIANT = buildUser({
    id: 402,
    role: 'LECTURER',
    groupCode: 'GIANG_VIEN_HUONG_DAN',
    permissions: groupPerms('GIANG_VIEN_HUONG_DAN'),
    department: 'Bộ môn Khoa học máy tính',
    fullName: 'ThS. Trần Thị Cùng Ngành',
    code: 'GV_KHMT_02',
});

const LECTURER_OTHER_DEPT = buildUser({
    id: 403,
    role: 'LECTURER',
    groupCode: 'GIANG_VIEN_HUONG_DAN',
    permissions: groupPerms('GIANG_VIEN_HUONG_DAN'),
    department: 'Kỹ thuật phần mềm',
    fullName: 'ThS. Lê Văn Khác Ngành',
    code: 'GV_KTPM_01',
});

const STUDENT_KHMT = buildUser({
    id: 404,
    role: 'STUDENT',
    groupCode: 'SYSTEM_STUDENT_BASE',
    permissions: groupPerms('SYSTEM_STUDENT_BASE'),
    department: 'Khoa học máy tính',
    fullName: 'Phạm Văn Sinh Viên',
    code: 'SV_KHMT_01',
});

const USERS_BY_ID = {
    [DIRECTOR_KHMT.id]: DIRECTOR_KHMT,
    [LECTURER_SAME_DEPT_VARIANT.id]: LECTURER_SAME_DEPT_VARIANT,
    [LECTURER_OTHER_DEPT.id]: LECTURER_OTHER_DEPT,
    [STUDENT_KHMT.id]: STUDENT_KHMT,
};

const EXPECTED_12_GRANTABLE_CODES = [
    'OUTLINE_REVIEW',
    'OUTLINE_APPROVE',
    'BM02_REVIEW',
    'BM02_DEPARTMENT_SIGN',
    'BM02A_FINAL_APPROVE',
    'BM03_STOP_REVIEW',
    'BM04_REJECTION_REVIEW',
    'SIGNATURE_APPEAL_REVIEW',
    'DEFENSE_SCORE_SUBMIT',
    'DEFENSE_RESULT_APPROVE',
    'RESULT_PUBLICATION_PUBLISH',
    'CLEARANCE_CERTIFICATE_SIGN',
];

describe('Integration - Program Director Group 3 (Radar & Extended Delegations)', () => {
    const directorToken = makeToken(DIRECTOR_KHMT);
    const studentToken = makeToken(STUDENT_KHMT);

    beforeEach(() => {
        jest.clearAllMocks();
        clearAuthCache();
        prisma.user.findUnique.mockImplementation(({ where }) => Promise.resolve(USERS_BY_ID[where?.id] || null));
        prisma.academicDelegation.findMany.mockResolvedValue([]);
        prisma.councilMember.findMany.mockResolvedValue([]);
        prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    });

    describe('GET /api/dashboard/program-director-radar', () => {
        const mockSemester = {
            id: 30,
            code: 'HK1-2627',
            name: 'Học kỳ 1 năm học 2026-2027',
            status: 'ONGOING',
        };

        const mockLecturers = [
            {
                id: 501,
                code: 'GV_KHMT_OVER',
                fullName: 'TS. GV Quá Tải',
                email: 'over@tdmu.edu.vn',
                department: 'Khoa học máy tính',
                academicTitle: 'Tiến sĩ',
            },
            {
                id: 502,
                code: 'GV_KHMT_NEAR',
                fullName: 'ThS. GV Gần Đầy',
                email: 'near@tdmu.edu.vn',
                department: 'Bộ môn Khoa học máy tính',
                academicTitle: 'Thạc sĩ',
            },
            {
                id: 503,
                code: 'GV_KHMT_AVAIL',
                fullName: 'ThS. GV Còn Trống',
                email: 'avail@tdmu.edu.vn',
                department: 'Khoa học máy tính',
                academicTitle: 'Thạc sĩ',
            },
            {
                id: 504,
                code: 'GV_KTPM_OTHER',
                fullName: 'TS. GV Khác Ngành',
                email: 'other@tdmu.edu.vn',
                department: 'Kỹ thuật phần mềm',
                academicTitle: 'Tiến sĩ',
            },
        ];

        const mockLecturerAssignments = [
            { lecturerId: 501, plannedQuota: 2 },
            { lecturerId: 502, plannedQuota: 5 },
            { lecturerId: 504, plannedQuota: 10 },
        ];

        const makeStudent = (id, code, fullName, department) => ({
            id,
            code,
            fullName,
            email: `${code.toLowerCase()}@student.tdmu.edu.vn`,
            department,
            studentProfile: {
                className: department.includes('máy tính') ? 'D22KHMT01' : 'D22KTPM01',
                major: department,
            },
        });

        const s601 = makeStudent(601, 'SV601', 'SV Rủi Ro BM01', 'Khoa học máy tính');
        const s602 = makeStudent(602, 'SV602', 'SV Dừng BM03', 'Khoa học máy tính');
        const s603 = makeStudent(603, 'SV603', 'SV Không Đề Nghị BM04', 'Khoa học máy tính');
        const s604 = makeStudent(604, 'SV604', 'SV Chờ Khóa BM04', 'Khoa học máy tính');
        const s605 = makeStudent(605, 'SV605', 'SV Đạt Bảo Vệ', 'Khoa học máy tính');
        const s606 = makeStudent(606, 'SV606', 'SV Hoàn Thành', 'Khoa học máy tính');
        const s607 = makeStudent(607, 'SV607', 'SV Khác Ngành BM01', 'Kỹ thuật phần mềm');
        const s608 = makeStudent(608, 'SV608', 'SV Chưa Có Đề Tài KHMT', 'Khoa học máy tính');
        const s609 = makeStudent(609, 'SV609', 'SV Chưa Có Đề Tài KTPM', 'Kỹ thuật phần mềm');

        const mockRegistrations = [
            // Mentor 501 (quota 2 -> 2 students => OVERLOADED; Reg 2 slowEvaluation)
            {
                id: 701,
                studentId: s601.id,
                status: 'BM01_NEEDS_REVISION',
                outlineReviewStatus: 'REVISION_REQUIRED',
                outlineFeedback: 'Cần bổ sung mục tiêu nghiên cứu',
                student: s601,
                topic: {
                    id: 801,
                    title: 'Đề tài AI 01',
                    mentorId: 501,
                    mentor: { id: 501, code: 'GV_KHMT_OVER', fullName: 'TS. GV Quá Tải', department: 'Khoa học máy tính' },
                    proposedBy: { id: 501, department: 'Khoa học máy tính' },
                },
                bm03Record: null,
                bm04Evaluation: null,
                instituteStopReviews: [],
            },
            {
                id: 702,
                studentId: s602.id,
                status: 'STOP_REVIEW_PENDING',
                outlineReviewStatus: 'PASSED',
                student: s602,
                topic: {
                    id: 802,
                    title: 'Đề tài AI 02',
                    mentorId: 501,
                    mentor: { id: 501, code: 'GV_KHMT_OVER', fullName: 'TS. GV Quá Tải', department: 'Khoa học máy tính' },
                    proposedBy: { id: 501, department: 'Khoa học máy tính' },
                },
                bm03Record: {
                    id: 901,
                    isClosedEarly: false,
                    finalConclusion: null,
                    advisorSignedAt: null,
                    midtermStageEvaluation: { decision: 'PROPOSE_STOP' },
                    finalStageEvaluation: null,
                },
                bm04Evaluation: null,
                instituteStopReviews: [{ id: 951, status: 'STOP_REVIEW_PENDING' }],
            },
            // Mentor 502 (quota 5 -> 4 students => NEAR_FULL; Reg 4 pending BM04 => slowEvaluation)
            {
                id: 703,
                studentId: s603.id,
                status: 'NOT_ELIGIBLE_FOR_DEFENSE',
                outlineReviewStatus: 'PASSED',
                student: s603,
                topic: {
                    id: 803,
                    title: 'Đề tài Data 03',
                    mentorId: 502,
                    mentor: { id: 502, code: 'GV_KHMT_NEAR', fullName: 'ThS. GV Gần Đầy', department: 'Bộ môn Khoa học máy tính' },
                    proposedBy: { id: 502, department: 'Bộ môn Khoa học máy tính' },
                },
                bm03Record: {
                    id: 902,
                    isClosedEarly: false,
                    finalConclusion: 'PASSED',
                    advisorSignedAt: new Date('2026-11-10T08:00:00.000Z'),
                    midtermStageEvaluation: { decision: 'CONTINUE' },
                    finalStageEvaluation: { decision: 'CONTINUE' },
                },
                bm04Evaluation: {
                    id: 961,
                    isLocked: true,
                    conclusion: 'NOT_AGREED',
                    defenseRecommendation: 'NOT_APPROVE_FOR_DEFENSE',
                    status: 'NOT_ELIGIBLE_FOR_DEFENSE',
                },
                instituteStopReviews: [],
            },
            {
                id: 704,
                studentId: s604.id,
                status: 'BM04_REVIEW',
                outlineReviewStatus: 'PASSED',
                student: s604,
                topic: {
                    id: 804,
                    title: 'Đề tài Data 04',
                    mentorId: 502,
                    mentor: { id: 502, code: 'GV_KHMT_NEAR', fullName: 'ThS. GV Gần Đầy', department: 'Bộ môn Khoa học máy tính' },
                    proposedBy: { id: 502, department: 'Bộ môn Khoa học máy tính' },
                },
                bm03Record: {
                    id: 903,
                    isClosedEarly: false,
                    finalConclusion: 'PASSED',
                    advisorSignedAt: new Date('2026-11-12T08:00:00.000Z'),
                    midtermStageEvaluation: { decision: 'CONTINUE' },
                    finalStageEvaluation: { decision: 'CONTINUE' },
                },
                bm04Evaluation: {
                    id: 962,
                    isLocked: false,
                    conclusion: null,
                    defenseRecommendation: null,
                    status: 'DRAFT',
                },
                instituteStopReviews: [],
            },
            {
                id: 705,
                studentId: s605.id,
                status: 'DEFENSE_PASSED',
                outlineReviewStatus: 'PASSED',
                student: s605,
                topic: {
                    id: 805,
                    title: 'Đề tài Data 05',
                    mentorId: 502,
                    mentor: { id: 502, code: 'GV_KHMT_NEAR', fullName: 'ThS. GV Gần Đầy', department: 'Bộ môn Khoa học máy tính' },
                    proposedBy: { id: 502, department: 'Bộ môn Khoa học máy tính' },
                },
                bm03Record: {
                    id: 904,
                    isClosedEarly: false,
                    finalConclusion: 'PASSED',
                    advisorSignedAt: new Date('2026-11-12T08:00:00.000Z'),
                    midtermStageEvaluation: { decision: 'CONTINUE' },
                    finalStageEvaluation: { decision: 'CONTINUE' },
                },
                bm04Evaluation: {
                    id: 963,
                    isLocked: true,
                    conclusion: 'AGREED',
                    defenseRecommendation: 'APPROVE_FOR_DEFENSE',
                    status: 'SIGNED_APPROVED',
                },
                instituteStopReviews: [],
            },
            {
                id: 706,
                studentId: s606.id,
                status: 'COMPLETED',
                outlineReviewStatus: 'PASSED',
                student: s606,
                topic: {
                    id: 806,
                    title: 'Đề tài Data 06',
                    mentorId: 502,
                    mentor: { id: 502, code: 'GV_KHMT_NEAR', fullName: 'ThS. GV Gần Đầy', department: 'Bộ môn Khoa học máy tính' },
                    proposedBy: { id: 502, department: 'Bộ môn Khoa học máy tính' },
                },
                bm03Record: {
                    id: 905,
                    isClosedEarly: false,
                    finalConclusion: 'PASSED',
                    advisorSignedAt: new Date('2026-11-12T08:00:00.000Z'),
                    midtermStageEvaluation: { decision: 'CONTINUE' },
                    finalStageEvaluation: { decision: 'CONTINUE' },
                },
                bm04Evaluation: {
                    id: 964,
                    isLocked: true,
                    conclusion: 'AGREED',
                    defenseRecommendation: 'APPROVE_FOR_DEFENSE',
                    status: 'COMPLETED',
                },
                instituteStopReviews: [],
            },
            // Mentor 504 (other department: Kỹ thuật phần mềm)
            {
                id: 707,
                studentId: s607.id,
                status: 'BM01_NEEDS_REVISION',
                outlineReviewStatus: 'FAILED',
                student: s607,
                topic: {
                    id: 807,
                    title: 'Đề tài KTPM 07',
                    mentorId: 504,
                    mentor: { id: 504, code: 'GV_KTPM_OTHER', fullName: 'TS. GV Khác Ngành', department: 'Kỹ thuật phần mềm' },
                    proposedBy: { id: 504, department: 'Kỹ thuật phần mềm' },
                },
                bm03Record: null,
                bm04Evaluation: null,
                instituteStopReviews: [],
            },
        ];

        const mockEnrollments = [s601, s602, s603, s604, s605, s606, s607, s608, s609].map((student, idx) => ({
            id: 1000 + idx,
            studentId: student.id,
            student,
        }));

        beforeEach(() => {
            prisma.semester.findFirst.mockResolvedValue(mockSemester);
            prisma.user.findMany.mockResolvedValue(mockLecturers);
            prisma.lecturerProjectAssignment.findMany.mockResolvedValue(mockLecturerAssignments);
            prisma.topicRegistration.findMany.mockResolvedValue(mockRegistrations);
            prisma.studentProjectEnrollment.findMany.mockResolvedValue(mockEnrollments);
        });

        it('returns MY_DEPARTMENT scoped radar for Program Director with accurate workload, slowEvaluation, and 5 at-risk categories', async () => {
            const res = await request(app)
                .get('/api/dashboard/program-director-radar')
                .set('Authorization', `Bearer ${directorToken}`);

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);

            const { data } = res.body;
            expect(data.effectiveScope).toBe('MY_DEPARTMENT');
            expect(data.isReadOnlyScope).toBe(false);
            expect(data.semester).toEqual(mockSemester);

            // Only KHMT lecturers (501, 502, 503); KTPM lecturer 504 excluded
            const lecturerIds = data.mentorWorkload.map((m) => m.lecturerId);
            expect(lecturerIds).toEqual(expect.arrayContaining([501, 502, 503]));
            expect(lecturerIds).not.toContain(504);

            const byLecturerId = new Map(data.mentorWorkload.map((m) => [m.lecturerId, m]));
            expect(byLecturerId.get(501)).toMatchObject({
                loadStatus: 'OVERLOADED',
                currentStudents: 2,
                maxStudents: 2,
                remainingSlots: 0,
                slowEvaluation: true,
                pendingBm03Count: 1,
                pendingBm04Count: 1,
            });
            expect(byLecturerId.get(502)).toMatchObject({
                loadStatus: 'NEAR_FULL',
                currentStudents: 4,
                maxStudents: 5,
                remainingSlots: 1,
                slowEvaluation: true,
                pendingBm03Count: 0,
                pendingBm04Count: 1,
            });
            expect(byLecturerId.get(503)).toMatchObject({
                loadStatus: 'AVAILABLE',
                currentStudents: 0,
                maxStudents: 10,
                remainingSlots: 10,
                slowEvaluation: false,
            });

            // Only KHMT at-risk students; KTPM students 607 & 609 excluded
            const atRiskByStudentId = new Map(data.atRiskStudents.map((s) => [s.studentId, s]));
            expect(Array.from(atRiskByStudentId.keys())).toEqual(expect.arrayContaining([601, 602, 603, 604, 608]));
            expect(atRiskByStudentId.has(607)).toBe(false);
            expect(atRiskByStudentId.has(609)).toBe(false);

            expect(atRiskByStudentId.get(608).riskCodes).toContain('NO_TOPIC');
            expect(atRiskByStudentId.get(601).riskCodes).toContain('BM01_RISK');
            expect(atRiskByStudentId.get(602).riskCodes).toContain('BM03_STOP_OR_WARNING');
            expect(atRiskByStudentId.get(603).riskCodes).toContain('BM04_NOT_RECOMMENDED');
            expect(atRiskByStudentId.get(604).riskCodes).toContain('BM04_PENDING');

            expect(data.summary).toMatchObject({
                totalLecturers: 3,
                overloadedLecturers: 1,
                nearFullLecturers: 1,
                availableLecturers: 1,
                slowEvaluationLecturers: 2,
                atRiskTotal: 5,
                highRiskCount: 4,
                mediumRiskCount: 1,
                noTopicCount: 1,
                bm01RiskCount: 1,
                bm03RiskCount: 1,
                bm04NotRecommendedCount: 1,
                bm04PendingCount: 1,
            });
        });

        it('returns ALL read-only scope including other departments when ?scopeMode=ALL is passed', async () => {
            const res = await request(app)
                .get('/api/dashboard/program-director-radar?scopeMode=ALL')
                .set('Authorization', `Bearer ${directorToken}`);

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);

            const { data } = res.body;
            expect(data.effectiveScope).toBe('ALL');
            expect(data.isReadOnlyScope).toBe(true);

            const lecturerIds = data.mentorWorkload.map((m) => m.lecturerId);
            expect(lecturerIds).toEqual(expect.arrayContaining([501, 502, 503, 504]));

            const atRiskStudentIds = data.atRiskStudents.map((s) => s.studentId);
            expect(atRiskStudentIds).toEqual(expect.arrayContaining([601, 602, 603, 604, 607, 608, 609]));

            expect(data.summary).toMatchObject({
                totalLecturers: 4,
                atRiskTotal: 7,
                noTopicCount: 2,
                bm01RiskCount: 2,
            });
        });

        it('blocks STUDENT with HTTP 403', async () => {
            const res = await request(app)
                .get('/api/dashboard/program-director-radar')
                .set('Authorization', `Bearer ${studentToken}`);

            expect(res.status).toBe(403);
        });
    });

    describe('GET /api/delegations & POST /api/delegations (Extended 12 Capabilities & Normalized Department Match)', () => {
        it('returns all 12 grantable academic capabilities in meta.grantableCapabilities', async () => {
            prisma.academicDelegation.findMany.mockResolvedValue([]);

            const res = await request(app)
                .get('/api/delegations')
                .set('Authorization', `Bearer ${directorToken}`);

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(Array.isArray(res.body.meta?.grantableCapabilities)).toBe(true);

            const returnedCodes = res.body.meta.grantableCapabilities.map((item) => item.code);
            expect(returnedCodes).toHaveLength(12);
            expect(grantablePermissionCodes).toHaveLength(12);
            expect(returnedCodes).toEqual(expect.arrayContaining(EXPECTED_12_GRANTABLE_CODES));
        });

        it('allows delegating extended capability BM03_STOP_REVIEW to same-department lecturer with prefix/case variance', async () => {
            const effectiveFrom = new Date().toISOString();
            const effectiveTo = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

            prisma.academicDelegation.findUnique.mockResolvedValueOnce(null);
            prisma.academicDelegation.create.mockImplementationOnce(({ data }) => Promise.resolve({
                id: 301,
                ...data,
                delegator: {
                    id: DIRECTOR_KHMT.id,
                    fullName: DIRECTOR_KHMT.fullName,
                    code: DIRECTOR_KHMT.code,
                    email: DIRECTOR_KHMT.email,
                },
                delegatee: {
                    id: LECTURER_SAME_DEPT_VARIANT.id,
                    fullName: LECTURER_SAME_DEPT_VARIANT.fullName,
                    code: LECTURER_SAME_DEPT_VARIANT.code,
                    email: LECTURER_SAME_DEPT_VARIANT.email,
                    department: LECTURER_SAME_DEPT_VARIANT.department,
                },
                semester: null,
            }));
            prisma.user.update.mockResolvedValueOnce({
                ...LECTURER_SAME_DEPT_VARIANT,
                permissionVersion: 2,
            });

            const res = await request(app)
                .post('/api/delegations')
                .set('Authorization', `Bearer ${directorToken}`)
                .set('Idempotency-Key', 'group3-deleg-bm03-001')
                .send({
                    delegateeId: LECTURER_SAME_DEPT_VARIANT.id,
                    capabilityCode: 'BM03_STOP_REVIEW',
                    effectiveFrom,
                    effectiveTo,
                    reason: 'Ủy quyền xử lý hồ sơ dừng tiến độ BM03 cho giảng viên cùng ngành',
                });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.data.capabilityCode).toBe('BM03_STOP_REVIEW');
            expect(res.body.data.delegateeId).toBe(LECTURER_SAME_DEPT_VARIANT.id);
            expect(res.body.data.status).toBe('ACTIVE');
        });

        it('blocks delegating extended capability BM03_STOP_REVIEW to lecturer in another department with HTTP 403', async () => {
            const effectiveFrom = new Date().toISOString();
            const effectiveTo = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

            prisma.academicDelegation.findUnique.mockResolvedValueOnce(null);

            const res = await request(app)
                .post('/api/delegations')
                .set('Authorization', `Bearer ${directorToken}`)
                .set('Idempotency-Key', 'group3-deleg-bm03-other-dept')
                .send({
                    delegateeId: LECTURER_OTHER_DEPT.id,
                    capabilityCode: 'BM03_STOP_REVIEW',
                    effectiveFrom,
                    effectiveTo,
                    reason: 'Thử ủy quyền sang ngành khác',
                });

            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
            expect(res.body.error).toBe('DEPARTMENT_MISMATCH');
            expect(prisma.academicDelegation.create).not.toHaveBeenCalled();
        });
    });
});

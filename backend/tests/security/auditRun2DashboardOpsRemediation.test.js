const request = require('supertest');
const jwt = require('jsonwebtoken');

const mockPrisma = {
    $transaction: jest.fn((cb) => cb(mockPrisma)),
    user: {
        findUnique: jest.fn(),
        count: jest.fn(),
    },
    semester: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
    },
    topic: {
        count: jest.fn(),
        findFirst: jest.fn(),
    },
    topicRegistration: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
    },
    bM02Submission: {
        findMany: jest.fn(),
    },
    instituteStopReview: {
        findMany: jest.fn(),
    },
    instituteDefenseReview: {
        findMany: jest.fn(),
    },
    checkpointSignatureAppeal: {
        findMany: jest.fn(),
    },
    topicAssignmentDecision: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
    },
    titleAdjustmentAppendix: {
        findMany: jest.fn(),
    },
    bM02AAdjustmentRequest: {
        findMany: jest.fn(),
    },
    projectArchive: {
        findMany: jest.fn(),
    },
    defenseResultApproval: {
        findMany: jest.fn(),
    },
    defenseResult: {
        findMany: jest.fn(),
        count: jest.fn(),
    },
    academicDelegation: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
    },
    councilMember: {
        findFirst: jest.fn(),
    },
    task: {
        findMany: jest.fn(),
    },
    meetingLog: {
        count: jest.fn(),
    },
    bM04Evaluation: {
        findUnique: jest.fn(),
    },
};

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
    sign: jest.fn().mockReturnValue('mock-token'),
}));

const app = require('../../src/app');
const { clearAuthCache } = require('../../src/auth/capabilityResolver');
const {
    getInstituteOperations,
    matchesDepartment,
    checkRegistrationCapability,
} = require('../../src/services/instituteOperationsService');

function makeUser({
    id,
    role = 'LECTURER',
    department = 'CNTT',
    groupCode = 'DEPT_CUSTOM',
    permissions = [],
}) {
    return {
        id,
        email: `user${id}@tdmu.edu.vn`,
        fullName: `User ${id}`,
        code: `U${id}`,
        role,
        department,
        isActive: true,
        permissionVersion: 1,
        permissionGroups: groupCode
            ? [{
                permissionGroup: {
                    code: groupCode,
                    permissions: permissions.map((code) => ({ permission: { code } })),
                },
            }]
            : [],
        councilMembers: [],
    };
}

function makeReg({
    id,
    semesterId = 1,
    department = 'CNTT',
    mentorId = 999,
    status = 'BM02_SUBMITTED',
    extra = {},
}) {
    return {
        id,
        semesterId,
        status,
        student: { id: 1000 + id, fullName: `SV ${id}`, code: `SV${id}` },
        topic: {
            id: 2000 + id,
            title: `Đề tài ${id}`,
            mentorId,
            mentor: { id: mentorId, fullName: 'GVHD', department },
            proposedBy: { id: mentorId, department },
        },
        ...extra,
    };
}

describe('Audit Run 2 - Dashboard & Institute Operations Security Remediation', () => {
    const activeSemester = {
        id: 1,
        code: 'HK1-2026',
        name: 'Học kỳ 1 2026',
        status: 'ONGOING',
        startDate: new Date('2026-09-01T00:00:00.000Z'),
        registrationDeadline: new Date('2026-09-30T00:00:00.000Z'),
        endDate: new Date('2027-01-31T00:00:00.000Z'),
        registrationOpen: false,
        defenseEligibleListPublishedAt: null,
        lockedDefenseRubricVersion: {
            id: 10,
            lockedAt: new Date('2026-11-01T00:00:00.000Z'),
            totalMaxScore: 10.0,
        },
    };

    beforeEach(() => {
        jest.clearAllMocks();
        clearAuthCache();
        process.env.JWT_SECRET = 'test-secret';

        mockPrisma.academicDelegation.findMany.mockResolvedValue([]);
        mockPrisma.academicDelegation.findFirst.mockResolvedValue(null);
        mockPrisma.councilMember.findFirst.mockResolvedValue(null);
        mockPrisma.semester.findFirst.mockResolvedValue(activeSemester);
        mockPrisma.semester.findUnique.mockResolvedValue(activeSemester);
        mockPrisma.bM02Submission.findMany.mockResolvedValue([]);
        mockPrisma.instituteStopReview.findMany.mockResolvedValue([]);
        mockPrisma.instituteDefenseReview.findMany.mockResolvedValue([]);
        mockPrisma.checkpointSignatureAppeal.findMany.mockResolvedValue([]);
        mockPrisma.topicAssignmentDecision.findMany.mockResolvedValue([]);
        mockPrisma.topicAssignmentDecision.findFirst.mockResolvedValue(null);
        mockPrisma.titleAdjustmentAppendix.findMany.mockResolvedValue([]);
        mockPrisma.bM02AAdjustmentRequest.findMany.mockResolvedValue([]);
        mockPrisma.projectArchive.findMany.mockResolvedValue([]);
        mockPrisma.defenseResultApproval.findMany.mockResolvedValue([]);
        mockPrisma.topicRegistration.findMany.mockResolvedValue([]);
        mockPrisma.topicRegistration.count.mockResolvedValue(0);
        mockPrisma.defenseResult.findMany.mockResolvedValue([]);
        mockPrisma.task.findMany.mockResolvedValue([]);
        mockPrisma.meetingLog.count.mockResolvedValue(0);
        mockPrisma.bM04Evaluation.findUnique.mockResolvedValue(null);
    });

    describe('1. dash-ops/student-dashboard-draft-bm04-leak', () => {
        const studentUser = makeUser({
            id: 101,
            role: 'STUDENT',
            department: 'CNTT',
            groupCode: 'SYSTEM_STUDENT_BASE',
            permissions: ['VIEW_MY_REGISTRATION', 'VIEW_MY_SUBMISSIONS', 'VIEW_MY_GRADES'],
        });

        beforeEach(() => {
            jwt.verify.mockReturnValue({ userId: 101, role: 'STUDENT', permissionVersion: 1 });
            mockPrisma.user.findUnique.mockResolvedValue(studentUser);
        });

        test('hides raw draft bm04Evaluation, scores, notes, and mismatchReason when status is DRAFT', async () => {
            mockPrisma.topicRegistration.findFirst.mockResolvedValue({
                id: 501,
                studentId: 101,
                semesterId: 1,
                status: 'BM03_PASSED',
                student: { id: 101, fullName: 'SV Test', code: 'SV101' },
                topic: { id: 10, title: 'Đề tài A', mentor: { fullName: 'TS. GVHD' } },
                tasks: [],
                meetingLogs: [],
                defenseResult: null,
                bm04Evaluation: {
                    id: 77,
                    status: 'DRAFT',
                    isLocked: false,
                    signedAt: null,
                    thesisFormatScore: '7.5',
                    researchContentScore: '7.0',
                    applicabilityScore: '8.0',
                    attitudeScore: '8.5',
                    score: 7.75,
                    conclusion: 'NOT_AGREED_FOR_DEFENSE',
                    programOutcome: 'DOES_NOT_MEET_PROGRAM_OUTCOMES',
                    defenseRecommendation: 'NOT_APPROVE_FOR_DEFENSE',
                    mismatchReason: 'Nội dung nháp chưa công bố cho sinh viên',
                    generalNotes: 'Ghi chú nội bộ của giảng viên',
                },
            });

            const res = await request(app)
                .get('/api/dashboard/student')
                .set('Authorization', 'Bearer token');

            expect(res.status).toBe(200);
            expect(res.body.data.registration.bm04Evaluation).toBeNull();
            expect(res.body.data.mentorScore).toBeNull();
            expect(res.body.data.mentorConclusion).toBeNull();
            expect(res.body.data.registrationDetails.bm04SignedAt).toBeNull();
            expect(res.body.data.registrationDetails.mentorScore).toBeNull();
            expect(res.body.data.registrationDetails.mentorConclusion).toBeNull();
            expect(res.body.data.workItems.some((item) => item.id === 'done-bm04')).toBe(false);

            const serialized = JSON.stringify(res.body);
            expect(serialized).not.toContain('Nội dung nháp chưa công bố cho sinh viên');
            expect(serialized).not.toContain('Ghi chú nội bộ của giảng viên');
            expect(serialized).not.toContain('NOT_APPROVE_FOR_DEFENSE');
        });

        test('hides bm04Evaluation when unsigned (signedAt is null or isLocked is false)', async () => {
            mockPrisma.topicRegistration.findFirst.mockResolvedValue({
                id: 502,
                studentId: 101,
                semesterId: 1,
                status: 'BM03_PASSED',
                student: { id: 101, fullName: 'SV Test', code: 'SV101' },
                topic: { id: 11, title: 'Đề tài B', mentor: { fullName: 'TS. GVHD' } },
                tasks: [],
                meetingLogs: [],
                defenseResult: null,
                bm04Evaluation: {
                    id: 78,
                    status: 'SIGNED_APPROVED',
                    isLocked: true,
                    signedAt: null,
                    conclusion: 'AGREED_FOR_DEFENSE',
                    generalNotes: 'Chưa ký số thực tế',
                },
            });

            const res = await request(app)
                .get('/api/dashboard/student')
                .set('Authorization', 'Bearer token');

            expect(res.status).toBe(200);
            expect(res.body.data.registration.bm04Evaluation).toBeNull();
            expect(res.body.data.mentorConclusion).toBeNull();
            expect(res.body.data.registrationDetails.bm04SignedAt).toBeNull();
        });

        test('preserves signed official bm04Evaluation summary for UI', async () => {
            const signedAt = new Date('2026-11-20T10:00:00.000Z');
            mockPrisma.topicRegistration.findFirst.mockResolvedValue({
                id: 503,
                studentId: 101,
                semesterId: 1,
                status: 'DEFENSE_READY',
                student: { id: 101, fullName: 'SV Test', code: 'SV101' },
                topic: { id: 12, title: 'Đề tài C', mentor: { fullName: 'TS. GVHD' } },
                tasks: [],
                meetingLogs: [],
                defenseResult: null,
                bm04Evaluation: {
                    id: 79,
                    status: 'SIGNED_APPROVED',
                    isLocked: true,
                    signedAt,
                    conclusion: 'AGREED_FOR_DEFENSE',
                    programOutcome: 'MEETS_PROGRAM_OUTCOMES',
                    defenseRecommendation: 'APPROVE_FOR_DEFENSE',
                },
            });

            const res = await request(app)
                .get('/api/dashboard/student')
                .set('Authorization', 'Bearer token');

            expect(res.status).toBe(200);
            expect(res.body.data.registration.bm04Evaluation).toMatchObject({
                id: 79,
                status: 'SIGNED_APPROVED',
                conclusion: 'AGREED_FOR_DEFENSE',
            });
            expect(res.body.data.mentorConclusion).toBe('AGREED_FOR_DEFENSE');
            expect(res.body.data.registrationDetails.bm04SignedAt).toBe(signedAt.toISOString());
            expect(res.body.data.workItems.some((item) => item.id === 'done-bm04' && item.bucket === 'DONE')).toBe(true);
        });
    });

    describe('2. dash-ops/score-distribution-unpublished-leak', () => {
        test('computes distribution strictly from official ResultPublicationItem snapshots in caller scope', async () => {
            const deptReportUser = makeUser({
                id: 201,
                role: 'LECTURER',
                department: 'CNTT',
                groupCode: 'DEPT_REPORT_CUSTOM',
                permissions: ['REPORT_VIEW'],
            });
            jwt.verify.mockReturnValue({ userId: 201, role: 'LECTURER', permissionVersion: 1 });
            mockPrisma.user.findUnique.mockResolvedValue(deptReportUser);

            // Simulate unpublished defenseResults that must NOT be queried or counted
            mockPrisma.defenseResult.findMany.mockResolvedValue([
                { finalScore: 9.9 },
                { finalScore: 6.5 },
            ]);

            mockPrisma.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 1,
                    semesterId: 1,
                    student: { department: 'CNTT' },
                    topic: { mentor: { department: 'CNTT' }, proposedBy: { department: 'CNTT' } },
                    resultPublicationItems: [], // unpublished -> ignored
                },
                {
                    id: 2,
                    semesterId: 1,
                    student: { department: 'CNTT' },
                    topic: { mentor: { department: 'CNTT' }, proposedBy: { department: 'CNTT' } },
                    resultPublicationItems: [
                        {
                            finalScoreSnapshot: 9.4,
                            publication: { semesterId: 1, type: 'DRAFT' }, // non-official type -> ignored
                        },
                    ],
                },
                {
                    id: 3,
                    semesterId: 1,
                    student: { department: 'CNTT' },
                    topic: { mentor: { department: 'CNTT' }, proposedBy: { department: 'CNTT' } },
                    resultPublicationItems: [
                        {
                            finalScoreSnapshot: 8.4,
                            publication: { semesterId: 1, type: 'CORRECTION' }, // latest official -> Giỏi
                        },
                        {
                            finalScoreSnapshot: 9.1,
                            publication: { semesterId: 1, type: 'INITIAL' },
                        },
                    ],
                },
                {
                    id: 4,
                    semesterId: 1,
                    student: { department: 'ATTT' },
                    topic: { mentor: { department: 'ATTT' }, proposedBy: { department: 'ATTT' } },
                    resultPublicationItems: [
                        {
                            finalScoreSnapshot: 9.6,
                            publication: { semesterId: 1, type: 'INITIAL' }, // other department -> filtered out
                        },
                    ],
                },
            ]);

            const res = await request(app)
                .get('/api/dashboard/scores')
                .set('Authorization', 'Bearer token');

            expect(res.status).toBe(200);
            expect(mockPrisma.defenseResult.findMany).not.toHaveBeenCalled();
            expect(res.body.total).toBe(1);
            expect(res.body.data).toEqual([
                { label: 'Xuất sắc', percent: 0, color: '#1677FF' },
                { label: 'Giỏi', percent: 100, color: '#13C2C2' },
                { label: 'Khá', percent: 0, color: '#52C41A' },
                { label: 'Trung bình', percent: 0, color: '#FAAD14' },
            ]);
        });

        test('returns total 0 when only unpublished defense results exist', async () => {
            const globalReportUser = makeUser({
                id: 202,
                role: 'LECTURER',
                department: 'CNTT',
                groupCode: 'THU_KY',
                permissions: ['REPORT_VIEW'],
            });
            jwt.verify.mockReturnValue({ userId: 202, role: 'LECTURER', permissionVersion: 1 });
            mockPrisma.user.findUnique.mockResolvedValue(globalReportUser);
            mockPrisma.defenseResult.findMany.mockResolvedValue([{ finalScore: 9.5 }]);
            mockPrisma.topicRegistration.findMany.mockResolvedValue([]);

            const res = await request(app)
                .get('/api/dashboard/scores')
                .set('Authorization', 'Bearer token');

            expect(res.status).toBe(200);
            expect(res.body.total).toBe(0);
            expect(res.body.data.every((bucket) => bucket.percent === 0)).toBe(true);
        });
    });

    describe('3. dash-ops/institute-ops-draft-batch-scope-bypass', () => {
        test('hides mixed-department and empty draft decision/appendix batches from department-scoped actors', async () => {
            const regCNTT = makeReg({ id: 101, semesterId: 1, department: 'CNTT', status: 'BM02_APPROVED' });
            const regATTT = makeReg({ id: 102, semesterId: 1, department: 'ATTT', status: 'BM02_APPROVED' });
            const regOnlyCNTT = makeReg({ id: 103, semesterId: 1, department: 'CNTT', status: 'BM02_APPROVED' });

            mockPrisma.topicAssignmentDecision.findMany.mockResolvedValue([
                {
                    id: 71,
                    semesterId: 1,
                    decisionNumber: 'QD-MIXED',
                    status: 'DRAFT',
                    items: [{ registration: regCNTT }, { registration: regATTT }],
                },
                {
                    id: 72,
                    semesterId: 1,
                    decisionNumber: 'QD-EMPTY',
                    status: 'DRAFT',
                    items: [],
                },
                {
                    id: 73,
                    semesterId: 1,
                    decisionNumber: 'QD-CNTT-ONLY',
                    status: 'DRAFT',
                    items: [{ registration: regOnlyCNTT }],
                },
            ]);

            mockPrisma.titleAdjustmentAppendix.findMany.mockResolvedValue([
                {
                    id: 81,
                    appendixNumber: 'PL-MIXED',
                    status: 'DRAFT',
                    decision: { id: 71, semesterId: 1 },
                    items: [{ registration: regCNTT }, { registration: regATTT }],
                },
                {
                    id: 82,
                    appendixNumber: 'PL-CNTT-ONLY',
                    status: 'DRAFT',
                    decision: { id: 73, semesterId: 1 },
                    items: [{ registration: regOnlyCNTT }],
                },
            ]);

            const deptActor = {
                id: 301,
                role: 'LECTURER',
                department: 'CNTT',
                permissions: ['PROJECT_ASSIGNMENT_PUBLISH', 'TITLE_ADJUSTMENT_APPENDIX_ISSUE'],
            };

            const deptRes = await getInstituteOperations({
                actor: deptActor,
                tab: 'decisions',
                semesterId: 1,
                db: mockPrisma,
            });

            const returnedIds = deptRes.items.map((item) => item.id);
            expect(returnedIds).not.toContain('topic-decision-71');
            expect(returnedIds).not.toContain('topic-decision-72');
            expect(returnedIds).not.toContain('title-appendix-81');
            expect(returnedIds).toContain('topic-decision-73');
            expect(returnedIds).toContain('title-appendix-82');

            // Global oversight actor can see and act on mixed and empty batches
            const globalActor = {
                id: 302,
                role: 'LECTURER',
                department: null,
                permissionGroups: ['GIAM_DOC_CHUONG_TRINH'],
                permissions: ['PROJECT_ASSIGNMENT_PUBLISH', 'TITLE_ADJUSTMENT_APPENDIX_ISSUE'],
            };

            const globalRes = await getInstituteOperations({
                actor: globalActor,
                tab: 'decisions',
                semesterId: 1,
                db: mockPrisma,
            });

            expect(globalRes.items.find((i) => i.id === 'topic-decision-71')?.allowedActions).toEqual(['PUBLISH_TOPIC_DECISION']);
            expect(globalRes.items.find((i) => i.id === 'topic-decision-72')?.allowedActions).toEqual(['PUBLISH_TOPIC_DECISION']);
            expect(globalRes.items.find((i) => i.id === 'title-appendix-81')?.allowedActions).toEqual(['ISSUE_APPENDIX']);
        });

        test('enforces semesterId on activeDelegations for draft decision and appendix batches', async () => {
            const regCNTT = makeReg({ id: 201, semesterId: 1, department: 'CNTT', status: 'BM02_APPROVED' });
            const regATTT = makeReg({ id: 202, semesterId: 1, department: 'ATTT', status: 'BM02_APPROVED' });

            mockPrisma.topicAssignmentDecision.findMany.mockResolvedValue([
                {
                    id: 91,
                    semesterId: 1,
                    decisionNumber: 'QD-MIXED-SEM1',
                    status: 'DRAFT',
                    items: [{ registration: regCNTT }, { registration: regATTT }],
                },
            ]);
            mockPrisma.titleAdjustmentAppendix.findMany.mockResolvedValue([
                {
                    id: 92,
                    appendixNumber: 'PL-MIXED-SEM1',
                    status: 'DRAFT',
                    decision: { id: 91, semesterId: 1 },
                    items: [{ registration: regCNTT }, { registration: regATTT }],
                },
            ]);

            // Delegation for ATTT is scoped to semesterId: 2, NOT semesterId: 1
            const staleSemesterDelegatedActor = {
                id: 303,
                role: 'LECTURER',
                department: 'CNTT',
                basePermissions: ['PROJECT_ASSIGNMENT_PUBLISH', 'TITLE_ADJUSTMENT_APPENDIX_ISSUE'],
                activeDelegations: [
                    { capabilityCode: 'PROJECT_ASSIGNMENT_PUBLISH', department: 'ATTT', semesterId: 2, status: 'ACTIVE' },
                    { capabilityCode: 'TITLE_ADJUSTMENT_APPENDIX_ISSUE', department: 'ATTT', semesterId: 2, status: 'ACTIVE' },
                ],
            };

            const blockedRes = await getInstituteOperations({
                actor: staleSemesterDelegatedActor,
                tab: 'decisions',
                semesterId: 1,
                db: mockPrisma,
            });
            expect(blockedRes.items).toEqual([]);

            // Matching semesterId: 1 view delegation for ATTT allows viewing, but without publish/issue action in ATTT
            const viewOnlyDelegatedActor = {
                id: 304,
                role: 'LECTURER',
                department: 'CNTT',
                basePermissions: ['PROJECT_ASSIGNMENT_PUBLISH', 'TITLE_ADJUSTMENT_APPENDIX_ISSUE'],
                activeDelegations: [
                    { capabilityCode: 'VIEW_TOPIC_ASSIGNMENT_DECISIONS', department: 'ATTT', semesterId: 1, status: 'ACTIVE' },
                ],
            };

            const viewRes = await getInstituteOperations({
                actor: viewOnlyDelegatedActor,
                tab: 'decisions',
                semesterId: 1,
                db: mockPrisma,
            });
            expect(viewRes.items.find((i) => i.id === 'topic-decision-91')?.allowedActions).toEqual([]);
            expect(viewRes.items.find((i) => i.id === 'title-appendix-92')?.allowedActions).toEqual([]);
        });
    });

    describe('4. dash-ops/institute-ops-null-department-fail-open', () => {
        test('matchesDepartment fails closed on null, undefined, or whitespace departments', () => {
            expect(matchesDepartment('CNTT', null)).toBe(false);
            expect(matchesDepartment('CNTT', undefined)).toBe(false);
            expect(matchesDepartment('CNTT', '')).toBe(false);
            expect(matchesDepartment('CNTT', '   ')).toBe(false);
            expect(matchesDepartment(null, 'CNTT')).toBe(false);
            expect(matchesDepartment(null, null)).toBe(false);
            expect(matchesDepartment('CNTT', ' cntt ')).toBe(true);
        });

        test('checkRegistrationCapability and queue collectors fail closed for null-department registrations unless actor has verified global oversight', async () => {
            const nullDeptReg = makeReg({
                id: 401,
                semesterId: 1,
                department: null,
                status: 'BM02_SUBMITTED',
            });

            mockPrisma.bM02Submission.findMany.mockResolvedValue([
                {
                    id: 501,
                    registrationId: 401,
                    attemptNo: 1,
                    outcome: 'PENDING_REVIEW',
                    revisionDeadlineAt: null,
                    submittedAt: new Date('2026-11-10T00:00:00Z'),
                    registration: nullDeptReg,
                },
            ]);

            // 1. Department-scoped actor (CNTT)
            const deptActor = {
                id: 410,
                role: 'LECTURER',
                department: 'CNTT',
                permissions: ['BM02_REVIEW'],
            };
            await expect(checkRegistrationCapability({
                actor: deptActor,
                db: mockPrisma,
                registrationId: 401,
                semesterId: 1,
                department: null,
                capabilityCodes: ['BM02_REVIEW'],
            })).resolves.toBe(false);

            const deptQueue = await getInstituteOperations({
                actor: deptActor,
                tab: 'review',
                semesterId: 1,
                db: mockPrisma,
            });
            expect(deptQueue.items).toEqual([]);
            expect(deptQueue.counts.review).toBe(0);

            // 2. Unscoped actor (department: null, NO global permissionGroup)
            const nullDeptActor = {
                id: 411,
                role: 'LECTURER',
                department: null,
                permissions: ['BM02_REVIEW'],
            };
            await expect(checkRegistrationCapability({
                actor: nullDeptActor,
                db: mockPrisma,
                registrationId: 401,
                semesterId: 1,
                department: null,
                capabilityCodes: ['BM02_REVIEW'],
            })).resolves.toBe(false);

            // 3. Global group actor with only department-scoped delegation (no base capability) -> fail closed
            const deptDelegatedGlobalGroupActor = {
                id: 412,
                role: 'LECTURER',
                department: null,
                permissionGroups: ['GIAM_DOC_CHUONG_TRINH'],
                basePermissions: [],
                activeDelegations: [
                    { capabilityCode: 'BM02_REVIEW', department: 'CNTT', semesterId: 1, status: 'ACTIVE' },
                ],
            };
            await expect(checkRegistrationCapability({
                actor: deptDelegatedGlobalGroupActor,
                db: mockPrisma,
                registrationId: 401,
                semesterId: 1,
                department: null,
                capabilityCodes: ['BM02_REVIEW'],
            })).resolves.toBe(false);

            // 4. Verified global oversight actor (GIAM_DOC_CHUONG_TRINH with base capability) -> allowed
            const verifiedGlobalActor = {
                id: 413,
                role: 'LECTURER',
                department: null,
                permissionGroups: ['GIAM_DOC_CHUONG_TRINH'],
                basePermissions: ['BM02_REVIEW'],
                activeDelegations: [],
            };
            await expect(checkRegistrationCapability({
                actor: verifiedGlobalActor,
                db: mockPrisma,
                registrationId: 401,
                semesterId: 1,
                department: null,
                capabilityCodes: ['BM02_REVIEW'],
            })).resolves.toBe(true);

            const globalQueue = await getInstituteOperations({
                actor: verifiedGlobalActor,
                tab: 'review',
                semesterId: 1,
                db: mockPrisma,
            });
            expect(globalQueue.items).toHaveLength(1);
            expect(globalQueue.items[0].allowedActions).toEqual([
                'APPROVE_BM02',
                'REQUEST_BM02_REVISION',
                'MARK_BM02_EXCEPTION',
            ]);
        });
    });
});

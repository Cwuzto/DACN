const request = require('supertest');
const jwt = require('jsonwebtoken');

const mockPrisma = {
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    semester: { findUnique: jest.fn(), update: jest.fn() },
    rubricVersion: { findFirst: jest.fn() },
    topicRegistration: { findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
    meetingLog: { findMany: jest.fn() },
    bM03MeetingEntry: { findMany: jest.fn() },
    checkpointEvaluation: { findMany: jest.fn() },
    notification: { create: jest.fn(), createMany: jest.fn() },
    $transaction: jest.fn((cb) => cb(mockPrisma)),
};

const mockSafeNotify = jest.fn().mockResolvedValue({ ok: true });
const mockSafeNotifyMany = jest.fn().mockResolvedValue({ ok: true, count: 1 });

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../src/services/notificationService', () => ({
    safeNotify: (...args) => mockSafeNotify(...args),
    safeNotifyMany: (...args) => mockSafeNotifyMany(...args),
}));
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
    sign: jest.fn().mockReturnValue('mock-token'),
}));

const app = require('../../src/app');
const { buildStudentWorkState } = require('../../src/services/studentWorkItemService');
const { PERMISSIONS } = require('../../src/constants/permissions');

function buildUser({ id, role, permissions = [] }) {
    return {
        id,
        role,
        department: 'CNTT',
        fullName: `${role} ${id}`,
        email: `${role.toLowerCase()}${id}@test.vn`,
        code: `${role}-${id}`,
        isActive: true,
        permissionGroups: permissions.length === 0 ? [] : [{
            permissionGroup: {
                code: `GROUP_${role}_${id}`,
                permissions: permissions.map((code) => ({ permission: { code } })),
            },
        }],
    };
}

describe('BM03 -> BM04 -> Eligible Defense List -> Council Fixes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-secret';

        jwt.verify.mockImplementation((token) => {
            if (token === 'admin-token') return { userId: 1, role: 'ADMIN' };
            if (token === 'mentor-token') return { userId: 10, role: 'LECTURER' };
            if (token === 'other-lecturer-token') return { userId: 20, role: 'LECTURER' };
            if (token === 'owner-student-token') return { userId: 100, role: 'STUDENT' };
            if (token === 'other-student-token') return { userId: 200, role: 'STUDENT' };
            throw new Error('Invalid token');
        });

        mockPrisma.user.findUnique.mockImplementation(async ({ where }) => {
            if (where?.id === 1) {
                return buildUser({
                    id: 1,
                    role: 'ADMIN',
                    permissions: [
                        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
                        PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS,
                        PERMISSIONS.SEMESTER_MANAGE,
                    ],
                });
            }
            if (where?.id === 10) return buildUser({ id: 10, role: 'LECTURER', permissions: [PERMISSIONS.BM03_REVIEW] });
            if (where?.id === 20) return buildUser({ id: 20, role: 'LECTURER', permissions: [PERMISSIONS.BM03_REVIEW] });
            if (where?.id === 100) return buildUser({ id: 100, role: 'STUDENT', permissions: [] });
            if (where?.id === 200) return buildUser({ id: 200, role: 'STUDENT', permissions: [] });
            return null;
        });
    });

    describe('1. Student work item BM03_ACK with PENDING_STUDENT_ACKNOWLEDGEMENT', () => {
        test('generates BM03_ACK ready work item when studentAckStatus is PENDING_STUDENT_ACKNOWLEDGEMENT', () => {
            const now = new Date('2026-06-01T10:00:00.000Z');
            const advisorSignedAt = new Date('2026-06-01T08:00:00.000Z');
            const studentAckDeadlineAt = new Date('2026-06-03T08:00:00.000Z');

            const result = buildStudentWorkState({
                registration: {
                    id: 50,
                    status: 'IN_PROGRESS_BM03',
                    semester: { id: 1, name: 'HK2 2025-2026' },
                    bm03Record: {
                        id: 7,
                        studentAckStatus: 'PENDING_STUDENT_ACKNOWLEDGEMENT',
                        advisorSignedAt,
                        studentAckDeadlineAt,
                    },
                },
                tasks: [],
                allowedActions: [],
                now,
            });

            const ackItem = result.workItems.find((item) => item.kind === 'BM03_ACK' && item.bucket === 'READY');
            expect(ackItem).toBeDefined();
            expect(ackItem.target).toBe('/student/submissions?work=BM03_ACK');
            expect(ackItem.canAct).toBe(true);
            expect(new Date(ackItem.dueAt).toISOString()).toBe(studentAckDeadlineAt.toISOString());
        });
    });

    describe('2. GET /api/councils/semesters/:semesterId/eligible-defense-list', () => {
        const sampleRegs = [
            {
                id: 501,
                studentId: 100,
                status: 'DEFENSE_READY',
                adjustedTitle: 'Hệ thống AI hỗ trợ học tập',
                bm01ApprovedTitleSnapshot: 'Tên cũ',
                defenseCouncilId: 9,
                student: {
                    id: 100,
                    code: 'SV001',
                    fullName: 'Nguyễn Văn A',
                    department: 'CNTT',
                    studentProfile: { className: '21DTH1' },
                },
                topic: {
                    id: 301,
                    title: 'Tên gốc',
                    mentorId: 10,
                    mentor: { id: 10, fullName: 'TS. Trần B', academicTitle: 'TS' },
                },
                bm04Evaluation: {
                    conclusion: 'AGREED_FOR_DEFENSE',
                    signedAt: new Date('2026-05-20T00:00:00.000Z'),
                    effectiveTitleSnapshot: 'Tên snapshot',
                },
                defenseCouncil: { id: 9, name: 'HĐ Bảo vệ 1' },
                council: null,
            },
        ];

        test('blocks STUDENT and LECTURER with 403 when list is not published yet', async () => {
            mockPrisma.semester.findUnique.mockResolvedValue({
                id: 1,
                code: 'HK2-2526',
                name: 'Học kỳ 2 2025-2026',
                defenseEligibleListPublishedAt: null,
                defenseEligibleListPublishedBy: null,
                lockedDefenseRubricVersion: null,
            });

            const stuRes = await request(app)
                .get('/api/councils/semesters/1/eligible-defense-list')
                .set('Authorization', 'Bearer owner-student-token');
            expect(stuRes.status).toBe(403);
            expect(stuRes.body.code).toBe('ELIGIBLE_LIST_NOT_PUBLISHED');

            const lecRes = await request(app)
                .get('/api/councils/semesters/1/eligible-defense-list')
                .set('Authorization', 'Bearer mentor-token');
            expect(lecRes.status).toBe(403);
            expect(lecRes.body.code).toBe('ELIGIBLE_LIST_NOT_PUBLISHED');
        });

        test('allows ADMIN to preview unpublished list and returns normalized items', async () => {
            mockPrisma.semester.findUnique.mockResolvedValue({
                id: 1,
                code: 'HK2-2526',
                name: 'Học kỳ 2 2025-2026',
                defenseEligibleListPublishedAt: null,
                defenseEligibleListPublishedBy: null,
                lockedDefenseRubricVersion: { id: 3, version: 1, totalMaxScore: 10, lockedAt: new Date() },
            });
            mockPrisma.topicRegistration.findMany.mockResolvedValue(sampleRegs);

            const res = await request(app)
                .get('/api/councils/semesters/1/eligible-defense-list')
                .set('Authorization', 'Bearer admin-token');

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.data.isPublished).toBe(false);
            expect(res.body.data.totalEligible).toBe(1);
            expect(res.body.data.items[0]).toMatchObject({
                registrationId: 501,
                studentId: 100,
                studentCode: 'SV001',
                fullName: 'Nguyễn Văn A',
                className: '21DTH1',
                department: 'CNTT',
                effectiveTitle: 'Hệ thống AI hỗ trợ học tập',
                mentorId: 10,
                mentorName: 'TS. Trần B',
                mentorAcademicTitle: 'TS',
                status: 'DEFENSE_READY',
                bm04Conclusion: 'AGREED_FOR_DEFENSE',
                defenseCouncilId: 9,
                defenseCouncilName: 'HĐ Bảo vệ 1',
            });
        });

        test('allows STUDENT to view list after it is published', async () => {
            const publishedAt = new Date('2026-06-01T00:00:00.000Z');
            mockPrisma.semester.findUnique.mockResolvedValue({
                id: 1,
                code: 'HK2-2526',
                name: 'Học kỳ 2 2025-2026',
                defenseEligibleListPublishedAt: publishedAt,
                defenseEligibleListPublishedBy: { id: 1, fullName: 'Admin 1', code: 'AD01' },
                lockedDefenseRubricVersion: { id: 3, version: 1, totalMaxScore: 10, lockedAt: new Date() },
            });
            mockPrisma.topicRegistration.findMany.mockResolvedValue(sampleRegs);

            const res = await request(app)
                .get('/api/councils/semesters/1/eligible-defense-list')
                .set('Authorization', 'Bearer owner-student-token');

            expect(res.status).toBe(200);
            expect(res.body.data.isPublished).toBe(true);
            expect(res.body.data.totalEligible).toBe(1);
        });
    });

    describe('3. POST /api/councils/semesters/:semesterId/publish-eligible-defense-list', () => {
        test('returns 409 ELIGIBLE_LIST_ALREADY_PUBLISHED if already published', async () => {
            mockPrisma.semester.findUnique.mockResolvedValue({
                id: 1,
                code: 'HK2-2526',
                name: 'Học kỳ 2 2025-2026',
                defenseEligibleListPublishedAt: new Date('2026-06-01T00:00:00.000Z'),
                lockedDefenseRubricVersionId: 3,
                lockedDefenseRubricVersion: { id: 3, lockedAt: new Date(), totalMaxScore: 10 },
            });

            const res = await request(app)
                .post('/api/councils/semesters/1/publish-eligible-defense-list')
                .set('Authorization', 'Bearer admin-token');

            expect(res.status).toBe(409);
            expect(res.body.code).toBe('ELIGIBLE_LIST_ALREADY_PUBLISHED');
            expect(mockPrisma.semester.update).not.toHaveBeenCalled();
        });

        test('notifies both eligible students and grouped mentors on publish', async () => {
            mockPrisma.semester.findUnique.mockResolvedValue({
                id: 1,
                code: 'HK2-2526',
                name: 'Học kỳ 2 2025-2026',
                defenseEligibleListPublishedAt: null,
                lockedDefenseRubricVersionId: 3,
                lockedDefenseRubricVersion: { id: 3, lockedAt: new Date(), totalMaxScore: 10 },
            });
            mockPrisma.topicRegistration.findMany.mockResolvedValue([
                { id: 1, studentId: 100, student: { fullName: 'SV 1', code: 'SV01' }, topic: { title: 'ĐT 1', mentorId: 10 } },
                { id: 2, studentId: 101, student: { fullName: 'SV 2', code: 'SV02' }, topic: { title: 'ĐT 2', mentorId: 10 } },
                { id: 3, studentId: 102, student: { fullName: 'SV 3', code: 'SV03' }, topic: { title: 'ĐT 3', mentorId: 20 } },
            ]);
            mockPrisma.semester.update.mockResolvedValue({
                id: 1,
                defenseEligibleListPublishedAt: new Date(),
            });

            const res = await request(app)
                .post('/api/councils/semesters/1/publish-eligible-defense-list')
                .set('Authorization', 'Bearer admin-token');

            expect(res.status).toBe(200);
            expect(mockSafeNotifyMany).toHaveBeenCalledTimes(2);

            const [studentRows, studentCtx] = mockSafeNotifyMany.mock.calls[0];
            expect(studentCtx).toBe('publishDefenseEligibleList:students');
            expect(studentRows.map((r) => r.userId)).toEqual([100, 101, 102]);

            const [mentorRows, mentorCtx] = mockSafeNotifyMany.mock.calls[1];
            expect(mentorCtx).toBe('publishDefenseEligibleList:mentors');
            expect(mentorRows).toHaveLength(2);
            const mentor10Notif = mentorRows.find((r) => r.userId === 10);
            const mentor20Notif = mentorRows.find((r) => r.userId === 20);
            expect(mentor10Notif.content).toContain('2 sinh viên');
            expect(mentor20Notif.content).toContain('1 sinh viên');
        });
    });

    describe('4. IDOR patches on getMeetingStats and getCheckpointEvaluations', () => {
        test('getMeetingStats returns 403 for unrelated student and unrelated lecturer, 200 for mentor', async () => {
            mockPrisma.topicRegistration.findUnique.mockResolvedValue({
                id: 88,
                studentId: 100,
                topic: { mentorId: 10 },
                outlineCouncil: null,
                defenseCouncil: null,
                council: null,
            });
            mockPrisma.meetingLog.findMany.mockResolvedValue([]);
            mockPrisma.bM03MeetingEntry.findMany.mockResolvedValue([]);

            const otherStudentRes = await request(app)
                .get('/api/registrations/88/meeting-stats')
                .set('Authorization', 'Bearer other-student-token');
            expect(otherStudentRes.status).toBe(403);

            const otherLecturerRes = await request(app)
                .get('/api/registrations/88/meeting-stats')
                .set('Authorization', 'Bearer other-lecturer-token');
            expect(otherLecturerRes.status).toBe(403);

            const mentorRes = await request(app)
                .get('/api/registrations/88/meeting-stats')
                .set('Authorization', 'Bearer mentor-token');
            expect(mentorRes.status).toBe(200);
            expect(mentorRes.body.success).toBe(true);
        });

        test('getCheckpointEvaluations returns 403 for unrelated lecturer', async () => {
            mockPrisma.topicRegistration.findUnique.mockResolvedValue({
                id: 88,
                studentId: 100,
                topic: { mentorId: 10 },
                outlineCouncil: null,
                defenseCouncil: null,
                council: null,
            });
            mockPrisma.checkpointEvaluation.findMany.mockResolvedValue([]);

            const otherLecturerRes = await request(app)
                .get('/api/evaluations/registrations/88/checkpoints')
                .set('Authorization', 'Bearer other-lecturer-token');
            expect(otherLecturerRes.status).toBe(403);

            const mentorRes = await request(app)
                .get('/api/evaluations/registrations/88/checkpoints')
                .set('Authorization', 'Bearer mentor-token');
            expect(mentorRes.status).toBe(200);
        });
    });
});

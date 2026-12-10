jest.mock('../../src/config/database', () => ({
    $transaction: jest.fn(),
    topicRegistration: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
    },
    council: {
        findMany: jest.fn(),
        update: jest.fn(),
    },
    projectArchive: {
        upsert: jest.fn(),
    },
    defenseDocumentVersion: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
    },
    defenseResult: {
        upsert: jest.fn(),
    },
    defenseMemberScore: {
        findMany: jest.fn(),
    },
    user: {
        findMany: jest.fn(),
    },
    auditLog: {
        create: jest.fn(),
    },
    notification: {
        findFirst: jest.fn(),
        create: jest.fn(),
    },
    resultPublicationItem: {
        findFirst: jest.fn(),
    },
    rubricVersion: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
    },
}));

jest.mock('../../src/services/registrationTransitionService', () => {
    const actual = jest.requireActual('../../src/services/registrationTransitionService');
    return {
        ...actual,
        transitionRegistration: jest.fn(),
    };
});

jest.mock('../../src/services/notificationService', () => ({
    safeNotify: jest.fn().mockResolvedValue({ ok: true }),
    safeNotifyMany: jest.fn().mockResolvedValue({ ok: true, count: 1 }),
}));

jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(null),
    getRequestIp: jest.fn().mockReturnValue('127.0.0.1'),
}));

jest.mock('../../src/services/realtimeNotificationHub', () => ({
    emitNotificationToUser: jest.fn(),
    emitNotificationToUsers: jest.fn(),
}));

const prisma = require('../../src/config/database');
const { transitionRegistration } = require('../../src/services/registrationTransitionService');
const { lockDefenseScoreBookByChairman } = require('../../src/services/defenseScoringService');
const { getAllCouncils } = require('../../src/controllers/councilController');
const { getScoreSheet } = require('../../src/controllers/evaluationController');
const { submitPreDefenseArchive } = require('../../src/controllers/archiveController');
const { buildArchiveDeadlineSummary } = require('../../src/utils/defenseTimeWindowUtils');
const { runDefenseAndArchivalSweep } = require('../../src/services/defenseAndArchivalSweepService');
const { buildStudentWorkState } = require('../../src/services/studentWorkItemService');

function createMockRes() {
    const res = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
    return res;
}

describe('Defense Grading, IDOR & Pre-Defense Report Fixes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        prisma.resultPublicationItem.findFirst.mockResolvedValue(null);
        prisma.rubricVersion.findUnique.mockResolvedValue(null);
        prisma.rubricVersion.findFirst.mockResolvedValue(null);
        prisma.user.findMany.mockResolvedValue([{ id: 99 }]);
        transitionRegistration.mockResolvedValue({ id: 1, status: 'AWAITING_FINAL_APPROVAL' });
    });

    describe('1. Per-student scorebook lock does not hide council with remaining students', () => {
        test('lockDefenseScoreBookByChairman does NOT lock council.scoreBookLocked while student #2 is unlocked', async () => {
            const councilUpdate = jest.fn().mockResolvedValue({ id: 10, scoreBookLocked: true });
            const tx = {
                topicRegistration: {
                    findUnique: jest.fn().mockResolvedValue({
                        id: 101,
                        studentId: 1001,
                        status: 'DEFENSE_READY',
                        stateVersion: 1,
                        defenseCouncilId: 10,
                        student: { id: 1001, fullName: 'Nguyễn Văn A', code: 'SV001' },
                        topic: { id: 501, title: 'Đề tài A' },
                        defenseCouncil: {
                            id: 10,
                            name: 'HĐ Bảo vệ 01',
                            rubricVersionId: null,
                            rubricVersion: null,
                            allowFourthScoringMember: false,
                            members: [
                                { id: 1, lecturerId: 201, roleInCouncil: 'CHAIRMAN', isActive: true, isScoringMember: true },
                                { id: 2, lecturerId: 202, roleInCouncil: 'SECRETARY', isActive: true, isScoringMember: true },
                                { id: 3, lecturerId: 203, roleInCouncil: 'REVIEWER', isActive: true, isScoringMember: true },
                            ],
                        },
                        council: null,
                        defenseResult: null,
                        bm04Evaluation: { advisorScore: 8.5 },
                        memberScores: [
                            { evaluatorId: 201, finalScore: 8.5, scoreLocked: true, isEffective: true },
                            { evaluatorId: 202, finalScore: 8.0, scoreLocked: true, isEffective: true },
                            { evaluatorId: 203, finalScore: 8.5, scoreLocked: true, isEffective: true },
                        ],
                        semester: { id: 1, lockedDefenseRubricVersion: null },
                    }),
                    findMany: jest.fn().mockResolvedValue([
                        { id: 101, status: 'AWAITING_FINAL_APPROVAL', defenseResult: { scoreLocked: true } },
                        { id: 102, status: 'DEFENSE_READY', defenseResult: null },
                    ]),
                },
                defenseResult: {
                    upsert: jest.fn().mockResolvedValue({ id: 701, registrationId: 101, scoreLocked: true }),
                },
                council: { update: councilUpdate },
                resultPublicationItem: { findFirst: jest.fn().mockResolvedValue(null) },
                rubricVersion: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn().mockResolvedValue(null) },
            };

            const mockDb = {
                $transaction: jest.fn(async (fn) => fn(tx)),
                user: { findMany: jest.fn().mockResolvedValue([{ id: 99 }]) },
            };

            const res = await lockDefenseScoreBookByChairman(
                { registrationId: 101, actorId: 201 },
                { db: mockDb },
            );

            expect(res.scoreLocked).toBe(true);
            expect(councilUpdate).not.toHaveBeenCalled();
        });

        test('getAllCouncils(forGrading=true) keeps council visible when SV #1 is locked and SV #2 is still pending, and sets effectiveTitle', async () => {
            prisma.council.findMany.mockResolvedValue([
                {
                    id: 10,
                    name: 'HĐ Bảo vệ 01',
                    councilType: 'DEFENSE_COUNCIL',
                    scoreBookLocked: true, // Even if legacy flag was set true
                    defenseDate: new Date('2026-12-20T08:00:00Z'),
                    semester: { id: 1, code: 'HK1', name: 'HK1', status: 'DEFENSE' },
                    members: [
                        { lecturerId: 201, roleInCouncil: 'CHAIRMAN', isActive: true, isScoringMember: true },
                    ],
                    resultBatches: [],
                    _count: { registrations: 0, outlineRegistrations: 0, defenseRegistrations: 2 },
                    defenseRegistrations: [
                        {
                            id: 101,
                            status: 'AWAITING_FINAL_APPROVAL',
                            adjustedTitle: 'Tên đã điều chỉnh 1',
                            topic: { id: 1, title: 'Tên cũ 1', mentorId: 301, mentor: { id: 301, fullName: 'GVHD 1' } },
                            student: { id: 1001, fullName: 'SV 1', code: 'SV01', email: 'sv1@test.com' },
                            defenseResult: { scoreLocked: true, attendanceStatus: 'PRESENT' },
                            memberScores: [],
                        },
                        {
                            id: 102,
                            status: 'DEFENSE_READY',
                            adjustedTitle: null,
                            topic: { id: 2, title: 'Đề tài gốc 2', mentorId: 302, mentor: { id: 302, fullName: 'GVHD 2' } },
                            student: { id: 1002, fullName: 'SV 2', code: 'SV02', email: 'sv2@test.com' },
                            defenseResult: null,
                            memberScores: [],
                        },
                    ],
                },
            ]);

            const req = {
                query: { councilType: 'DEFENSE_COUNCIL', forGrading: 'true' },
                user: { id: 201, role: 'LECTURER', permissions: ['VIEW_DEFENSE_GRADING'] },
            };
            const res = createMockRes();
            const next = jest.fn();

            await getAllCouncils(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.statusCode).toBe(200);
            expect(res.body.data).toHaveLength(1);
            expect(res.body.data[0].registrations[0].effectiveTitle).toBe('Tên đã điều chỉnh 1');
            expect(res.body.data[0].registrations[1].effectiveTitle).toBe('Đề tài gốc 2');
        });
    });

    describe('2. IDOR guard on getScoreSheet', () => {
        test('returns 403 when a lecturer outside the assigned defense council requests getScoreSheet', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 101,
                status: 'DEFENSE_READY',
                adjustedTitle: 'Đề tài hiệu lực',
                student: { id: 1001, fullName: 'SV 1', code: 'SV01', department: 'CNTT' },
                topic: { id: 501, title: 'Đề tài gốc', mentorId: 301 },
                defenseCouncil: {
                    id: 10,
                    name: 'HĐ 01',
                    location: 'P.301',
                    defenseDate: new Date('2026-12-20T08:00:00Z'),
                    members: [
                        { lecturerId: 201, roleInCouncil: 'CHAIRMAN', isActive: true, isScoringMember: true, lecturer: { fullName: 'CT' } },
                        { lecturerId: 202, roleInCouncil: 'SECRETARY', isActive: true, isScoringMember: true, lecturer: { fullName: 'TK' } },
                    ],
                },
                council: null,
                defenseResult: null,
                archive: null,
                bm04Evaluation: null,
                documentVersions: [],
                memberScores: [],
            });

            const req = {
                params: { registrationId: '101' },
                query: {},
                user: { id: 999, role: 'LECTURER', permissions: ['VIEW_DEFENSE_GRADING'] },
            };
            const res = createMockRes();
            const next = jest.fn();

            await getScoreSheet(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.statusCode).toBe(403);
            expect(res.body.success).toBe(false);
        });

        test('returns 200 with dossier summary and effectiveTitle for an active council member', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 101,
                status: 'DEFENSE_READY',
                adjustedTitle: 'Đề tài sau điều chỉnh',
                decisionNumber: 'QĐ-123',
                student: { id: 1001, fullName: 'SV 1', code: 'SV01', department: 'CNTT' },
                topic: {
                    id: 501,
                    title: 'Đề tài gốc',
                    mentorId: 301,
                    mentor: { id: 301, fullName: 'TS. GVHD', email: 'gvhd@test.com', department: 'CNTT', academicTitle: 'TIEN_SI' },
                },
                defenseCouncil: {
                    id: 10,
                    name: 'HĐ 01',
                    location: 'P.301',
                    defenseDate: new Date('2026-12-20T08:00:00Z'),
                    members: [
                        { lecturerId: 201, roleInCouncil: 'CHAIRMAN', isActive: true, isScoringMember: true, lecturer: { fullName: 'CT' } },
                    ],
                },
                council: null,
                defenseResult: null,
                archive: { reportPdfFileUrl: '/uploads/report.pdf', reportPdfFileName: 'report.pdf' },
                bm04Evaluation: { id: 55, status: 'SIGNED_APPROVED', conclusion: 'AGREED_FOR_DEFENSE', finalPdfFileUrl: '/uploads/bm04.pdf', isLocked: true },
                documentVersions: [
                    { documentType: 'REPORT_PDF', fileUrl: '/uploads/report_v2.pdf', fileName: 'report_v2.pdf', versionNumber: 2, uploadedAt: new Date() },
                ],
                memberScores: [],
            });

            const req = {
                params: { registrationId: '101' },
                query: {},
                user: { id: 201, role: 'LECTURER', permissions: ['VIEW_DEFENSE_GRADING'] },
            };
            const res = createMockRes();
            const next = jest.fn();

            await getScoreSheet(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.statusCode).toBe(200);
            expect(res.body.data.effectiveTitle).toBe('Đề tài sau điều chỉnh');
            expect(res.body.data.dossier.reportPdf.fileUrl).toBe('/uploads/report_v2.pdf');
            expect(res.body.data.dossier.bm04.finalPdfFileUrl).toBe('/uploads/bm04.pdf');
            expect(res.body.data.registration.council.location).toBe('P.301');
        });
    });

    describe('3. PRE_DEFENSE requires report file only (slide/video optional before defense)', () => {
        test('submitPreDefenseArchive rejects 400 when only sourceCodeUrl/slideFileUrl is sent without a report file', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 101,
                studentId: 1001,
                status: 'DEFENSE_READY',
                topic: { id: 501, title: 'Đề tài A', mentorId: 301 },
            });

            const req = {
                params: { registrationId: '101' },
                body: { slideFileUrl: '/uploads/slide.pptx', sourceCodeUrl: 'https://github.com/demo/repo' },
                user: { id: 1001, role: 'STUDENT' },
                ip: '127.0.0.1',
            };
            const res = createMockRes();
            const next = jest.fn();

            await submitPreDefenseArchive(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.statusCode).toBe(400);
            expect(res.body.success).toBe(false);
        });

        test('submitPreDefenseArchive accepts reportPdfFileUrl in DEFENSE_READY and syncs DefenseDocumentVersion', async () => {
            prisma.topicRegistration.findUnique.mockResolvedValue({
                id: 101,
                studentId: 1001,
                status: 'DEFENSE_READY',
                topic: { id: 501, title: 'Đề tài A', mentorId: 301 },
            });
            prisma.projectArchive.upsert.mockResolvedValue({
                id: 88,
                registrationId: 101,
                phase: 'PRE_DEFENSE',
                status: 'SUBMITTED',
                reportFileUrl: '/uploads/bao-cao.pdf',
                reportPdfFileUrl: '/uploads/bao-cao.pdf',
            });
            prisma.defenseDocumentVersion.findFirst.mockResolvedValue(null);
            prisma.defenseDocumentVersion.create.mockResolvedValue({ id: 1 });

            const req = {
                params: { registrationId: '101' },
                body: { reportPdfFileUrl: '/uploads/bao-cao.pdf', reportPdfFileName: 'bao-cao.pdf' },
                user: { id: 1001, role: 'STUDENT' },
                ip: '127.0.0.1',
            };
            const res = createMockRes();
            const next = jest.fn();

            await submitPreDefenseArchive(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.statusCode).toBe(200);
            expect(prisma.defenseDocumentVersion.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        registrationId: 101,
                        documentType: 'REPORT_PDF',
                        fileUrl: '/uploads/bao-cao.pdf',
                        phase: 'PRE_DEFENSE',
                    }),
                }),
            );
        });

        test('buildArchiveDeadlineSummary marks PRE_DEFENSE complete with only report file, while POST_DEFENSE still requires 4/4', () => {
            const preSummary = buildArchiveDeadlineSummary(
                { status: 'DEFENSE_READY', defenseCouncil: { defenseDate: '2026-12-20T08:00:00Z' } },
                { phase: 'PRE_DEFENSE', reportPdfFileUrl: '/uploads/report.pdf' },
                new Date('2026-12-15T00:00:00Z'),
            );
            expect(preSummary.totalRequired).toBe(1);
            expect(preSummary.submittedCount).toBe(1);
            expect(preSummary.isComplete).toBe(true);
            expect(preSummary.missingTypes).toEqual([]);

            const postSummary = buildArchiveDeadlineSummary(
                { status: 'DEFENSE_PASSED', defenseCouncil: { defenseDate: '2026-12-20T08:00:00Z' } },
                { phase: 'POST_DEFENSE', reportPdfFileUrl: '/uploads/report.pdf' },
                new Date('2026-12-22T00:00:00Z'),
            );
            expect(postSummary.totalRequired).toBe(4);
            expect(postSummary.submittedCount).toBe(1);
            expect(postSummary.isComplete).toBe(false);
            expect(postSummary.missingTypes).toEqual(expect.arrayContaining(['REPORT_WORD', 'DEMO_VIDEO', 'SLIDE_PPTX']));
        });

        test('runDefenseAndArchivalSweep does NOT send pre-defense soft reminder when student already uploaded REPORT_PDF (without slide/video)', async () => {
            const mockDb = {
                topicRegistration: {
                    findMany: jest.fn().mockResolvedValue([
                        {
                            id: 101,
                            studentId: 1001,
                            status: 'DEFENSE_READY',
                            defenseCouncil: { defenseDate: new Date('2026-12-20T01:00:00Z') },
                            archive: { reportPdfFileUrl: '/uploads/report.pdf' },
                        },
                    ]),
                },
                defenseDocumentVersion: {
                    findMany: jest.fn().mockResolvedValue([{ documentType: 'REPORT_PDF' }]),
                },
                notification: {
                    findFirst: jest.fn().mockResolvedValue(null),
                    create: jest.fn(),
                },
            };

            // 2 days before defense (within [-3d, 0d) pre-defense soft reminder window)
            const result = await runDefenseAndArchivalSweep({ now: new Date('2026-12-18T05:00:00Z') }, { db: mockDb });
            expect(result.softRemindersSent).toBe(0);
            expect(mockDb.notification.create).not.toHaveBeenCalled();
        });

        test('buildStudentWorkState generates PRE_DEFENSE ready item at BM03_PASSED when no report file uploaded yet', () => {
            const state = buildStudentWorkState({
                registration: { id: 101, status: 'BM03_PASSED' },
                semester: { id: 1, defenseDate: new Date('2026-12-20T08:00:00Z') },
                archive: null,
                now: new Date('2026-12-10T08:00:00Z'),
            });

            const preDefenseItem = state.workItems.find((w) => w.kind === 'PRE_DEFENSE' && w.bucket === 'READY');
            expect(preDefenseItem).toBeDefined();
            expect(preDefenseItem.title).toBe('Nộp báo cáo trước buổi bảo vệ');
            expect(preDefenseItem.description).toContain('Bắt buộc nộp tệp báo cáo (PDF/Word)');
        });
    });
});

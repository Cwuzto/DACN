const { buildAdminDashboardActions } = require('../../src/services/adminDashboardActionsService');

const createMockDb = () => ({
    academicDelegation: {
        findMany: jest.fn().mockResolvedValue([]),
    },
    semester: {
        findUnique: jest.fn().mockResolvedValue({ id: 2, code: 'HK2', name: 'HK2' }),
    },
    topic: {
        findMany: jest.fn().mockResolvedValue([]),
    },
    topicRegistration: {
        findMany: jest.fn().mockResolvedValue([]),
    },
    defenseResultApproval: {
        findMany: jest.fn().mockResolvedValue([]),
    },
});

const fullAdminActor = {
    id: 1,
    role: 'ADMIN',
    department: 'CNTT',
    permissionGroups: ['GIAO_VU'],
    basePermissions: [
        'REPORT_VIEW',
        'TOPIC_REVIEW',
        'OUTLINE_COUNCIL_MANAGE',
        'BM02_REVIEW',
        'DEFENSE_COUNCIL_MANAGE',
        'RESULT_LOCK',
        'DEFENSE_RESULT_APPROVE',
        'RESULT_PUBLICATION_PUBLISH',
    ],
    permissions: [
        'REPORT_VIEW',
        'TOPIC_REVIEW',
        'OUTLINE_COUNCIL_MANAGE',
        'BM02_REVIEW',
        'DEFENSE_COUNCIL_MANAGE',
        'RESULT_LOCK',
        'DEFENSE_RESULT_APPROVE',
        'RESULT_PUBLICATION_PUBLISH',
    ],
    activeDelegations: [],
};

describe('adminDashboardActionsService - buildAdminDashboardActions', () => {
    test('counts only records in selected semesterId and never counts TopicRegistration.PENDING as TOPIC_REVIEW', async () => {
        const db = createMockDb();
        const pendingMentorRegistrations = 5;

        db.topic.findMany.mockImplementation(async ({ where }) => {
            if (where.semesterId === 1) {
                return [{ id: 10 }, { id: 11 }, { id: 12 }];
            }
            if (where.semesterId === 2) {
                return [{ id: 20 }];
            }
            return [];
        });

        db.topicRegistration.findMany.mockImplementation(async ({ where }) => {
            // Simulate outline council query
            if (where.status === 'BM01_SUBMITTED' && where.outlineCouncilId === null) {
                if (where.semesterId === 2) {
                    return [
                        { id: 201, updatedAt: new Date('2026-10-01T00:00:00Z') },
                        { id: 201, updatedAt: new Date('2026-10-01T00:00:00Z') }, // duplicate guard
                        { id: 202, updatedAt: new Date('2026-10-02T00:00:00Z') },
                    ];
                }
                return [{ id: 101 }, { id: 102 }, { id: 103 }];
            }
            // Simulate pending mentor registrations in semester 2 (must NOT be counted as TOPIC_REVIEW)
            if (where.status === 'PENDING') {
                return Array.from({ length: pendingMentorRegistrations }, (_, idx) => ({ id: 900 + idx }));
            }
            return [];
        });

        const result = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 2,
            db,
            now: new Date('2026-10-10T00:00:00Z'),
        });

        expect(result.semesterId).toBe(2);
        expect(result.items.find((x) => x.kind === 'TOPIC_REVIEW')?.count).toBe(1);
        expect(result.items.some((x) => x.kind === 'TOPIC_REVIEW' && x.count === pendingMentorRegistrations)).toBe(false);
        expect(result.items.find((x) => x.kind === 'OUTLINE_COUNCIL_ASSIGN')?.count).toBe(2);
        expect(result.items.find((x) => x.kind === 'OUTLINE_COUNCIL_ASSIGN')?.target).toBe('/admin/outline-councils?semesterId=2');
        expect(result.items.find((x) => x.kind === 'TOPIC_REVIEW')?.target).toBe('/admin/topics?status=PENDING&semesterId=2');
    });

    test('omits BM02_REVIEW when BM02 is not submitted (only BM01_PASSED / BM02_OPEN), and counts only submitted BM02', async () => {
        const db = createMockDb();

        db.topicRegistration.findMany.mockImplementation(async ({ where }) => {
            if (where?.status?.in?.includes('BM02_SUBMITTED')) {
                expect(where.status.in).not.toContain('BM01_PASSED');
                expect(where.status.in).not.toContain('BM02_OPEN');
                expect(where.status.in).not.toContain('BM02_NEEDS_REVISION');
                return [];
            }
            return [];
        });

        const resultEmpty = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 2,
            db,
        });

        expect(resultEmpty.items.some((x) => x.kind === 'BM02_REVIEW')).toBe(false);

        db.topicRegistration.findMany.mockImplementation(async ({ where }) => {
            if (where?.status?.in?.includes('BM02_SUBMITTED')) {
                return [
                    { id: 301, currentBM02Submission: { outcome: 'PENDING_REVIEW', revisionDeadlineAt: null } },
                    { id: 302, currentBM02Submission: { outcome: 'EXCEPTION_REVIEW', revisionDeadlineAt: null } },
                ];
            }
            return [];
        });

        const resultSubmitted = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 2,
            db,
        });

        const bm02Item = resultSubmitted.items.find((x) => x.kind === 'BM02_REVIEW');
        expect(bm02Item).toBeDefined();
        expect(bm02Item.count).toBe(2);
        expect(bm02Item.target).toContain('semesterId=2');
    });

    test('counts DEFENSE_COUNCIL_ALLOCATION only for DEFENSE_READY unassigned registrations and RESULT_* steps accurately', async () => {
        const db = createMockDb();

        db.topicRegistration.findMany.mockImplementation(async ({ where }) => {
            if (
                (where.status === 'DEFENSE_READY' || where?.status?.in?.includes('DEFENSE_READY'))
                && where.defenseCouncilId === null
                && where.councilId === null
            ) {
                return [{ id: 401 }, { id: 402 }];
            }
            if (where?.status?.in?.includes('AWAITING_SCORES')) {
                return [
                    { id: 501, defenseCouncil: { scoreBookLocked: false }, defenseResult: null, resultPublicationItems: [] },
                    { id: 502, defenseCouncil: { scoreBookLocked: true }, defenseResult: { scoreLocked: true }, resultPublicationItems: [] },
                ];
            }
            if (where.status === 'AWAITING_FINAL_APPROVAL') {
                return [
                    { id: 601, defenseCouncil: { scoreBookLocked: true }, defenseResult: { scoreLocked: true }, resultPublicationItems: [] },
                    { id: 602, defenseCouncil: { scoreBookLocked: false }, defenseResult: { scoreLocked: false }, resultPublicationItems: [] },
                ];
            }
            return [];
        });

        db.defenseResultApproval.findMany.mockResolvedValue([
            { id: 1, registrationId: 701, publicationItems: [] },
            { id: 2, registrationId: 701, publicationItems: [] }, // same registrationId
            { id: 3, registrationId: 702, publicationItems: [{ id: 99 }] }, // already published
        ]);

        const result = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 3,
            db,
        });

        expect(result.items.find((x) => x.kind === 'DEFENSE_COUNCIL_ALLOCATION')?.count).toBe(2);
        expect(result.items.find((x) => x.kind === 'RESULT_LOCK')?.count).toBe(1);
        expect(result.items.find((x) => x.kind === 'RESULT_APPROVE')?.count).toBe(1);
        expect(result.items.find((x) => x.kind === 'RESULT_PUBLISH')?.count).toBe(1);
    });

    test('omits items when actor lacks the required permission or report scope', async () => {
        const db = createMockDb();
        db.topic.findMany.mockResolvedValue([{ id: 1 }]);
        db.topicRegistration.findMany.mockResolvedValue([{ id: 10 }]);
        db.defenseResultApproval.findMany.mockResolvedValue([{ id: 1, registrationId: 99, publicationItems: [] }]);

        const limitedActor = {
            id: 2,
            role: 'LECTURER',
            department: 'CNTT',
            permissionGroups: ['TRUONG_BO_MON'],
            basePermissions: ['REPORT_VIEW', 'TOPIC_REVIEW'],
            permissions: ['REPORT_VIEW', 'TOPIC_REVIEW'],
            activeDelegations: [],
        };

        const limitedResult = await buildAdminDashboardActions({
            actor: limitedActor,
            semesterId: 2,
            db,
        });

        expect(limitedResult.items.map((x) => x.kind)).toEqual(['TOPIC_REVIEW']);
        expect(db.defenseResultApproval.findMany).not.toHaveBeenCalled();

        // Check department scope was applied on topic query
        expect(db.topic.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    semesterId: 2,
                    status: 'PENDING',
                    OR: expect.any(Array),
                }),
            })
        );

        const noScopeActor = {
            id: 3,
            role: 'LECTURER',
            department: 'CNTT',
            permissionGroups: [],
            basePermissions: ['TOPIC_REVIEW'],
            permissions: ['TOPIC_REVIEW'],
            activeDelegations: [],
        };

        const noScopeResult = await buildAdminDashboardActions({
            actor: noScopeActor,
            semesterId: 2,
            db,
        });

        expect(noScopeResult.items).toEqual([]);
    });

    test('orders earlier workflow steps ahead of later steps even when later step has larger count, and never marks null dueAt as OVERDUE', async () => {
        const db = createMockDb();
        db.topic.findMany.mockResolvedValue([{ id: 1 }]);
        db.defenseResultApproval.findMany.mockResolvedValue(
            Array.from({ length: 20 }, (_, i) => ({ id: i + 1, registrationId: 800 + i, publicationItems: [] }))
        );

        const result = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 2,
            db,
        });

        expect(result.items.map((x) => x.kind)).toEqual(['TOPIC_REVIEW', 'RESULT_PUBLISH']);
        for (const item of result.items) {
            if (!item.dueAt) {
                expect(item.priority).toBe('NORMAL');
            }
        }
    });

    test('returns empty items, roadmap, and checklist on missing actor or invalid semesterId', async () => {
        const resNoActor = await buildAdminDashboardActions({ actor: null, semesterId: 1 });
        expect(resNoActor).toEqual({ semesterId: 1, items: [], roadmap: [], checklist: [] });

        const resNoSem = await buildAdminDashboardActions({ actor: fullAdminActor, semesterId: null });
        expect(resNoSem).toEqual({ semesterId: null, items: [], roadmap: [], checklist: [] });
    });

    test('builds standardized 6-stage roadmap with accurate activeStep based on dates, registrationOpen, and statusCounts', async () => {
        const db = createMockDb();
        db.semester.findUnique.mockResolvedValue({
            id: 5,
            status: 'ONGOING',
            registrationOpen: false,
            startDate: new Date('2026-01-01T00:00:00Z'),
            registrationDeadline: new Date('2026-01-20T00:00:00Z'),
            outlineSubmissionOpenAt: new Date('2026-01-21T00:00:00Z'),
            outlineSubmissionDeadline: new Date('2026-02-10T00:00:00Z'),
            midtermReportDate: new Date('2026-03-15T00:00:00Z'),
            bm03MidtermEvaluationOpenAt: new Date('2026-03-10T00:00:00Z'),
            bm03FinalizationOpenAt: new Date('2026-04-20T00:00:00Z'),
            defenseDate: new Date('2026-05-15T00:00:00Z'),
            endDate: new Date('2026-05-30T00:00:00Z'),
        });
        db.topicRegistration.groupBy = jest.fn().mockResolvedValue([
            { status: 'APPROVED', _count: { id: 10 } },
        ]);

        // Now is 2026-02-01 -> past registrationDeadline & outlineSubmissionOpenAt -> activeStep = 2
        const resStep2 = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 5,
            db,
            now: new Date('2026-02-01T00:00:00Z'),
        });

        expect(resStep2.roadmap).toHaveLength(6);
        expect(resStep2.roadmap.map((s) => s.key)).toEqual([
            'REGISTRATION',
            'OUTLINE',
            'BM02_DECISION',
            'PROGRESS',
            'PRE_DEFENSE',
            'DEFENSE_ARCHIVE',
        ]);
        expect(resStep2.roadmap.map((s) => s.title)).toEqual([
            '1. Đăng ký đề tài',
            '2. Báo cáo đề cương',
            '3. Giao đề tài & Quyết định',
            '4. Thực hiện & Tiến độ',
            '5. Đánh giá trước bảo vệ',
            '6. Bảo vệ & Lưu chiểu',
        ]);
        expect(resStep2.roadmap.map((s) => s.state)).toEqual([
            'COMPLETED',
            'ACTIVE',
            'UPCOMING',
            'UPCOMING',
            'UPCOMING',
            'UPCOMING',
        ]);

        // Now is past endDate -> all 6 stages COMPLETED
        const resCompleted = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 5,
            db,
            now: new Date('2026-06-05T00:00:00Z'),
        });
        expect(resCompleted.roadmap.every((s) => s.state === 'COMPLETED')).toBe(true);
    });

    test('builds 8-item semester checklist with autoCompleted flags and metrics from DB counts', async () => {
        const db = createMockDb();
        db.semester.findUnique.mockResolvedValue({
            id: 7,
            status: 'ONGOING',
            registrationOpen: false,
            startDate: new Date('2026-01-01T00:00:00Z'),
            registrationDeadline: new Date('2026-01-20T00:00:00Z'),
            outlineSubmissionDeadline: new Date('2026-02-10T00:00:00Z'),
            endDate: new Date('2026-05-30T00:00:00Z'),
        });
        db.studentProjectEnrollment = { count: jest.fn().mockResolvedValue(42) };
        db.lecturerProjectAssignment = { count: jest.fn().mockResolvedValue(8) };
        db.council = {
            count: jest.fn().mockImplementation(async ({ where }) => {
                if (where.councilType === 'OUTLINE_REVIEW') {
                    return where.schedulePublishedAt ? 2 : 3;
                }
                if (where.councilType === 'DEFENSE_COUNCIL') {
                    return where.schedulePublishedAt ? 0 : 1;
                }
                return 0;
            }),
        };
        db.topicAssignmentDecision = { count: jest.fn().mockResolvedValue(1) };
        db.resultPublication = { count: jest.fn().mockResolvedValue(0) };

        const result = await buildAdminDashboardActions({
            actor: fullAdminActor,
            semesterId: 7,
            db,
            now: new Date('2026-02-05T00:00:00Z'),
        });

        expect(result.checklist).toHaveLength(8);
        const byKey = Object.fromEntries(result.checklist.map((item) => [item.key, item]));

        expect(byKey.configure_period.autoCompleted).toBe(true);
        expect(byKey.configure_period.target).toBe('/admin/project-periods/7');

        expect(byKey.enroll_and_assign.autoCompleted).toBe(true);
        expect(byKey.enroll_and_assign.metric).toBe('42 SV · 8 GV');
        expect(byKey.enroll_and_assign.target).toBe('/admin/project-periods/7?tab=enrollment');

        expect(byKey.close_registration.autoCompleted).toBe(true);
        expect(byKey.close_registration.target).toBe('/admin/topics');

        expect(byKey.setup_outline_councils.autoCompleted).toBe(true);
        expect(byKey.setup_outline_councils.metric).toBe('3 HĐ');

        expect(byKey.publish_outline_schedule.autoCompleted).toBe(true);
        expect(byKey.publish_outline_schedule.metric).toBe('2/3 HĐ đã công bố');

        expect(byKey.issue_assignment_decisions.autoCompleted).toBe(true);
        expect(byKey.issue_assignment_decisions.metric).toBe('1 QĐ');

        expect(byKey.setup_defense_councils.autoCompleted).toBe(false);
        expect(byKey.setup_defense_councils.metric).toBe('1 HĐ');

        expect(byKey.publish_results_and_archive.autoCompleted).toBe(false);
        expect(byKey.publish_results_and_archive.target).toBe('/admin/grading');
    });
});

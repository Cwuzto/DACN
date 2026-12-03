const {
    resolveNextMilestoneByStatus,
    resolveLecturerSemester,
    buildMentorOverview,
} = require('../../src/services/lecturerOverviewService');

describe('lecturerOverviewService', () => {
    const fixedNow = new Date('2026-11-17T10:00:00.000Z');

    const makeMockDb = () => ({
        semester: {
            findFirst: jest.fn(),
            findUnique: jest.fn(),
        },
        topic: {
            count: jest.fn().mockResolvedValue(2),
            findFirst: jest.fn(),
        },
        topicRegistration: {
            count: jest.fn().mockResolvedValue(2),
            findFirst: jest.fn(),
            findMany: jest.fn().mockResolvedValue([]),
        },
        submission: {
            count: jest.fn().mockResolvedValue(0),
            findMany: jest.fn().mockResolvedValue([]),
        },
        task: {
            count: jest.fn().mockResolvedValue(0),
            findMany: jest.fn().mockResolvedValue([]),
        },
        bM02AAdjustmentRequest: {
            findMany: jest.fn().mockResolvedValue([]),
        },
        topicTitleAdjustment: {
            findMany: jest.fn().mockResolvedValue([]),
        },
        notification: {
            findMany: jest.fn().mockResolvedValue([]),
        },
    });

    describe('resolveLecturerSemester', () => {
        it('throws 400 when requestedSemesterId has invalid format', async () => {
            const db = makeMockDb();
            await expect(
                resolveLecturerSemester({ actorId: 77, requestedSemesterId: 'abc', db })
            ).rejects.toMatchObject({ statusCode: 400 });

            await expect(
                resolveLecturerSemester({ actorId: 77, requestedSemesterId: '-3', db })
            ).rejects.toMatchObject({ statusCode: 400 });
        });

        it('throws 403 when requested semester is not viewable (e.g. DRAFT)', async () => {
            const db = makeMockDb();
            db.semester.findUnique.mockResolvedValue({
                id: 99,
                name: 'HK Nháp',
                status: 'DRAFT',
            });

            await expect(
                resolveLecturerSemester({ actorId: 77, requestedSemesterId: '99', db })
            ).rejects.toMatchObject({ statusCode: 403 });
        });

        it('returns requested semester when valid and viewable', async () => {
            const db = makeMockDb();
            const sem = { id: 10, name: 'HK1 2026-2027', status: 'ONGOING' };
            db.semester.findUnique.mockResolvedValue(sem);

            const result = await resolveLecturerSemester({
                actorId: 77,
                requestedSemesterId: '10',
                db,
            });
            expect(result).toEqual(sem);
            expect(db.semester.findUnique).toHaveBeenCalledWith(
                expect.objectContaining({
                    select: expect.objectContaining({
                        outlineSubmissionDeadline: true,
                    }),
                })
            );
        });
    });

    describe('buildMentorOverview', () => {
        it('filters by mentor & semester, uses real counts for >5 pending submissions, and produces MENTOR attentionItems without fake metrics', async () => {
            const db = makeMockDb();

            const mentorRegsInSem10 = [
                {
                    id: 101,
                    semesterId: 10,
                    status: 'PENDING',
                    createdAt: new Date('2026-11-10T08:00:00.000Z'),
                    studentId: 1001,
                    student: { id: 1001, fullName: 'Nguyễn Văn A', code: 'SV001' },
                    topic: { id: 501, title: 'Đề tài A', mentorId: 77 },
                    tasks: [],
                    bm04Evaluation: null,
                },
                {
                    id: 102,
                    semesterId: 10,
                    status: 'BM01_RESUBMITTED',
                    createdAt: new Date('2026-11-12T08:00:00.000Z'),
                    studentId: 1002,
                    student: { id: 1002, fullName: 'Trần Thị B', code: 'SV002' },
                    topic: { id: 502, title: 'Đề tài B', mentorId: 77 },
                    tasks: [
                        {
                            id: 301,
                            title: 'Nộp chương 2',
                            dueDate: new Date('2026-11-18T10:00:00.000Z'),
                            status: 'PENDING',
                        },
                    ],
                    bm04Evaluation: null,
                },
            ];

            db.topicRegistration.findMany.mockResolvedValue(mentorRegsInSem10);
            db.submission.count.mockResolvedValue(6);
            db.submission.findMany.mockResolvedValue(
                Array.from({ length: 5 }, (_, idx) => ({
                    id: 900 + idx,
                    fileName: `report-${idx + 1}.pdf`,
                    submittedAt: new Date('2026-11-16T09:00:00.000Z'),
                    student: { id: 1002, fullName: 'Trần Thị B', code: 'SV002' },
                    task: { id: 301, title: `Nhiệm vụ ${idx + 1}` },
                    registration: { id: 102, topic: { title: 'Đề tài B' } },
                }))
            );
            db.bM02AAdjustmentRequest.findMany.mockResolvedValue([
                {
                    id: 401,
                    registrationId: 102,
                    status: 'PENDING_ADVISOR',
                    currentVersionNumber: 1,
                    titleAdjustmentDeadline: new Date('2026-11-16T08:00:00.000Z'), // overdue relative to fixedNow
                    registration: {
                        id: 102,
                        student: { fullName: 'Trần Thị B', code: 'SV002' },
                        topic: { title: 'Đề tài B' },
                    },
                    versions: [
                        { versionNumber: 1, proposedTitle: 'Đề tài B (đổi tên)' },
                    ],
                },
            ]);
            db.task.count.mockResolvedValue(1);

            const result = await buildMentorOverview({
                actorId: 77,
                semesterId: 10,
                now: fixedNow,
                db,
            });

            // Verify query scoped to mentorId and semesterId
            expect(db.topicRegistration.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        semesterId: 10,
                        topic: { mentorId: 77 },
                    }),
                })
            );
            expect(db.bM02AAdjustmentRequest.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: {
                        status: 'PENDING_ADVISOR',
                        registration: {
                            semesterId: 10,
                            topic: { mentorId: 77 },
                        },
                    },
                })
            );
            expect(db.topicTitleAdjustment.findMany).not.toHaveBeenCalled();

            expect(result.mentorSummary).toEqual({
                supervisedCount: 1,
                maxStudents: 10,
                pendingFeedbackCount: 6,
                pendingRegistrationsCount: 1,
                pendingStudentProposalsCount: 0,
                actionableCount: 9, // 6 submissions + 1 PENDING reg + 1 BM01_RESUBMITTED + 1 BM02-A adjustment
                upcomingDeadlineCount: 1,
            });

            expect(result.students).toHaveLength(2);
            expect(result.students.map((s) => s.registrationId)).toEqual([101, 102]);
            expect(result.students[0]).not.toHaveProperty('progress', 82);
            expect(result.students[0]).not.toHaveProperty('progress', 75);
            expect(result.students[0].bm02aRequestId).toBeNull();
            expect(result.students[0].allowedActions).not.toContain('REVIEW_TITLE_ADJUSTMENT');
            expect(result.students[1].bm02aRequestId).toBe(401);
            expect(result.students[1].allowedActions).toContain('REVIEW_TITLE_ADJUSTMENT');

            expect(result.attentionItems.length).toBeGreaterThanOrEqual(4);
            for (const item of result.attentionItems) {
                expect(item.source).toBe('MENTOR');
                expect(item.target).toMatch(/^\/lecturer\//);
                expect(item.isActionable).toBe(true);
            }

            const overdueAdjustment = result.attentionItems.find(
                (i) => i.kind === 'TITLE_ADJUSTMENT_PENDING'
            );
            expect(overdueAdjustment).toBeDefined();
            expect(overdueAdjustment).toMatchObject({
                id: 'mentor-bm02a-401',
                kind: 'TITLE_ADJUSTMENT_PENDING',
                requestId: 401,
                registrationId: 102,
                target: '/lecturer/title-adjustments?requestId=401',
                allowedAction: 'REVIEW_TITLE_ADJUSTMENT',
                priority: 'OVERDUE',
            });
        });

        it('does not mix PENDING_DEPARTMENT_APPROVAL BM02-A requests into mentor queue', async () => {
            const db = makeMockDb();
            db.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 102,
                    semesterId: 10,
                    status: 'APPROVED',
                    createdAt: new Date('2026-11-12T08:00:00.000Z'),
                    studentId: 1002,
                    student: { id: 1002, fullName: 'Trần Thị B', code: 'SV002' },
                    topic: { id: 502, title: 'Đề tài B', mentorId: 77 },
                    tasks: [],
                },
            ]);
            db.bM02AAdjustmentRequest.findMany.mockResolvedValue([
                {
                    id: 402,
                    registrationId: 102,
                    status: 'PENDING_DEPARTMENT_APPROVAL',
                    currentVersionNumber: 1,
                    titleAdjustmentDeadline: new Date('2026-11-20T08:00:00.000Z'),
                    registration: {
                        id: 102,
                        student: { fullName: 'Trần Thị B', code: 'SV002' },
                        topic: { title: 'Đề tài B' },
                    },
                    versions: [{ versionNumber: 1, proposedTitle: 'Tên mới' }],
                },
            ]);

            const result = await buildMentorOverview({
                actorId: 77,
                semesterId: 10,
                now: fixedNow,
                db,
            });

            expect(result.attentionItems.filter((i) => i.kind === 'TITLE_ADJUSTMENT_PENDING')).toHaveLength(0);
            expect(result.students[0].bm02aRequestId).toBeNull();
            expect(result.students[0].allowedActions).not.toContain('REVIEW_TITLE_ADJUSTMENT');
        });

        it('populates watchItems only for APPROVED registrations without BM01, computes deadlineState without fake dates, and batch-queries lastReminderAt', async () => {
            const db = makeMockDb();
            const deadline = new Date('2026-11-18T10:00:00.000Z'); // fixedNow is 2026-11-17T10:00:00Z -> ON_TRACK
            db.semester.findUnique.mockResolvedValue({
                id: 10,
                outlineSubmissionDeadline: deadline,
            });

            db.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 101,
                    semesterId: 10,
                    status: 'APPROVED',
                    createdAt: new Date('2026-11-10T08:00:00.000Z'),
                    studentId: 1001,
                    student: { id: 1001, fullName: 'Nguyễn Văn A', code: 'SV001' },
                    topic: { id: 501, title: 'Đề tài A', mentorId: 77 },
                    tasks: [],
                    bm01Evaluations: [],
                },
                {
                    id: 102,
                    semesterId: 10,
                    status: 'APPROVED',
                    createdAt: new Date('2026-11-11T08:00:00.000Z'),
                    studentId: 1002,
                    student: { id: 1002, fullName: 'Trần Thị B', code: 'SV002' },
                    topic: { id: 502, title: 'Đề tài B', mentorId: 77 },
                    tasks: [],
                    bm01Evaluations: [],
                },
                {
                    id: 103,
                    semesterId: 10,
                    status: 'BM01_SUBMITTED',
                    createdAt: new Date('2026-11-12T08:00:00.000Z'),
                    studentId: 1003,
                    student: { id: 1003, fullName: 'Lê Văn C', code: 'SV003' },
                    topic: { id: 503, title: 'Đề tài C', mentorId: 77 },
                    tasks: [],
                    bm01Evaluations: [],
                },
                {
                    id: 104,
                    semesterId: 10,
                    status: 'PENDING',
                    createdAt: new Date('2026-11-13T08:00:00.000Z'),
                    studentId: 1004,
                    student: { id: 1004, fullName: 'Phạm Thị D', code: 'SV004' },
                    topic: { id: 504, title: 'Đề tài D', mentorId: 77 },
                    tasks: [],
                    bm01Evaluations: [],
                },
            ]);

            db.notification.findMany.mockResolvedValue([
                {
                    id: 1,
                    userId: 1001,
                    dedupeKey: 'bm01:BEFORE_48H:101:2026-11-18T10:00:00.000Z',
                    createdAt: new Date('2026-11-16T10:00:00.000Z'),
                },
                {
                    id: 2,
                    userId: 1001,
                    dedupeKey: 'bm01:OVERDUE:101:2026-11-18T10:00:00.000Z',
                    createdAt: new Date('2026-11-17T09:00:00.000Z'),
                },
            ]);

            const result = await buildMentorOverview({
                actorId: 77,
                semesterId: 10,
                now: fixedNow,
                db,
            });

            expect(result.watchItems.map((x) => x.registrationId)).toEqual([101, 102]);
            expect(result.watchItems[0]).toEqual({
                kind: 'BM01_NOT_SUBMITTED',
                registrationId: 101,
                studentId: 1001,
                studentName: 'Nguyễn Văn A',
                studentCode: 'SV001',
                topicTitle: 'Đề tài A',
                dueAt: deadline,
                deadlineState: 'ON_TRACK',
                lastReminderAt: new Date('2026-11-17T09:00:00.000Z'),
                target: '/lecturer/students/101',
            });
            expect(result.watchItems[1]).toMatchObject({
                registrationId: 102,
                deadlineState: 'ON_TRACK',
                lastReminderAt: null,
                target: '/lecturer/students/102',
            });

            // BM01_SUBMITTED is reviewed by the Outline Council (not mentor todo), and BM01_NOT_SUBMITTED is never in attentionItems
            expect(result.attentionItems.filter((x) => x.registrationId === 103 && x.kind === 'BM01_REVIEW_PENDING')).toHaveLength(0);
            expect(result.attentionItems.filter((x) => x.kind === 'BM01_NOT_SUBMITTED')).toHaveLength(0);

            // Batch query only once for all watchItems (no N+1)
            expect(db.notification.findMany).toHaveBeenCalledTimes(1);
        });

        it('sets dueAt=null and deadlineState=NO_DEADLINE when outlineSubmissionDeadline is null, and OVERDUE when now >= dueAt', async () => {
            const db = makeMockDb();
            db.topicRegistration.findMany.mockResolvedValue([
                {
                    id: 201,
                    semesterId: 10,
                    status: 'APPROVED',
                    createdAt: new Date('2026-11-10T08:00:00.000Z'),
                    studentId: 2001,
                    student: { id: 2001, fullName: 'SV Null', code: 'SV201' },
                    topic: { id: 601, title: 'Đề tài Null', mentorId: 77 },
                    tasks: [],
                },
            ]);

            db.semester.findUnique.mockResolvedValueOnce({
                id: 10,
                outlineSubmissionDeadline: null,
            });
            const noDeadlineResult = await buildMentorOverview({
                actorId: 77,
                semesterId: 10,
                now: fixedNow,
                db,
            });
            expect(noDeadlineResult.watchItems[0].dueAt).toBeNull();
            expect(noDeadlineResult.watchItems[0].deadlineState).toBe('NO_DEADLINE');

            const pastDeadline = new Date('2026-11-17T10:00:00.000Z'); // equal to fixedNow -> OVERDUE
            db.semester.findUnique.mockResolvedValueOnce({
                id: 10,
                outlineSubmissionDeadline: pastDeadline,
            });
            const overdueResult = await buildMentorOverview({
                actorId: 77,
                semesterId: 10,
                now: fixedNow,
                db,
            });
            expect(overdueResult.watchItems[0].dueAt).toEqual(pastDeadline);
            expect(overdueResult.watchItems[0].deadlineState).toBe('OVERDUE');
        });
    });

    describe('resolveNextMilestoneByStatus', () => {
        const staleBm01Task = {
            id: 1,
            taskType: 'BM01_INITIAL_SUBMISSION',
            title: 'BM01 - Đề cương chi tiết đồ án',
            dueDate: new Date('2026-09-10T00:00:00.000Z'),
            status: 'PENDING',
        };

        it('never leaks stale BM01 task/deadline for DEFENSE_PASSED or COMPLETED students', () => {
            expect(
                resolveNextMilestoneByStatus({ status: 'DEFENSE_PASSED', tasks: [staleBm01Task] })
            ).toEqual({
                nextMilestone: 'Hoàn thiện hồ sơ lưu chiểu sau bảo vệ',
                nextMilestoneAt: null,
            });

            expect(
                resolveNextMilestoneByStatus({ status: 'COMPLETED', tasks: [staleBm01Task] })
            ).toEqual({
                nextMilestone: null,
                nextMilestoneAt: null,
            });
        });

        it('maps each lifecycle status accurately and keeps BM01 dueDate only during BM01 stage', () => {
            const sem = { outlineSubmissionDeadline: new Date('2026-09-15T00:00:00.000Z') };

            expect(resolveNextMilestoneByStatus({ status: 'PENDING', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Chờ GVHD duyệt đăng ký',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'MENTOR_APPROVED', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Nộp & thẩm định Đề cương đề tài ĐATN',
                nextMilestoneAt: staleBm01Task.dueDate,
            });
            expect(resolveNextMilestoneByStatus({ status: 'BM01_SUBMITTED', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Chờ Hội đồng thẩm định Đề cương đề tài ĐATN',
                nextMilestoneAt: staleBm01Task.dueDate,
            });
            expect(resolveNextMilestoneByStatus({ status: 'BM01_PASSED', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'BM02 - Hoàn thiện đơn giao đề tài',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'BM02_APPROVED', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Ban hành Quyết định giao đề tài',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'IN_PROGRESS_BM03', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Theo dõi tiến độ & đánh giá',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'BM03_SIGNATURE_PENDING', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Chờ sinh viên xác nhận Phiếu theo dõi tiến độ',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'BM04_REVIEW', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Phiếu nhận xét của GVHD',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'DEFENSE_READY', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Bảo vệ trước Hội đồng',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'AWAITING_FINAL_APPROVAL', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Chờ phê duyệt kết quả bảo vệ',
                nextMilestoneAt: null,
            });
            expect(resolveNextMilestoneByStatus({ status: 'DEFENSE_FAILED', tasks: [staleBm01Task] }, sem)).toEqual({
                nextMilestone: 'Không đạt bảo vệ',
                nextMilestoneAt: null,
            });
        });
    });
});


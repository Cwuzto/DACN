jest.mock('../../src/services/notificationService', () => ({
    safeNotify: jest.fn().mockResolvedValue({ ok: true, created: { id: 1 } }),
    safeNotifyMany: jest.fn().mockResolvedValue({ ok: true, count: 0 }),
}));

const { safeNotify } = require('../../src/services/notificationService');
const { buildCouncilAttention } = require('../../src/services/councilAttentionSource');
const {
    notifyCouncilMembersAssigned,
    notifyCouncilMemberRemoved,
    notifyOutlineSchedulePublished,
} = require('../../src/services/councilNotificationHelper');

describe('councilAttentionSource & councilNotificationHelper', () => {
    const fixedNow = new Date('2026-11-17T10:00:00.000Z');

    beforeEach(() => {
        jest.clearAllMocks();
        safeNotify.mockResolvedValue({ ok: true, created: { id: 1 } });
    });

    describe('buildCouncilAttention', () => {
        it('returns empty array safely when db does not expose councilMember (backward compatible)', async () => {
            const items = await buildCouncilAttention({
                actor: { id: 77 },
                semesterId: 10,
                now: fixedNow,
                db: {},
            });
            expect(items).toEqual([]);
        });

        it('creates OUTLINE_COUNCIL_REVIEW_PENDING for BM01_SUBMITTED and BM01_RESUBMITTED pointing to /lecturer/outline-evaluations', async () => {
            const db = {
                councilMember: {
                    findMany: jest.fn().mockResolvedValue([
                        {
                            lecturerId: 77,
                            roleInCouncil: 'CHAIRMAN',
                            isActive: true,
                            isScoringMember: true,
                            council: {
                                id: 101,
                                name: 'HĐ Đề cương 1',
                                councilType: 'OUTLINE_REVIEW',
                                location: 'P.301',
                                defenseDate: new Date('2026-11-25T08:00:00.000Z'),
                                scoreBookLocked: false,
                            },
                        },
                        {
                            lecturerId: 77,
                            roleInCouncil: 'SECRETARY',
                            isActive: true,
                            isScoringMember: true,
                            council: {
                                id: 102,
                                name: 'HĐ Đề cương 2',
                                councilType: 'OUTLINE_REVIEW',
                                location: 'P.302',
                                defenseDate: new Date('2026-11-25T08:00:00.000Z'),
                                scoreBookLocked: false,
                            },
                        },
                    ]),
                },
                topicRegistration: {
                    findMany: jest.fn()
                        .mockResolvedValueOnce([
                            { id: 1, status: 'BM01_SUBMITTED' },
                            { id: 2, status: 'BM01_RESUBMITTED' },
                        ])
                        .mockResolvedValueOnce([
                            { id: 3, status: 'BM01_RESUBMITTED' },
                        ]),
                },
            };

            const items = await buildCouncilAttention({
                actor: { id: 77 },
                semesterId: 10,
                now: fixedNow,
                db,
            });

            expect(items).toHaveLength(2);
            expect(items[0]).toMatchObject({
                id: 'council-outline-101',
                source: 'OUTLINE_COUNCIL',
                kind: 'OUTLINE_COUNCIL_REVIEW_PENDING',
                title: 'Thẩm định đề cương (2 hồ sơ): HĐ Đề cương 1',
                resourceId: 101,
                priority: 'HIGH', // resubPendingCount > 0 escalates to HIGH
                isActionable: true,
                target: '/lecturer/outline-evaluations',
                allowedAction: 'REVIEW_OUTLINE_COUNCIL',
            });
            expect(items[0].description).toContain('Chủ tịch Hội đồng');
            expect(items[0].description).toContain('P.301');

            expect(items[1]).toMatchObject({
                id: 'council-outline-102',
                source: 'OUTLINE_COUNCIL',
                kind: 'OUTLINE_COUNCIL_REVIEW_PENDING',
                title: 'Phê duyệt đề cương nộp lại (1 hồ sơ): HĐ Đề cương 2',
                resourceId: 102,
                priority: 'HIGH',
                isActionable: true,
                target: '/lecturer/outline-evaluations',
                allowedAction: 'REVIEW_OUTLINE_COUNCIL',
            });
            expect(items[1].description).toContain('Thư ký Hội đồng');
        });

        it('creates DEFENSE_COUNCIL_GRADING_PENDING when unscored students remain and skips when all scored', async () => {
            const db = {
                councilMember: {
                    findMany: jest.fn().mockResolvedValue([
                        {
                            lecturerId: 88,
                            roleInCouncil: 'REVIEWER',
                            isActive: true,
                            isScoringMember: true,
                            council: {
                                id: 201,
                                name: 'HĐ Bảo vệ 1',
                                councilType: 'DEFENSE_COUNCIL',
                                location: 'A201',
                                defenseDate: new Date('2026-11-18T08:00:00.000Z'), // <= 72h => HIGH
                                scoreBookLocked: false,
                            },
                        },
                        {
                            lecturerId: 88,
                            roleInCouncil: 'MEMBER',
                            isActive: true,
                            isScoringMember: true,
                            council: {
                                id: 202,
                                name: 'HĐ Bảo vệ 2 (Đã chấm đủ)',
                                councilType: 'DEFENSE_COUNCIL',
                                location: 'A202',
                                defenseDate: new Date('2026-11-16T08:00:00.000Z'),
                                scoreBookLocked: false,
                            },
                        },
                        {
                            lecturerId: 88,
                            roleInCouncil: 'CHAIRMAN',
                            isActive: true,
                            isScoringMember: true,
                            council: {
                                id: 203,
                                name: 'HĐ Bảo vệ 3 (Đã khóa sổ)',
                                councilType: 'DEFENSE_COUNCIL',
                                location: 'A203',
                                defenseDate: new Date('2026-11-16T08:00:00.000Z'),
                                scoreBookLocked: true,
                            },
                        },
                    ]),
                },
                topicRegistration: {
                    findMany: jest.fn()
                        .mockResolvedValueOnce([{ id: 501 }, { id: 502 }, { id: 503 }])
                        .mockResolvedValueOnce([{ id: 601 }, { id: 602 }]),
                },
                defenseMemberScore: {
                    findMany: jest.fn()
                        .mockResolvedValueOnce([{ registrationId: 501 }]) // 2 unscored in council 201
                        .mockResolvedValueOnce([{ registrationId: 601 }, { registrationId: 602 }]), // 0 unscored in council 202
                },
            };

            const items = await buildCouncilAttention({
                actor: { id: 88 },
                semesterId: 10,
                now: fixedNow,
                db,
            });

            expect(items).toHaveLength(1);
            expect(items[0]).toMatchObject({
                id: 'council-defense-201',
                source: 'DEFENSE_COUNCIL',
                kind: 'DEFENSE_COUNCIL_GRADING_PENDING',
                title: 'Chấm điểm bảo vệ (2 sinh viên): HĐ Bảo vệ 1',
                resourceId: 201,
                priority: 'HIGH',
                isActionable: true,
                target: '/lecturer/grading',
                allowedAction: 'GRADE_DEFENSE_COUNCIL',
            });
            expect(items[0].description).toContain('Phản biện viên');
            expect(items[0].description).toContain('A201');
        });

        it('marks overdue defense/outline council items as URGENT', async () => {
            const db = {
                councilMember: {
                    findMany: jest.fn().mockResolvedValue([
                        {
                            lecturerId: 99,
                            roleInCouncil: 'CHAIRMAN',
                            isActive: true,
                            isScoringMember: true,
                            council: {
                                id: 301,
                                name: 'HĐ Bảo vệ Quá Hạn',
                                councilType: 'DEFENSE_COUNCIL',
                                location: 'B101',
                                defenseDate: new Date('2026-11-15T08:00:00.000Z'),
                                scoreBookLocked: false,
                            },
                        },
                    ]),
                },
                topicRegistration: {
                    findMany: jest.fn().mockResolvedValue([{ id: 701 }]),
                },
                defenseMemberScore: {
                    findMany: jest.fn().mockResolvedValue([]),
                },
            };

            const items = await buildCouncilAttention({
                actor: { id: 99 },
                semesterId: 10,
                now: fixedNow,
                db,
            });

            expect(items).toHaveLength(1);
            expect(items[0].priority).toBe('URGENT');
        });
    });

    describe('councilNotificationHelper', () => {
        it('notifies members with Vietnamese role labels, correct referenceUrl, and dedupes by lecturerId', async () => {
            const res = await notifyCouncilMembersAssigned({
                council: {
                    id: 10,
                    name: 'Hội đồng Xét duyệt Đề cương 1',
                    councilType: 'OUTLINE_REVIEW',
                    location: 'P.405',
                    defenseDate: new Date('2026-11-20T08:30:00.000Z'),
                },
                members: [
                    { lecturerId: 1, roleInCouncil: 'CHAIRMAN' },
                    { lecturerId: 2, roleInCouncil: 'SECRETARY' },
                    { lecturerId: 3, roleInCouncil: 'REVIEWER' },
                    { lecturerId: 1, roleInCouncil: 'MEMBER' }, // duplicate lecturerId should be deduped
                ],
            });

            expect(res).toMatchObject({ ok: true, notifiedCount: 3 });
            expect(safeNotify).toHaveBeenCalledTimes(3);

            expect(safeNotify).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({
                    userId: 1,
                    type: 'DEFENSE',
                    referenceUrl: '/lecturer/outline-evaluations',
                    title: 'Bạn được phân công tham gia Hội đồng Xét duyệt Đề cương: Hội đồng Xét duyệt Đề cương 1',
                    content: expect.stringContaining('Vai trò: Chủ tịch Hội đồng.'),
                }),
                'councilNotificationHelper:assigned'
            );

            expect(safeNotify).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({
                    userId: 2,
                    content: expect.stringContaining('Vai trò: Thư ký Hội đồng.'),
                }),
                'councilNotificationHelper:assigned'
            );

            expect(safeNotify).toHaveBeenNthCalledWith(
                3,
                expect.objectContaining({
                    userId: 3,
                    content: expect.stringContaining('Vai trò: Phản biện viên.'),
                }),
                'councilNotificationHelper:assigned'
            );
        });

        it('uses /lecturer/grading for DEFENSE_COUNCIL and sends removal / schedule published notifications safely', async () => {
            await notifyCouncilMembersAssigned({
                council: {
                    id: 20,
                    name: 'HĐ Bảo vệ 1',
                    councilType: 'DEFENSE_COUNCIL',
                },
                members: [{ lecturerId: 11, roleInCouncil: 'MEMBER' }],
            });

            expect(safeNotify).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 11,
                    type: 'DEFENSE',
                    referenceUrl: '/lecturer/grading',
                    content: expect.stringContaining('Vai trò: Phản biện viên.'),
                }),
                'councilNotificationHelper:assigned'
            );

            await notifyCouncilMemberRemoved({
                council: {
                    id: 20,
                    name: 'HĐ Bảo vệ 1',
                    councilType: 'DEFENSE_COUNCIL',
                },
                lecturerId: 12,
                roleInCouncil: 'REVIEWER',
                reason: 'Bận công tác',
            });

            expect(safeNotify).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 12,
                    type: 'DEFENSE',
                    referenceUrl: '/lecturer/grading',
                    content: expect.stringContaining('Bận công tác'),
                }),
                'councilNotificationHelper:removed'
            );

            await notifyOutlineSchedulePublished({
                council: {
                    id: 30,
                    name: 'HĐ Đề cương 3',
                    councilType: 'OUTLINE_REVIEW',
                    location: 'P.101',
                    defenseDate: new Date('2026-12-01T09:00:00.000Z'),
                },
                members: [{ lecturerId: 15, roleInCouncil: 'CHAIRMAN' }],
            });

            expect(safeNotify).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: 15,
                    type: 'DEFENSE',
                    referenceUrl: '/lecturer/outline-evaluations',
                    title: 'Công bố lịch Hội đồng Xét duyệt Đề cương: HĐ Đề cương 3',
                }),
                'councilNotificationHelper:outlineSchedulePublished'
            );
        });
    });
});

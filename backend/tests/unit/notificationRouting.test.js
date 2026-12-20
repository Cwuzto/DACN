jest.mock('../../src/config/database', () => ({
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
    },
    academicDelegation: {
        findMany: jest.fn(),
    },
    notification: {
        create: jest.fn(),
        createMany: jest.fn(),
        count: jest.fn(),
        findMany: jest.fn(),
    },
}));

jest.mock('../../src/services/realtimeNotificationHub', () => ({
    emitNotificationToUser: jest.fn(),
    emitNotificationToUsers: jest.fn(),
}));

const prisma = require('../../src/config/database');
const { emitNotificationToUser, emitNotificationToUsers } = require('../../src/services/realtimeNotificationHub');
const { safeNotify, safeNotifyMany } = require('../../src/services/notificationService');
const {
    resolveAcademicRecipientUserIds,
    resolveTechnicalAdminUserIds,
    resolveStopReviewRecipients,
    resolveDefenseResultApproverUserIds,
} = require('../../src/services/notificationRoutingService');
const {
    getMyNotifications,
    getNotificationHistory,
    sendBroadcastNotification,
} = require('../../src/controllers/notificationController');

describe('Notification Routing & Delivery Refactor', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('resolveStopReviewRecipients never includes ADMIN role and resolves active AcademicDelegation', async () => {
        prisma.user.findMany.mockResolvedValue([
            { id: 139, department: 'Công Nghệ Thông Tin', permissionGroups: [{ permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } }] },
        ]);
        prisma.academicDelegation.findMany.mockResolvedValue([
            { delegateeId: 182, department: 'Công Nghệ Thông Tin' },
        ]);

        const ids = await resolveStopReviewRecipients({ excludeUserIds: [170] });

        expect(prisma.user.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    isActive: true,
                    role: 'LECTURER',
                }),
            }),
        );
        expect(ids).toEqual([139, 182]);
    });

    test('resolveDefenseResultApproverUserIds uses canonical DEFENSE_RESULT_APPROVE and never queries ADMIN', async () => {
        prisma.user.findMany.mockResolvedValue([
            { id: 139, department: 'Công Nghệ Thông Tin', permissionGroups: [{ permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } }] },
        ]);
        prisma.academicDelegation.findMany.mockResolvedValue([]);

        const ids = await resolveDefenseResultApproverUserIds();

        const queryStr = JSON.stringify(prisma.user.findMany.mock.calls[0][0]);
        expect(queryStr).toContain('"DEFENSE_RESULT_APPROVE"');
        expect(queryStr).not.toContain('"RESULT_APPROVE"');
        expect(queryStr).not.toContain('"ADMIN"');
        expect(ids).toEqual([139]);
    });

    test('resolveTechnicalAdminUserIds strictly targets active ADMIN accounts', async () => {
        prisma.user.findMany.mockResolvedValue([{ id: 1 }]);
        const ids = await resolveTechnicalAdminUserIds();
        expect(prisma.user.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ isActive: true, role: 'ADMIN' }),
            }),
        );
        expect(ids).toEqual([1]);
    });

    test('resolveAcademicRecipientUserIds respects excludeUserIds across groups and delegations', async () => {
        prisma.user.findMany.mockResolvedValue([
            { id: 10, department: 'Công Nghệ Thông Tin', permissionGroups: [{ permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' } }] },
        ]);
        prisma.academicDelegation.findMany.mockResolvedValue([
            { delegateeId: 10, department: 'Công Nghệ Thông Tin' },
            { delegateeId: 20, department: 'Mạng Máy tính' },
            { delegateeId: 30, department: 'Công Nghệ Thông Tin' },
        ]);

        const ids = await resolveAcademicRecipientUserIds({
            permissionCodes: ['BM02_REVIEW'],
            department: 'Công Nghệ Thông Tin',
            excludeUserIds: [10],
        });

        expect(ids).toEqual([30]);
    });

    test('safeNotify normalizes invalid type like INFO instead of failing enum validation', async () => {
        prisma.notification.create.mockResolvedValue({
            id: 99,
            userId: 5,
            title: 'Test',
            content: 'Body',
            type: 'SYSTEM',
        });

        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const res = await safeNotify({ userId: 5, title: 'Test', content: 'Body', type: 'INFO' }, 'unitTest');
        warnSpy.mockRestore();

        expect(res.ok).toBe(true);
        expect(prisma.notification.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ type: 'SYSTEM' }),
        });
    });

    test('safeNotifyMany emits distinct personalized WebSocket payloads per group instead of broadcasting validRows[0]', async () => {
        prisma.notification.createMany.mockResolvedValue({ count: 2 });

        await safeNotifyMany([
            { userId: 11, title: 'A', content: 'Hello Mentor 11', type: 'DEFENSE', referenceUrl: '/lecturer/students' },
            { userId: 12, title: 'B', content: 'Hello Mentor 12', type: 'DEFENSE', referenceUrl: '/lecturer/students' },
        ], 'batchTest');

        expect(emitNotificationToUsers).not.toHaveBeenCalled();
        expect(emitNotificationToUser).toHaveBeenCalledTimes(2);
        expect(emitNotificationToUser).toHaveBeenCalledWith(11, expect.objectContaining({ userId: 11, title: 'A', content: 'Hello Mentor 11' }));
        expect(emitNotificationToUser).toHaveBeenCalledWith(12, expect.objectContaining({ userId: 12, title: 'B', content: 'Hello Mentor 12' }));
    });

    test('getNotificationHistory queries only broadcast:* dedupeKeys and preserves exact audience', async () => {
        const now = new Date('2026-12-04T02:00:00.000Z');
        prisma.notification.findMany.mockResolvedValue([
            {
                id: 1,
                userId: 140,
                title: 'Thông báo chung',
                content: 'Nội dung',
                type: 'SYSTEM',
                dedupeKey: 'broadcast:batch123:SPECIFIC_USERS:u:140',
                isRead: false,
                createdAt: now,
                user: { id: 140, role: 'STUDENT' },
            },
        ]);

        const req = {};
        const res = { json: jest.fn() };
        const next = jest.fn();
        await getNotificationHistory(req, res, next);

        expect(prisma.notification.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { dedupeKey: { startsWith: 'broadcast:' } },
            }),
        );
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            data: [
                expect.objectContaining({
                    id: 'broadcast:batch123',
                    audience: 'SPECIFIC_USERS',
                    totalAudience: 1,
                }),
            ],
        });
    });

    test('getMyNotifications computes unreadCount via full DB count query', async () => {
        prisma.notification.findMany.mockResolvedValue([{ id: 1, isRead: true }]);
        prisma.notification.count.mockResolvedValue(42);

        const req = { user: { id: 7 }, query: {} };
        const res = { json: jest.fn() };
        const next = jest.fn();
        await getMyNotifications(req, res, next);

        expect(prisma.notification.count).toHaveBeenCalledWith({ where: { userId: 7, isRead: false } });
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ unreadCount: 42 }));
    });

    test('sendBroadcastNotification tags dedupeKey with broadcast batchId and audience', async () => {
        prisma.user.findMany.mockResolvedValue([{ id: 10 }, { id: 11 }]);
        prisma.notification.createMany.mockResolvedValue({ count: 2 });

        const req = {
            body: {
                title: 'Lịch nghỉ lễ',
                content: 'Thông báo nghỉ',
                audience: 'SPECIFIC_USERS',
                targetUserIds: [10, 11],
                type: 'SYSTEM',
            },
        };
        const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
        const next = jest.fn();

        await sendBroadcastNotification(req, res, next);

        expect(res.status).toHaveBeenCalledWith(201);
        const insertedRows = prisma.notification.createMany.mock.calls[0][0].data;
        expect(insertedRows).toHaveLength(2);
        expect(insertedRows[0].dedupeKey).toMatch(/^broadcast:[^:]+:SPECIFIC_USERS:u:10$/);
        expect(insertedRows[1].dedupeKey).toMatch(/^broadcast:[^:]+:SPECIFIC_USERS:u:11$/);
    });
});


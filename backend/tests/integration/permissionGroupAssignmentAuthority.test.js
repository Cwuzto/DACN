const mockPrisma = {
    user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        count: jest.fn(),
    },
    permissionGroup: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
    },
    permission: {
        findMany: jest.fn(),
    },
    permissionGroupPermission: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
        findMany: jest.fn(),
    },
    userPermissionGroup: {
        findMany: jest.fn(),
        deleteMany: jest.fn(),
        createMany: jest.fn(),
    },
    topicRegistration: {
        findMany: jest.fn().mockResolvedValue([]),
    },
    auditLog: {
        create: jest.fn(),
    },
    $transaction: jest.fn((callback) => callback(mockPrisma)),
};

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('jsonwebtoken', () => ({
    verify: jest.fn(),
    sign: jest.fn().mockReturnValue('mock-token'),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const { DEFAULT_GROUPS } = require('../../src/constants/permissions');

const buildGroupRecord = (id, code, name, isSystem = true) => {
    const def = DEFAULT_GROUPS.find((g) => g.code === code);
    return {
        id,
        code,
        name,
        description: def?.description || name,
        isSystem,
        permissions: (def?.permissions || []).map((permCode) => ({
            permission: { code: permCode },
        })),
        _count: { users: 1 },
    };
};

const GROUPS = {
    GVHD: buildGroupRecord(1, 'GVHD', 'Giảng viên hướng dẫn'),
    VIEN_TRUONG: buildGroupRecord(2, 'VIEN_TRUONG', 'Viện trưởng'),
    GIAO_VU: buildGroupRecord(3, 'GIAO_VU', 'Giáo vụ'),
    QUAN_TRI_VIEN: buildGroupRecord(4, 'QUAN_TRI_VIEN', 'Quản trị viên'),
};

const makeActor = ({ id, role, groupCode }) => {
    const group = GROUPS[groupCode];
    return {
        id,
        role,
        code: `${role}_${id}`,
        email: `${groupCode.toLowerCase()}_${id}@tdmu.edu.vn`,
        fullName: `Actor ${groupCode}`,
        isActive: true,
        permissionVersion: 1,
        permissionGroups: [{ permissionGroup: group }],
        councilMembers: [],
    };
};

describe('Extended Option A: Bootstrap VIEN_TRUONG, Admin revoke GVHD, VIEN_TRUONG user management & capability metadata', () => {
    const ADMIN_ACTOR = makeActor({ id: 1, role: 'ADMIN', groupCode: 'QUAN_TRI_VIEN' });
    const VIEN_TRUONG_ACTOR = makeActor({ id: 2, role: 'LECTURER', groupCode: 'VIEN_TRUONG' });

    let usersById;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'extended-option-a-secret';
        mockPrisma.$transaction.mockImplementation((cb) => cb(mockPrisma));

        usersById = {
            1: ADMIN_ACTOR,
            2: VIEN_TRUONG_ACTOR,
            10: {
                id: 10,
                role: 'LECTURER',
                code: 'GV010',
                fullName: 'Giảng viên 10',
                email: 'gv010@tdmu.edu.vn',
                isActive: true,
                permissionVersion: 1,
                permissionGroups: [{ permissionGroup: GROUPS.GVHD }],
            },
            11: {
                id: 11,
                role: 'LECTURER',
                code: 'GV011',
                fullName: 'Giảng viên 11 (chưa có nhóm)',
                email: 'gv011@tdmu.edu.vn',
                isActive: true,
                permissionVersion: 1,
                permissionGroups: [],
            },
            12: {
                id: 12,
                role: 'LECTURER',
                code: 'GV012',
                fullName: 'Giáo vụ 12',
                email: 'gv012@tdmu.edu.vn',
                isActive: true,
                permissionVersion: 1,
                permissionGroups: [{ permissionGroup: GROUPS.GIAO_VU }],
            },
            13: {
                id: 13,
                role: 'LECTURER',
                code: 'GV013',
                fullName: 'Viện trưởng + GVHD',
                email: 'gv013@tdmu.edu.vn',
                isActive: true,
                permissionVersion: 1,
                permissionGroups: [
                    { permissionGroup: GROUPS.VIEN_TRUONG },
                    { permissionGroup: GROUPS.GVHD },
                ],
            },
            14: {
                id: 14,
                role: 'ADMIN',
                code: 'AD014',
                fullName: 'Admin phụ',
                email: 'ad014@tdmu.edu.vn',
                isActive: true,
                permissionVersion: 1,
                permissionGroups: [],
            },
        };

        jwt.verify.mockImplementation((token) => {
            if (token === 'admin-token') return { userId: 1, role: 'ADMIN', permissionVersion: 1 };
            if (token === 'vt-token') return { userId: 2, role: 'LECTURER', permissionVersion: 1 };
            throw new Error('Invalid token');
        });

        mockPrisma.user.findUnique.mockImplementation(async ({ where }) => usersById[where.id] || null);
        mockPrisma.user.findMany.mockResolvedValue([usersById[10]]);
        mockPrisma.user.count.mockResolvedValue(1);
        mockPrisma.user.update.mockResolvedValue({ id: 10 });
        mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });
        mockPrisma.userPermissionGroup.deleteMany.mockResolvedValue({ count: 1 });
        mockPrisma.userPermissionGroup.createMany.mockResolvedValue({ count: 1 });
        mockPrisma.permissionGroup.findMany.mockImplementation(async ({ where } = {}) => {
            const all = Object.values(GROUPS);
            if (where?.id?.in) {
                return all.filter((g) => where.id.in.includes(g.id));
            }
            return all;
        });
        mockPrisma.permissionGroup.findUnique.mockImplementation(async ({ where }) => {
            return Object.values(GROUPS).find((g) => g.id === where.id || g.code === where.code) || null;
        });
    });

    describe('1. Bootstrap VIEN_TRUONG', () => {
        test('Admin can assign VIEN_TRUONG to a LECTURER when activeVienTruongCount === 0 (200 OK)', async () => {
            mockPrisma.user.count.mockResolvedValue(0);

            const res = await request(app)
                .post('/api/users/11/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.VIEN_TRUONG.id] });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(mockPrisma.userPermissionGroup.createMany).toHaveBeenCalledWith({
                data: [{ userId: 11, permissionGroupId: GROUPS.VIEN_TRUONG.id }],
            });
        });

        test('Admin is blocked (403) from assigning VIEN_TRUONG when activeVienTruongCount >= 1', async () => {
            mockPrisma.user.count.mockResolvedValue(1);

            const res = await request(app)
                .post('/api/users/11/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.VIEN_TRUONG.id] });

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT');
        });

        test('Admin is blocked (403) from bootstrapping VIEN_TRUONG onto an ADMIN user even when count === 0', async () => {
            mockPrisma.user.count.mockResolvedValue(0);

            const res = await request(app)
                .post('/api/users/14/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.VIEN_TRUONG.id] });

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT');
        });

        test('Admin is blocked (403) from removing VIEN_TRUONG from an existing VIEN_TRUONG', async () => {
            const res = await request(app)
                .post('/api/users/13/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.GVHD.id] });

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT');
        });
    });

    describe('2. Admin can revoke GVHD only (cannot add GVHD, cannot touch GIAO_VU, cannot edit GVHD matrix)', () => {
        test('Admin can remove GVHD from a LECTURER who currently has GVHD (200 OK)', async () => {
            const res = await request(app)
                .post('/api/users/10/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [] });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(mockPrisma.userPermissionGroup.deleteMany).toHaveBeenCalledWith({ where: { userId: 10 } });
        });

        test('Admin can remove GVHD while keeping unchanged VIEN_TRUONG intact (200 OK)', async () => {
            const res = await request(app)
                .post('/api/users/13/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.VIEN_TRUONG.id] });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
        });

        test('Admin is blocked (403) from adding GVHD to a LECTURER who does not have GVHD', async () => {
            const res = await request(app)
                .post('/api/users/11/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.GVHD.id] });

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT');
        });

        test('Admin is blocked (403) from adding GIAO_VU to a LECTURER', async () => {
            const res = await request(app)
                .post('/api/users/11/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [GROUPS.GIAO_VU.id] });

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT');
        });

        test('Admin is blocked (403) from removing GIAO_VU from a LECTURER', async () => {
            const res = await request(app)
                .post('/api/users/12/permission-groups')
                .set('Authorization', 'Bearer admin-token')
                .send({ groupIds: [] });

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT');
        });

        test('Admin is still blocked (403) from modifying permissions inside GVHD group', async () => {
            const res = await request(app)
                .put(`/api/permissions/permission-groups/${GROUPS.GVHD.id}`)
                .set('Authorization', 'Bearer admin-token')
                .send({
                    name: 'GVHD',
                    permissionCodes: ['LECTURER_DIRECTORY_VIEW'],
                });

            expect(res.status).toBe(403);
        });
    });

    describe('3. VIEN_TRUONG user management & academic group assignment', () => {
        test('DEFAULT_GROUPS VIEN_TRUONG includes VIEW_USERS and excludes USER_MANAGE', () => {
            const vtGroup = DEFAULT_GROUPS.find((g) => g.code === 'VIEN_TRUONG');
            expect(vtGroup.permissions).toContain('VIEW_USERS');
            expect(vtGroup.permissions).not.toContain('USER_MANAGE');
        });

        test('VIEN_TRUONG can list users (GET /api/users) and view user permissions', async () => {
            const listRes = await request(app)
                .get('/api/users')
                .set('Authorization', 'Bearer vt-token');
            expect(listRes.status).toBe(200);

            const permRes = await request(app)
                .get('/api/users/10/permissions')
                .set('Authorization', 'Bearer vt-token');
            expect(permRes.status).toBe(200);
        });

        test('VIEN_TRUONG can assign GIAO_VU and GVHD to a LECTURER (200 OK)', async () => {
            const res = await request(app)
                .post('/api/users/11/permission-groups')
                .set('Authorization', 'Bearer vt-token')
                .send({ groupIds: [GROUPS.GVHD.id, GROUPS.GIAO_VU.id] });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
        });

        test('VIEN_TRUONG is blocked (403) from assigning QUAN_TRI_VIEN', async () => {
            const res = await request(app)
                .post('/api/users/14/permission-groups')
                .set('Authorization', 'Bearer vt-token')
                .send({ groupIds: [GROUPS.QUAN_TRI_VIEN.id] });

            expect(res.status).toBe(403);
        });
    });

    describe('4. Capability metadata on GET /api/permissions/permission-groups', () => {
        test('returns bootstrap metadata for Admin when activeVienTruongCount === 0', async () => {
            mockPrisma.user.count.mockResolvedValue(0);

            const res = await request(app)
                .get('/api/permissions/permission-groups')
                .set('Authorization', 'Bearer admin-token');

            expect(res.status).toBe(200);
            expect(res.body.meta).toEqual({
                canBootstrapVienTruong: true,
                activeVienTruongCount: 0,
                hasAcademicAuthority: false,
                hasTechnicalAuthority: true,
            });

            const byCode = Object.fromEntries(res.body.data.map((g) => [g.code, g]));
            expect(byCode.VIEN_TRUONG).toMatchObject({ canAssign: true, canRemove: false });
            expect(byCode.GVHD).toMatchObject({ canAssign: false, canRemove: true });
            expect(byCode.GIAO_VU).toMatchObject({ canAssign: false, canRemove: false });
            expect(byCode.QUAN_TRI_VIEN).toMatchObject({ canAssign: false, canRemove: false });
        });

        test('returns locked VIEN_TRUONG metadata for Admin when activeVienTruongCount >= 1', async () => {
            mockPrisma.user.count.mockResolvedValue(1);

            const res = await request(app)
                .get('/api/permissions/permission-groups')
                .set('Authorization', 'Bearer admin-token');

            expect(res.status).toBe(200);
            expect(res.body.meta.canBootstrapVienTruong).toBe(false);

            const byCode = Object.fromEntries(res.body.data.map((g) => [g.code, g]));
            expect(byCode.VIEN_TRUONG).toMatchObject({ canAssign: false, canRemove: false });
            expect(byCode.GVHD).toMatchObject({ canAssign: false, canRemove: true });
            expect(byCode.GIAO_VU).toMatchObject({ canAssign: false, canRemove: false });
            expect(byCode.QUAN_TRI_VIEN).toMatchObject({ canAssign: false, canRemove: false });
        });

        test('returns academic capability metadata for VIEN_TRUONG', async () => {
            const res = await request(app)
                .get('/api/permissions/permission-groups')
                .set('Authorization', 'Bearer vt-token');

            expect(res.status).toBe(200);
            expect(res.body.meta).toMatchObject({
                hasAcademicAuthority: true,
                hasTechnicalAuthority: false,
            });

            const byCode = Object.fromEntries(res.body.data.map((g) => [g.code, g]));
            expect(byCode.VIEN_TRUONG).toMatchObject({ canAssign: true, canRemove: true });
            expect(byCode.GVHD).toMatchObject({ canAssign: true, canRemove: true });
            expect(byCode.GIAO_VU).toMatchObject({ canAssign: true, canRemove: true });
            expect(byCode.QUAN_TRI_VIEN).toMatchObject({ canAssign: false, canRemove: false });
        });
    });
});


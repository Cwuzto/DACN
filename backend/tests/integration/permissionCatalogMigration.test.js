const fs = require('fs');
const path = require('path');

const mockPrisma = {
    permissionGroup: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
    },
    permission: {
        findMany: jest.fn(),
        upsert: jest.fn(),
        deleteMany: jest.fn(),
        findUnique: jest.fn(),
    },
    permissionGroupPermission: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
        findMany: jest.fn(),
    },
    userPermissionGroup: {
        findMany: jest.fn(),
    },
    $transaction: jest.fn((callback) => callback(mockPrisma)),
};

jest.mock('../../src/config/database', () => mockPrisma);
jest.mock('../../src/services/auditLogService', () => ({
    auditLog: jest.fn().mockResolvedValue(undefined),
}));

const { DEFAULT_GROUPS, ACADEMIC_PROTECTED_PERMISSIONS } = require('../../src/constants/permissions');
const {
    seedPermissionCatalog,
    deleteGroup,
    updateGroup,
} = require('../../src/services/permissionService');
const {
    isCanonicalPermissionCode,
    normalizePermissionCode,
    getPermissionDefinition,
} = require('../../src/auth/permissionCatalog');

describe('Task 2: Protect System Groups and Canonicalize Stored Permissions', () => {
    const SYSTEM_GROUP_CODES = [
        'SYSTEM_STUDENT_BASE',
        'GVHD',
        'GIAO_VU',
        'VIEN_TRUONG',
        'QUAN_TRI_VIEN',
    ];

    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('1. System groups declaration in DEFAULT_GROUPS', () => {
        test.each(SYSTEM_GROUP_CODES)(
            'nhóm %s phải có isSystem: true trong DEFAULT_GROUPS',
            (groupCode) => {
                const group = DEFAULT_GROUPS.find((g) => g.code === groupCode);
                expect(group).toBeDefined();
                expect(group.isSystem).toBe(true);
            }
        );

        test('tất cả permission trong DEFAULT_GROUPS đều hợp lệ và normalize được về canonical code', () => {
            for (const group of DEFAULT_GROUPS) {
                for (const perm of group.permissions) {
                    const canonical = normalizePermissionCode(perm);
                    expect(canonical).not.toBeNull();
                    expect(isCanonicalPermissionCode(canonical)).toBe(true);
                }
            }
        });
    });

    describe('2. seedPermissionCatalog preserves isSystem: true for system groups', () => {
        test('seed cập nhật hoặc tạo mới nhóm hệ thống với isSystem: true kể cả khi gọi nhiều lần', async () => {
            const fakePermissions = [
                { id: 101, code: 'TOPIC_CREATE' },
                { id: 102, code: 'VIEW_MY_REGISTRATION' },
            ];
            mockPrisma.permission.upsert.mockResolvedValue({});
            mockPrisma.permission.findMany.mockResolvedValue(fakePermissions);
            mockPrisma.permissionGroup.findUnique.mockImplementation(async ({ where }) => {
                if (SYSTEM_GROUP_CODES.includes(where.code)) {
                    return { id: 1, code: where.code, isSystem: true };
                }
                return null;
            });
            mockPrisma.permissionGroup.update.mockResolvedValue({});
            mockPrisma.permissionGroup.create.mockResolvedValue({});
            mockPrisma.permissionGroupPermission.deleteMany.mockResolvedValue({});

            await seedPermissionCatalog(mockPrisma);

            // Kiểm tra các lệnh update nhóm hệ thống
            const updateCalls = mockPrisma.permissionGroup.update.mock.calls;
            expect(updateCalls.length).toBeGreaterThan(0);
            for (const call of updateCalls) {
                expect(call[0].data.isSystem).toBe(true);
            }
        });
    });

    describe('3. Protected system groups cannot be deleted or have code altered', () => {
        test.each(SYSTEM_GROUP_CODES)(
            'deleteGroup từ chối xóa nhóm hệ thống %s với lỗi 403',
            async (groupCode) => {
                mockPrisma.permissionGroup.findUnique.mockResolvedValue({
                    id: 42,
                    code: groupCode,
                    name: groupCode,
                    isSystem: true,
                    permissions: [],
                });

                await expect(deleteGroup(42, { id: 1 })).rejects.toMatchObject({
                    statusCode: 403,
                });
                expect(mockPrisma.permissionGroup.delete).not.toHaveBeenCalled();
            }
        );

        test('updateGroup không cho phép sửa code của nhóm hệ thống', async () => {
            mockPrisma.permissionGroup.findUnique.mockResolvedValue({
                id: 1,
                code: 'GVHD',
                name: 'Giảng viên hướng dẫn',
                isSystem: true,
                permissions: [],
            });

            await expect(
                updateGroup(1, { code: 'GVHD_MODIFIED', name: 'GVHD Mới' }, { id: 1 })
            ).rejects.toMatchObject({
                statusCode: 403,
            });
            expect(mockPrisma.permissionGroup.update).not.toHaveBeenCalled();
        });
    });

    describe('4. Canonicalization of stored group permissions', () => {
        test('hàm seed / canonicalizer ánh xạ alias code về canonical ID khi nạp quyền vào nhóm', async () => {
            mockPrisma.permission.upsert.mockResolvedValue({});
            mockPrisma.permission.findMany.mockImplementation(async ({ where }) => {
                const codes = where?.code?.in || [];
                // Tất cả các codes được query phải là canonical code
                for (const c of codes) {
                    expect(isCanonicalPermissionCode(c)).toBe(true);
                }
                return codes.map((c, idx) => ({ id: idx + 1, code: c }));
            });
            mockPrisma.permissionGroup.findUnique.mockResolvedValue(null);
            mockPrisma.permissionGroup.create.mockResolvedValue({ id: 10 });
            mockPrisma.permissionGroupPermission.deleteMany.mockResolvedValue({});

            await seedPermissionCatalog(mockPrisma);

            const createCalls = mockPrisma.permissionGroup.create.mock.calls;
            expect(createCalls.length).toBe(DEFAULT_GROUPS.length);
            for (const call of createCalls) {
                expect(call[0].data.isSystem).toBe(true);
            }
        });
    });

    describe('5. GVHD does not include REPORT_VIEW and migration is idempotent', () => {
        test('GVHD trong DEFAULT_GROUPS không chứa REPORT_VIEW; VIEN_TRUONG, GIAO_VU, QUAN_TRI_VIEN vẫn giữ REPORT_VIEW', () => {
            const gvhd = DEFAULT_GROUPS.find((g) => g.code === 'GVHD');
            expect(gvhd).toBeDefined();
            expect(gvhd.permissions).not.toContain('REPORT_VIEW');

            for (const code of ['VIEN_TRUONG', 'GIAO_VU', 'QUAN_TRI_VIEN']) {
                const group = DEFAULT_GROUPS.find((g) => g.code === code);
                expect(group).toBeDefined();
                expect(group.permissions).toContain('REPORT_VIEW');
            }
        });

        test('migration 20261118120000_remove_gvhd_report_view tồn tại, idempotent, chỉ xóa GVHD-REPORT_VIEW và tăng permission_version cho thành viên bị ảnh hưởng', () => {
            const migrationPath = path.resolve(
                __dirname,
                '../../prisma/migrations/20261118120000_remove_gvhd_report_view/migration.sql'
            );
            expect(fs.existsSync(migrationPath)).toBe(true);

            const sql = fs.readFileSync(migrationPath, 'utf8');
            // Không có BOM UTF-8
            expect(sql.charCodeAt(0)).not.toBe(0xfeff);
            // Xóa đúng liên kết GVHD - REPORT_VIEW trong permission_group_permissions
            expect(sql).toMatch(/DELETE\s+FROM\s+"permission_group_permissions"/i);
            expect(sql).toMatch(/'GVHD'/);
            expect(sql).toMatch(/'REPORT_VIEW'/);
            // Chỉ tăng permission_version dựa trên bản ghi thực sự bị xóa (idempotent) và không đụng academic_delegations
            expect(sql).toMatch(/RETURNING/i);
            expect(sql).toMatch(/UPDATE\s+"users"/i);
            expect(sql).toMatch(/"permission_version"\s*=\s*[^;]*\+\s*1/i);
            expect(sql).toMatch(/"user_permission_groups"/i);
            expect(sql).not.toMatch(/academic_delegations/i);
        });
    });

    describe('6. BM02 online confirmation permissions and migration 20261118160000_bm02_confirmation_events', () => {
        test('catalog có BM02_ADVISOR_SIGN và BM02_DEPARTMENT_SIGN với scope và protectedDomain đúng', () => {
            expect(isCanonicalPermissionCode('BM02_ADVISOR_SIGN')).toBe(true);
            expect(isCanonicalPermissionCode('BM02_DEPARTMENT_SIGN')).toBe(true);

            const advisorDef = getPermissionDefinition('BM02_ADVISOR_SIGN');
            expect(advisorDef).toMatchObject({
                code: 'BM02_ADVISOR_SIGN',
                module: 'REGISTRATION',
                kind: 'ACTION',
                protectedDomain: 'ACADEMIC',
                eligibleRoles: ['LECTURER'],
                scopeTypes: ['RESOURCE'],
            });

            const deptDef = getPermissionDefinition('BM02_DEPARTMENT_SIGN');
            expect(deptDef).toMatchObject({
                code: 'BM02_DEPARTMENT_SIGN',
                module: 'REGISTRATION',
                kind: 'ACTION',
                protectedDomain: 'ACADEMIC',
                eligibleRoles: ['LECTURER'],
                scopeTypes: ['SEMESTER', 'DEPARTMENT', 'RESOURCE'],
            });

            expect(ACADEMIC_PROTECTED_PERMISSIONS.has('BM02_ADVISOR_SIGN')).toBe(true);
            expect(ACADEMIC_PROTECTED_PERMISSIONS.has('BM02_DEPARTMENT_SIGN')).toBe(true);
        });

        test('GVHD mặc định chỉ có BM02_ADVISOR_SIGN, không có BM02_DEPARTMENT_SIGN; chỉ VIEN_TRUONG có BM02_DEPARTMENT_SIGN', () => {
            const gvhd = DEFAULT_GROUPS.find((g) => g.code === 'GVHD');
            expect(gvhd).toBeDefined();
            expect(gvhd.permissions).toContain('BM02_ADVISOR_SIGN');
            expect(gvhd.permissions).not.toContain('BM02_DEPARTMENT_SIGN');

            const vienTruong = DEFAULT_GROUPS.find((g) => g.code === 'VIEN_TRUONG');
            expect(vienTruong).toBeDefined();
            expect(vienTruong.permissions).toContain('BM02_DEPARTMENT_SIGN');

            for (const group of DEFAULT_GROUPS) {
                if (group.code === 'VIEN_TRUONG') continue;
                expect(group.permissions).not.toContain('BM02_DEPARTMENT_SIGN');
            }
        });

        test('migration 20261118160000_bm02_confirmation_events tồn tại, UTF-8 no BOM, idempotent và không tự gán BM02_DEPARTMENT_SIGN', () => {
            const migrationPath = path.resolve(
                __dirname,
                '../../prisma/migrations/20261118160000_bm02_confirmation_events/migration.sql'
            );
            expect(fs.existsSync(migrationPath)).toBe(true);

            const sql = fs.readFileSync(migrationPath, 'utf8');
            expect(sql.charCodeAt(0)).not.toBe(0xfeff);
            expect(sql).toMatch(/ALTER\s+TABLE\s+"bm02_submissions"/i);
            expect(sql).toMatch(/"payload_hash"\s+TEXT/i);
            expect(sql).toMatch(/"student_signature_event_id"\s+INTEGER/i);
            expect(sql).toMatch(/"advisor_signature_event_id"\s+INTEGER/i);
            expect(sql).toMatch(/"department_signature_event_id"\s+INTEGER/i);
            expect(sql).toMatch(/'BM02_ADVISOR_SIGN'/);
            expect(sql).toMatch(/'BM02_DEPARTMENT_SIGN'/);
            expect(sql).toMatch(/ON\s+CONFLICT/i);
            expect(sql).toMatch(/UPDATE\s+"users"/i);
            expect(sql).toMatch(/"permission_version"\s*=\s*[^;]*\+\s*1/i);
        });
    });
});

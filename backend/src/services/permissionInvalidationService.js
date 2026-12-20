const EventEmitter = require('events');
const prismaDefault = require('../config/database');
const {
    ACADEMIC_PROTECTED_PERMISSIONS,
    TECHNICAL_PERMISSIONS,
} = require('../constants/permissions');
const { normalizePermissionCode } = require('../auth/permissionCatalog');
const { clearAuthCache } = require('../auth/capabilityResolver');

const permissionEventEmitter = new EventEmitter();

const ACADEMIC_GROUP_CODES = Object.freeze(['GIAM_DOC_CHUONG_TRINH', 'GVHD', 'THU_KY']);

/**
 * Kiểm tra thẩm quyền chỉnh sửa ma trận quyền / nhóm quyền.
 * Admin kỹ thuật chỉ sửa quyền kỹ thuật, không tự ý sửa quyền học thuật.
 * Ngoại lệ hợp lệ trong phạm vi gán nhóm cho user (isUserGroupAssignment = true):
 * - Admin (PERMISSION_GROUP_MANAGE) được phép khởi tạo Giám đốc chương trình đầu tiên (bootstrap GIAM_DOC_CHUONG_TRINH)
 *   khi hệ thống chưa có tài khoản GIAM_DOC_CHUONG_TRINH nào đang hoạt động và đối tượng là LECTURER.
 * - Admin (PERMISSION_GROUP_MANAGE) được phép tước (gỡ) nhóm GVHD khỏi tài khoản Giảng viên hiện tại,
 *   nhưng không được thêm mới GVHD và không được sửa cấu trúc quyền của nhóm GVHD.
 *
 * @param {Object} options
 * @param {Object} options.actor - User thực hiện thao tác
 * @param {string[]} [options.addedCodes] - Danh sách quyền thêm mới
 * @param {string[]} [options.removedCodes] - Danh sách quyền bị gỡ
 * @param {Array<Object|string>} [options.targetGroups] - Danh sách nhóm quyền bị tác động
 * @param {string[]} [options.addedGroupCodes] - Danh sách mã nhóm được thêm vào user
 * @param {string[]} [options.removedGroupCodes] - Danh sách mã nhóm bị gỡ khỏi user
 * @param {boolean} [options.allowProgramDirectorBootstrap] - Cho phép Admin gán GIAM_DOC_CHUONG_TRINH khi bootstrap
 * @param {boolean} [options.isUserGroupAssignment] - true khi gọi từ setUserGroups
 */
const assertPermissionMutationAuthority = ({
    actor,
    addedCodes = [],
    removedCodes = [],
    targetGroups = [],
    addedGroupCodes = [],
    removedGroupCodes = [],
    allowProgramDirectorBootstrap = false,
    isUserGroupAssignment = false,
} = {}) => {
    const actorPermissions = actor?.permissions || [];
    const hasAcademicAuthority = actorPermissions.includes('PERMISSION_ASSIGN_ACADEMIC');
    const hasTechnicalAuthority = actorPermissions.includes('PERMISSION_GROUP_MANAGE');

    if (isUserGroupAssignment) {
        const addedGroups = [...new Set((addedGroupCodes || []).filter(Boolean))];
        const removedGroups = [...new Set((removedGroupCodes || []).filter(Boolean))];
        const groupByCode = new Map(
            (targetGroups || [])
                .filter((g) => g && typeof g === 'object' && g.code)
                .map((g) => [g.code, g])
        );

        const groupHasAcademicProtectedPerms = (groupCode) => {
            const group = groupByCode.get(groupCode);
            if (!group || !Array.isArray(group.permissions)) return false;
            return group.permissions.some((p) => {
                const rawCode = p.permission?.code || p.code;
                if (!rawCode || TECHNICAL_PERMISSIONS.includes(rawCode)) return false;
                const normalized = normalizePermissionCode(rawCode) || rawCode;
                return ACADEMIC_PROTECTED_PERMISSIONS.includes(normalized);
            });
        };

        for (const groupCode of addedGroups) {
            if (ACADEMIC_GROUP_CODES.includes(groupCode)) {
                const canBootstrapThis = groupCode === 'GIAM_DOC_CHUONG_TRINH' && allowProgramDirectorBootstrap && hasTechnicalAuthority;
                if (!hasAcademicAuthority && !canBootstrapThis) {
                    const error = new Error(
                        groupCode === 'GIAM_DOC_CHUONG_TRINH'
                            ? 'Quản trị viên kỹ thuật không được phép gán nhóm Giám đốc chương trình khi hệ thống đã có Giám đốc chương trình đang hoạt động hoặc đối tượng không phải Giảng viên.'
                            : `Quản trị viên kỹ thuật không được phép gán nhóm quyền học thuật (${groupCode}).`
                    );
                    error.statusCode = 403;
                    error.code = 'FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT';
                    error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    throw error;
                }
            } else {
                if (!hasTechnicalAuthority) {
                    const error = new Error('Không có quyền quản lý nhóm quyền kỹ thuật.');
                    error.statusCode = 403;
                    error.code = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    throw error;
                }
                if (groupHasAcademicProtectedPerms(groupCode) && !hasAcademicAuthority) {
                    const error = new Error('Quản trị viên kỹ thuật không được phép gán nhóm chứa quyền học thuật được bảo vệ.');
                    error.statusCode = 403;
                    error.code = 'FORBIDDEN_ACADEMIC_PERMISSION_MODIFICATION';
                    error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    throw error;
                }
            }
        }

        for (const groupCode of removedGroups) {
            if (ACADEMIC_GROUP_CODES.includes(groupCode)) {
                const canAdminRevokeGvhd = groupCode === 'GVHD' && hasTechnicalAuthority;
                if (!hasAcademicAuthority && !canAdminRevokeGvhd) {
                    const error = new Error(`Quản trị viên kỹ thuật không được phép gỡ nhóm quyền học thuật (${groupCode}).`);
                    error.statusCode = 403;
                    error.code = 'FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT';
                    error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    throw error;
                }
            } else {
                if (!hasTechnicalAuthority) {
                    const error = new Error('Không có quyền quản lý nhóm quyền kỹ thuật.');
                    error.statusCode = 403;
                    error.code = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    throw error;
                }
                if (groupHasAcademicProtectedPerms(groupCode) && !hasAcademicAuthority) {
                    const error = new Error('Quản trị viên kỹ thuật không được phép gỡ nhóm chứa quyền học thuật được bảo vệ.');
                    error.statusCode = 403;
                    error.code = 'FORBIDDEN_ACADEMIC_PERMISSION_MODIFICATION';
                    error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
                    throw error;
                }
            }
        }

        return;
    }

    const rawDelta = [...new Set([...(addedCodes || []), ...(removedCodes || [])])];
    const delta = rawDelta
        .map((code) => normalizePermissionCode(code) || code)
        .filter(Boolean);

    // Kiểm tra quyền học thuật được bảo vệ
    const protectedDelta = rawDelta
        .filter((code) => !TECHNICAL_PERMISSIONS.includes(code))
        .map((code) => normalizePermissionCode(code) || code)
        .filter((code) => ACADEMIC_PROTECTED_PERMISSIONS.includes(code));
    if (protectedDelta.length > 0 && !hasAcademicAuthority) {
        const error = new Error(`Quản trị viên kỹ thuật không được phép chỉnh sửa quyền học thuật/nghiệp vụ được bảo vệ: ${protectedDelta.join(', ')}.`);
        error.statusCode = 403;
        error.code = 'FORBIDDEN_ACADEMIC_PERMISSION_MODIFICATION';
        error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
        throw error;
    }

    // Kiểm tra quyền kỹ thuật
    const technicalDelta = delta.filter((code) => TECHNICAL_PERMISSIONS.includes(code));
    if (technicalDelta.length > 0 && !hasTechnicalAuthority) {
        const error = new Error('Không có quyền quản lý nhóm quyền kỹ thuật.');
        error.statusCode = 403;
        error.code = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
        error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
        throw error;
    }

    // Kiểm tra nhóm học thuật được bảo vệ
    if (Array.isArray(targetGroups) && targetGroups.length > 0) {
        const touchesAcademicGroup = targetGroups.some((group) => {
            const code = typeof group === 'string' ? group : group?.code;
            return ACADEMIC_GROUP_CODES.includes(code);
        });

        if (touchesAcademicGroup && !hasAcademicAuthority) {
            const error = new Error('Quản trị viên kỹ thuật không được phép thao tác trên nhóm quyền học thuật được bảo vệ.');
            error.statusCode = 403;
            error.code = 'FORBIDDEN_ACADEMIC_GROUP_ASSIGNMENT';
            error.errorCode = 'PROTECTED_PERMISSION_MODIFICATION_FORBIDDEN';
            throw error;
        }
    }
};

/**
 * Tăng permissionVersion của các user bị ảnh hưởng trong cùng transaction,
 * đồng thời xóa cache và phát sự kiện PERMISSIONS_UPDATED sau khi cập nhật.
 *
 * @param {Object} options
 * @param {number|number[]} options.userIds - Danh sách user ID bị ảnh hưởng
 * @param {Object} [options.actor] - User thực hiện
 * @param {string} [options.reason] - Lý do cập nhật
 * @param {Object} [options.tx] - Transaction client (hoặc prisma instance)
 * @returns {Promise<void>}
 */
const invalidatePermissions = async ({
    userIds,
    actor,
    reason,
    tx = prismaDefault,
} = {}) => {
    const rawIds = Array.isArray(userIds) ? userIds : [userIds];
    const uniqueUserIds = [...new Set(rawIds
        .map((id) => parseInt(id, 10))
        .filter((id) => Number.isInteger(id) && id > 0))];

    if (uniqueUserIds.length === 0) {
        return;
    }

    // Tăng permissionVersion cho tất cả user bị ảnh hưởng trong transaction
    if (uniqueUserIds.length === 1 && tx.user?.update && !tx.user?.updateMany) {
        await tx.user.update({
            where: { id: uniqueUserIds[0] },
            data: { permissionVersion: { increment: 1 } },
        });
    } else if (tx.user?.updateMany) {
        await tx.user.updateMany({
            where: { id: { in: uniqueUserIds } },
            data: { permissionVersion: { increment: 1 } },
        });
    } else if (tx.user?.update) {
        for (const uid of uniqueUserIds) {
            await tx.user.update({
                where: { id: uid },
                data: { permissionVersion: { increment: 1 } },
            });
        }
    }

    // Xóa cache và broadcast sự kiện
    uniqueUserIds.forEach((uid) => {
        clearAuthCache(uid);
    });

    permissionEventEmitter.emit('PERMISSIONS_UPDATED', {
        type: 'PERMISSIONS_UPDATED',
        userIds: uniqueUserIds,
        actorId: actor?.id,
        reason,
    });
};

module.exports = {
    assertPermissionMutationAuthority,
    invalidatePermissions,
    permissionEventEmitter,
};

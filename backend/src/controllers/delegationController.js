const prisma = require('../config/database');
const { auditLog } = require('../services/auditLogService');
const { grantablePermissionCodes, PERMISSION_CATALOG } = require('../constants/permissions');
const { normalizeLecturerDepartment } = require('../constants/academicUnits');
const { clearAuthCache } = require('../middlewares/auth');
const { invalidatePermissions } = require('../services/permissionInvalidationService');
const { safeNotify } = require('../services/notificationService');

const PERMISSION_CATALOG_BY_CODE = new Map(
    (PERMISSION_CATALOG || []).map((item) => [item.code, item]),
);

const normalizeDepartment = (value) => {
    if (typeof value !== 'string') return '';
    const canonical = normalizeLecturerDepartment(value);
    const source = canonical || value;
    return String(source)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase()
        .replace(/^bo mon\s+/, '')
        .trim();
};

const isSameDepartment = (deptA, deptB) => {
    const normA = normalizeDepartment(deptA);
    const normB = normalizeDepartment(deptB);
    return Boolean(normA && normB && normA === normB);
};

const hasSystemAdminGroup = (user) => {
    const groups = Array.isArray(user?.permissionGroups) ? user.permissionGroups : [];
    return groups.some((entry) => {
        const code = typeof entry === 'string'
            ? entry
            : (entry?.permissionGroup?.code || entry?.code || null);
        return code === 'QUAN_TRI_VIEN';
    });
};

const buildGrantableCapabilitiesMeta = () => grantablePermissionCodes.map((code) => {
    const def = PERMISSION_CATALOG_BY_CODE.get(code);
    return {
        code,
        label: def?.label || code,
        module: def?.module || null,
    };
});

/**
 * GET /api/delegations
 * Lấy danh sách ủy quyền theo department của actor (hoặc lọc theo status/semesterId)
 */
const getDelegations = async (req, res, next) => {
    try {
        const isAdmin = hasSystemAdminGroup(req.user);
        if (!isAdmin && !req.user.department) {
            return res.status(403).json({
                success: false,
                error: 'DEPARTMENT_REQUIRED',
                message: 'Tài khoản chưa được cấu hình đơn vị khoa/viện.',
            });
        }

        const { status, semesterId, department } = req.query;
        const where = {};

        if (!isAdmin) {
            where.department = req.user.department;
        } else if (department && typeof department === 'string' && department.trim()) {
            where.department = department.trim();
        }

        if (status) {
            where.status = status;
        }

        if (semesterId) {
            where.semesterId = parseInt(semesterId, 10);
        }

        const delegations = await prisma.academicDelegation.findMany({
            where,
            include: {
                delegator: {
                    select: { id: true, fullName: true, code: true, email: true },
                },
                delegatee: {
                    select: { id: true, fullName: true, code: true, email: true, department: true },
                },
                semester: {
                    select: { id: true, name: true },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        res.json({
            success: true,
            data: delegations,
            meta: {
                grantableCapabilities: buildGrantableCapabilitiesMeta(),
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/delegations
 * Tạo ủy quyền chuyên môn học thuật mới
 * Yêu cầu PERMISSION_ASSIGN_ACADEMIC
 */
const createDelegation = async (req, res, next) => {
    try {
        const idempotencyKey = req.headers['idempotency-key'];
        if (!idempotencyKey || typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
            return res.status(400).json({
                success: false,
                error: 'MISSING_IDEMPOTENCY_KEY',
                message: 'Header Idempotency-Key là bắt buộc khi tạo ủy quyền.',
            });
        }

        const isAdmin = hasSystemAdminGroup(req.user);

        // Kiểm tra delegator có cấu hình department trước khi tra cứu idempotency
        if (!isAdmin && !req.user.department) {
            return res.status(403).json({
                success: false,
                error: 'DEPARTMENT_REQUIRED',
                message: 'Tài khoản ủy quyền chưa được cấu hình đơn vị khoa/viện.',
            });
        }

        // Idempotency check: nếu đã tồn tại record với idempotencyKey này, kiểm tra cùng đơn vị/người tạo
        const existing = await prisma.academicDelegation.findUnique({
            where: { idempotencyKey: idempotencyKey.trim() },
            include: {
                delegator: { select: { id: true, fullName: true, code: true } },
                delegatee: { select: { id: true, fullName: true, code: true, department: true } },
            },
        });
        if (existing) {
            const deptMismatch = !isAdmin && !isSameDepartment(existing.department, req.user.department);
            if (deptMismatch || existing.delegatorId !== req.user.id) {
                return res.status(409).json({
                    success: false,
                    error: 'IDEMPOTENCY_KEY_CONFLICT',
                    message: 'Idempotency-Key đã được sử dụng cho một yêu cầu ủy quyền khác.',
                });
            }
            return res.status(200).json({
                success: true,
                data: existing,
                message: 'Yêu cầu ủy quyền đã được xử lý trước đó.',
            });
        }

        const { delegateeId, capabilityCode, semesterId, effectiveFrom, effectiveTo, reason } = req.body;

        const targetDelegateeId = parseInt(delegateeId, 10);
        if (!targetDelegateeId || isNaN(targetDelegateeId)) {
            return res.status(400).json({
                success: false,
                message: 'Mã người được ủy quyền (delegateeId) không hợp lệ.',
            });
        }

        // Không cho phép tự ủy quyền
        if (targetDelegateeId === req.user.id) {
            return res.status(400).json({
                success: false,
                error: 'CANNOT_DELEGATE_TO_SELF',
                message: 'Không thể tự ủy quyền chuyên môn cho chính mình.',
            });
        }

        // Kiểm tra capabilityCode thuộc danh mục cho phép ủy quyền
        if (!grantablePermissionCodes.includes(capabilityCode)) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_DELEGATION_CAPABILITY',
                message: `Quyền ủy quyền không hợp lệ. Chỉ cho phép ủy quyền các capability: ${grantablePermissionCodes.join(', ')}.`,
            });
        }

        // Kiểm tra thời hạn hiệu lực
        const fromDate = effectiveFrom ? new Date(effectiveFrom) : new Date();
        const toDate = effectiveTo ? new Date(effectiveTo) : null;
        if (!toDate || isNaN(toDate.getTime()) || isNaN(fromDate.getTime()) || toDate <= fromDate) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_EFFECTIVE_PERIOD',
                message: 'Thời gian kết thúc ủy quyền (effectiveTo) phải sau thời gian bắt đầu (effectiveFrom).',
            });
        }

        // Kiểm tra lý do
        if (!reason || typeof reason !== 'string' || !reason.trim()) {
            return res.status(400).json({
                success: false,
                error: 'MISSING_REASON',
                message: 'Lý do ủy quyền là bắt buộc.',
            });
        }

        // Kiểm tra delegator có cấu hình department
        if (!isAdmin && !req.user.department) {
            return res.status(403).json({
                success: false,
                error: 'DEPARTMENT_REQUIRED',
                message: 'Tài khoản ủy quyền chưa được cấu hình đơn vị khoa/viện.',
            });
        }

        // Kiểm tra delegatee tồn tại và cùng đơn vị
        const delegatee = await prisma.user.findUnique({
            where: { id: targetDelegateeId },
            select: {
                id: true,
                role: true,
                department: true,
                isActive: true,
                fullName: true,
                code: true,
                permissionGroups: {
                    select: { permissionGroup: { select: { code: true } } },
                },
            },
        });

        if (!delegatee || !delegatee.isActive) {
            return res.status(404).json({
                success: false,
                error: 'DELEGATEE_NOT_FOUND',
                message: 'Không tìm thấy người được ủy quyền hoặc tài khoản đã bị vô hiệu hóa.',
            });
        }

        const delegateeGroupCodes = (delegatee.permissionGroups || [])
            .map((pg) => pg?.permissionGroup?.code)
            .filter(Boolean);
        if (delegatee.role !== 'LECTURER' || delegateeGroupCodes.includes('THU_KY')) {
            return res.status(400).json({
                success: false,
                error: 'INVALID_DELEGATEE_ROLE',
                message: 'Chỉ có thể ủy quyền chuyên môn học thuật cho tài khoản Giảng viên học thuật (không phải Thư ký hoặc Sinh viên).',
            });
        }

        if (!isAdmin && !isSameDepartment(delegatee.department, req.user.department)) {
            return res.status(403).json({
                success: false,
                error: 'DEPARTMENT_MISMATCH',
                message: 'Không thể ủy quyền cho nhân sự thuộc khoa/viện khác.',
            });
        }

        const delegationDepartment = isAdmin
            ? (delegatee.department || req.user.department || 'ALL')
            : req.user.department;

        const delegation = await prisma.$transaction(async (tx) => {
            const created = await tx.academicDelegation.create({
                data: {
                    delegatorId: req.user.id,
                    delegateeId: delegatee.id,
                    capabilityCode,
                    department: delegationDepartment,
                    semesterId: semesterId ? parseInt(semesterId, 10) : null,
                    effectiveFrom: fromDate,
                    effectiveTo: toDate,
                    reason: reason.trim(),
                    idempotencyKey: idempotencyKey.trim(),
                    status: 'ACTIVE',
                },
                include: {
                    delegator: { select: { id: true, fullName: true, code: true, email: true } },
                    delegatee: { select: { id: true, fullName: true, code: true, email: true, department: true } },
                    semester: { select: { id: true, name: true } },
                },
            });

            await invalidatePermissions({
                userIds: [delegatee.id],
                actor: req.user,
                reason: 'CREATE_ACADEMIC_DELEGATION',
                tx,
            });

            return created;
        });

        clearAuthCache(delegatee.id);

        await auditLog(
            req.user.id,
            'CREATE_ACADEMIC_DELEGATION',
            'AcademicDelegation',
            delegation.id,
            {
                delegateeId: delegatee.id,
                capabilityCode,
                department: delegationDepartment,
                effectiveFrom: fromDate,
                effectiveTo: toDate,
                reason: reason.trim(),
            },
            req.ip
        );

        await safeNotify(
            {
                userId: delegatee.id,
                title: 'Bạn vừa được ủy quyền chuyên môn học thuật',
                content: `Bạn được ủy quyền quyền "${capabilityCode}" tại đơn vị ${delegationDepartment} (hiệu lực đến ${toDate.toISOString().split('T')[0]}). Lý do: ${reason.trim()}.`,
                type: 'SYSTEM',
                referenceUrl: '/lecturer',
            },
            'createDelegation',
        );

        res.status(201).json({
            success: true,
            data: delegation,
            message: 'Ủy quyền chuyên môn thành công.',
        });
    } catch (error) {
        if (error.code === 'P2002' && (String(error.meta?.target).includes('idempotency') || String(error.message).includes('idempotency'))) {
            const idempotencyKey = req.headers['idempotency-key'];
            if (idempotencyKey) {
                const existing = await prisma.academicDelegation.findUnique({
                    where: { idempotencyKey: idempotencyKey.trim() },
                    include: {
                        delegator: { select: { id: true, fullName: true, code: true } },
                        delegatee: { select: { id: true, fullName: true, code: true, department: true } },
                    },
                });
                if (existing) {
                    const isAdminActor = Array.isArray(req.user?.permissions) && req.user.permissions.includes('PERMISSION_GROUP_MANAGE');
                    const deptMismatch = !isAdminActor && existing.department && req.user.department
                        && !isSameDepartment(existing.department, req.user.department);
                    if (deptMismatch || existing.delegatorId !== req.user.id) {
                        return res.status(409).json({
                            success: false,
                            error: 'IDEMPOTENCY_KEY_CONFLICT',
                            message: 'Idempotency-Key đã được sử dụng cho một yêu cầu ủy quyền khác.',
                        });
                    }
                    return res.status(200).json({
                        success: true,
                        data: existing,
                        message: 'Yêu cầu ủy quyền đã được xử lý trước đó.',
                    });
                }
            }
        }
        next(error);
    }
};

/**
 * DELETE /api/delegations/:id hoặc POST /api/delegations/:id/revoke
 * Thu hồi ủy quyền chuyên môn học thuật
 * Yêu cầu PERMISSION_ASSIGN_ACADEMIC
 */
const revokeDelegation = async (req, res, next) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (!id || isNaN(id)) {
            return res.status(400).json({
                success: false,
                message: 'Mã ủy quyền không hợp lệ.',
            });
        }

        const isAdmin = hasSystemAdminGroup(req.user);
        if (!isAdmin && !req.user.department) {
            return res.status(403).json({
                success: false,
                error: 'DEPARTMENT_REQUIRED',
                message: 'Tài khoản chưa được cấu hình đơn vị khoa/viện.',
            });
        }

        const delegation = await prisma.academicDelegation.findUnique({
            where: { id },
        });

        if (!delegation) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy bản ghi ủy quyền.',
            });
        }

        if (!isAdmin && !isSameDepartment(delegation.department, req.user.department)) {
            return res.status(403).json({
                success: false,
                error: 'DEPARTMENT_MISMATCH',
                message: 'Bạn không có quyền thu hồi ủy quyền của khoa/viện khác.',
            });
        }

        if (delegation.status === 'REVOKED') {
            return res.status(400).json({
                success: false,
                message: 'Ủy quyền này đã bị thu hồi trước đó.',
            });
        }

        const updated = await prisma.$transaction(async (tx) => {
            const rev = await tx.academicDelegation.update({
                where: { id },
                data: { status: 'REVOKED' },
            });

            await invalidatePermissions({
                userIds: [delegation.delegateeId],
                actor: req.user,
                reason: 'REVOKE_ACADEMIC_DELEGATION',
                tx,
            });

            return rev;
        });

        clearAuthCache(delegation.delegateeId);

        await auditLog(
            req.user.id,
            'REVOKE_ACADEMIC_DELEGATION',
            'AcademicDelegation',
            delegation.id,
            {
                delegateeId: delegation.delegateeId,
                capabilityCode: delegation.capabilityCode,
                department: delegation.department,
            },
            req.ip
        );

        await safeNotify(
            {
                userId: delegation.delegateeId,
                title: 'Ủy quyền chuyên môn học thuật đã bị thu hồi',
                content: `Quyền ủy quyền "${delegation.capabilityCode}" tại đơn vị ${delegation.department} của bạn đã bị thu hồi.`,
                type: 'SYSTEM',
                referenceUrl: '/lecturer',
            },
            'revokeDelegation',
        );

        res.json({
            success: true,
            data: updated,
            message: 'Thu hồi ủy quyền thành công.',
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getDelegations,
    createDelegation,
    revokeDelegation,
};

const prisma = require('../config/database');
const { normalizePermissionCode } = require('../auth/permissionCatalog');
const { isDepartmentUnderInstitute } = require('./academicScopeService');

const normalizeDept = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

const sameOrInstituteScope = (actorDept, targetDept) => {
    if (!targetDept) return true;
    if (!actorDept) return true;
    if (normalizeDept(actorDept) === normalizeDept(targetDept)) return true;
    return isDepartmentUnderInstitute(actorDept, targetDept) || isDepartmentUnderInstitute(targetDept, actorDept);
};

/**
 * Resolves authoritative academic (LECTURER-role) user IDs holding any of `permissionCodes`
 * (via PermissionGroup or active AcademicDelegation) or any of `groupCodes`.
 * Never returns technical ADMIN accounts for academic workflows.
 */
async function resolveAcademicRecipientUserIds({
    permissionCodes = [],
    groupCodes = [],
    department = null,
    semesterId = null,
    excludeUserIds = [],
    now = new Date(),
    limit = 50,
    db = prisma,
} = {}) {
    if (!db?.user?.findMany) return [];

    const normalizedPermCodes = Array.from(
        new Set(
            permissionCodes
                .flatMap((code) => [code, normalizePermissionCode(code)])
                .filter(Boolean),
        ),
    );
    const excludeSet = new Set((excludeUserIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0));

    const orClauses = [];
    if (normalizedPermCodes.length > 0) {
        orClauses.push({
            permissionGroups: {
                some: {
                    permissionGroup: {
                        permissions: {
                            some: {
                                permission: {
                                    code: { in: normalizedPermCodes },
                                },
                            },
                        },
                    },
                },
            },
        });
    }
    if (groupCodes.length > 0) {
        orClauses.push({
            permissionGroups: {
                some: {
                    permissionGroup: {
                        code: { in: groupCodes },
                    },
                },
            },
        });
    }

    const [groupUsers, activeDelegations] = await Promise.all([
        orClauses.length > 0
            ? db.user.findMany({
                where: {
                    isActive: true,
                    role: 'LECTURER',
                    ...(excludeSet.size > 0 ? { id: { notIn: [...excludeSet] } } : {}),
                    OR: orClauses,
                },
                select: {
                    id: true,
                    department: true,
                    permissionGroups: {
                        select: {
                            permissionGroup: { select: { code: true } },
                        },
                    },
                },
                orderBy: { id: 'asc' },
                take: limit,
            })
            : [],
        normalizedPermCodes.length > 0 && db.academicDelegation?.findMany
            ? db.academicDelegation.findMany({
                where: {
                    status: 'ACTIVE',
                    effectiveFrom: { lte: now },
                    effectiveTo: { gte: now },
                    capabilityCode: { in: normalizedPermCodes },
                    ...(semesterId ? { OR: [{ semesterId: null }, { semesterId: Number(semesterId) }] } : {}),
                    delegatee: {
                        isActive: true,
                        role: 'LECTURER',
                    },
                },
                select: {
                    delegateeId: true,
                    department: true,
                },
            })
            : [],
    ]);

    const recipientIds = new Set();

    for (const user of groupUsers) {
        if (excludeSet.has(user.id)) continue;
        if (!department) {
            recipientIds.add(user.id);
            continue;
        }
        const userGroups = (user.permissionGroups || []).map((pg) => pg.permissionGroup?.code).filter(Boolean);
        const isInstituteWide = userGroups.includes('GIAM_DOC_CHUONG_TRINH') || userGroups.includes('THU_KY');
        if (isInstituteWide ? sameOrInstituteScope(user.department, department) : (user.department && sameOrInstituteScope(user.department, department))) {
            recipientIds.add(user.id);
        }
    }

    for (const del of activeDelegations) {
        if (!del?.delegateeId || excludeSet.has(del.delegateeId)) continue;
        if (!department || normalizeDept(del.department) === normalizeDept(department)) {
            recipientIds.add(del.delegateeId);
        }
    }

    return Array.from(recipientIds);
}

/**
 * Resolves technical ADMIN users strictly for system/technical operational alerts.
 */
async function resolveTechnicalAdminUserIds({ excludeUserIds = [], limit = 20, db = prisma } = {}) {
    if (!db?.user?.findMany) return [];
    const excludeSet = new Set((excludeUserIds || []).map(Number).filter((id) => Number.isInteger(id) && id > 0));
    const admins = await db.user.findMany({
        where: {
            isActive: true,
            role: 'ADMIN',
            ...(excludeSet.size > 0 ? { id: { notIn: [...excludeSet] } } : {}),
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: limit,
    });
    return admins.map((u) => u.id);
}

async function resolveBM02ReviewRecipients(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['BM02_REVIEW', 'BM02_DEPARTMENT_SIGN'],
        groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

async function resolveBM02AFinalReviewRecipients(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['BM02A_FINAL_APPROVE'],
        groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

async function resolveAppendixIssuerRecipients(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['TITLE_ADJUSTMENT_APPENDIX_ISSUE'],
        groupCodes: ['THU_KY', 'GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

async function resolveStopReviewRecipients(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['BM03_STOP_REVIEW', 'INSTITUTE_OPERATIONS_MANAGE'],
        groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

async function resolveDefenseRejectionReviewRecipients(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['BM04_REJECTION_REVIEW', 'BM04_REVIEW', 'INSTITUTE_OPERATIONS_MANAGE'],
        groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

async function resolveDefenseResultApproverUserIds(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['DEFENSE_RESULT_APPROVE'],
        groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

async function resolveAcademicAffairsArchiveReviewers(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['ARCHIVE_ACADEMIC_AFFAIRS_REVIEW'],
        groupCodes: ['THU_KY'],
        ...opts,
    });
}

async function resolveClearanceCertificateSigners(opts = {}) {
    return resolveAcademicRecipientUserIds({
        permissionCodes: ['CLEARANCE_CERTIFICATE_SIGN'],
        groupCodes: ['GIAM_DOC_CHUONG_TRINH'],
        ...opts,
    });
}

module.exports = {
    resolveAcademicRecipientUserIds,
    resolveTechnicalAdminUserIds,
    resolveBM02ReviewRecipients,
    resolveBM02AFinalReviewRecipients,
    resolveAppendixIssuerRecipients,
    resolveStopReviewRecipients,
    resolveDefenseRejectionReviewRecipients,
    resolveDefenseResultApproverUserIds,
    resolveAcademicAffairsArchiveReviewers,
    resolveClearanceCertificateSigners,
};


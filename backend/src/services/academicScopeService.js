const { WorkflowTransitionError } = require('./registrationTransitionService');
const { normalizePermissionCode } = require('../auth/permissionCatalog');
const { resolveDepartmentForMajor, normalizeLecturerDepartment } = require('../constants/academicUnits');

const CS_IT_DEPARTMENTS = [
  'KY THUAT PHAN MEM',
  'CONG NGHE PHAN MEM',
  'BO MON CONG NGHE PHAN MEM',
  'BO MON KY THUAT PHAN MEM',
  'HE THONG THONG TIN',
  'BO MON HE THONG THONG TIN',
  'CONG NGHE THONG TIN',
  'BO MON CONG NGHE THONG TIN',
  'KHOA HOC MAY TINH',
  'BO MON KHOA HOC MAY TINH',
  'MANG MAY TINH',
  'BO MON MANG MAY TINH',
  'AN TOAN THONG TIN',
  'BO MON AN TOAN THONG TIN',
  'TRI TUE NHAN TAO',
  'KHOA HOC DU LIEU',
  'DIEN TU VIEN THONG',
];

const INSTITUTE_DEPARTMENTS_MAP = {
  'VIEN CONG NGHE SO': CS_IT_DEPARTMENTS,
  'VIEN CONG NGHE THONG TIN': CS_IT_DEPARTMENTS,
  'VIEN CONG NGHE THONG TIN VA TRUYEN THONG': CS_IT_DEPARTMENTS,
  'KHOA CONG NGHE THONG TIN': CS_IT_DEPARTMENTS,
};

const normalizeText = (str) =>
  String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

function isDepartmentUnderInstitute(instituteName, departmentName) {
  if (!instituteName || !departmentName) return false;
  const normInst = normalizeText(instituteName);
  const normDept = normalizeText(departmentName);
  if (normInst === normDept) return true;

  for (const [instKey, deptList] of Object.entries(INSTITUTE_DEPARTMENTS_MAP)) {
    if (normInst === instKey || normInst.includes(instKey)) {
      if (deptList.some((d) => normDept.includes(d) || d.includes(normDept))) {
        return true;
      }
    }
  }

  if (normInst.startsWith('VIEN') && normDept.includes(normInst.replace('VIEN', '').trim())) {
    return true;
  }
  return false;
}

/**
 * Validates that actor has authoritative departmental scope to execute capabilityCode on registrationId.
 * Source of truth for registration's department: registration.topic.mentor.department (or proposedBy.department).
 */
async function validateAcademicScope(tx, { actorId, registrationId, capabilityCode, now = new Date() }) {
  if (!actorId || !registrationId || !capabilityCode) return;

  const actor = typeof tx?.user?.findUnique === 'function'
    ? await tx.user.findUnique({
      where: { id: actorId },
      select: {
        id: true,
        role: true,
        department: true,
        permissionGroups: {
          select: {
            permissionGroup: {
              select: {
                code: true,
                permissions: {
                  select: {
                    permission: {
                      select: { code: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    })
    : null;

    const registration = typeof tx?.topicRegistration?.findUnique === 'function'
    ? await tx.topicRegistration.findUnique({
      where: { id: registrationId },
      select: {
        id: true,
        semesterId: true,
        outlineCouncilId: true,
        councilId: true,
        student: {
          select: {
            studentProfile: { select: { major: true } },
          },
        },
        topic: {
          select: {
            mentor: { select: { department: true } },
            proposedBy: { select: { department: true } },
          },
        },
      },
    })
    : null;

  if (!registration) {
    return;
  }

  const authoritativeDepartment =
    resolveDepartmentForMajor(registration.student?.studentProfile?.major) ||
    registration.topic?.mentor?.department ||
    registration.topic?.proposedBy?.department;

  const canonicalCapability = normalizePermissionCode(capabilityCode) || capabilityCode;
  const hasPermissionGroupData = Array.isArray(actor?.permissionGroups) && (
    actor.permissionGroups.length === 0
    || actor.permissionGroups.some((g) => Array.isArray(g?.permissionGroup?.permissions))
  );
  let hasBaseCapability = true;
  if (hasPermissionGroupData) {
    const basePerms = new Set();
    for (const g of actor.permissionGroups) {
      for (const p of (g?.permissionGroup?.permissions || [])) {
        const norm = normalizePermissionCode(p?.permission?.code || p?.code);
        if (norm) basePerms.add(norm);
      }
    }
    hasBaseCapability = basePerms.has(canonicalCapability);
  }

  if (!authoritativeDepartment) {
    if (hasBaseCapability) {
      const groupCodes = (actor?.permissionGroups || [])
        .map((g) => g.permissionGroup?.code || (typeof g === 'string' ? g : null))
        .filter(Boolean);
      const isInstituteScopeGroup =
        groupCodes.includes('INSTITUTE_DIRECTOR') ||
        groupCodes.includes('THU_KY') ||
        groupCodes.includes('QUAN_TRI_VIEN') ||
        (!hasPermissionGroupData && actor?.role === 'INSTITUTE_DIRECTOR');
      if (isInstituteScopeGroup) {
        return { authoritativeDepartment: null, grantedVia: 'INSTITUTE_SCOPE' };
      }
      if (canonicalCapability === 'DEFENSE_RESULT_APPROVE' && groupCodes.includes('GIAM_DOC_CHUONG_TRINH')) {
        return { authoritativeDepartment: null, grantedVia: 'INSTITUTE_DEFENSE_APPROVAL' };
      }
    }
    if (capabilityCode === 'OUTLINE_REVIEW' && typeof tx?.councilMember?.findFirst === 'function') {
      const councilIds = [registration.outlineCouncilId, registration.councilId].filter(Boolean);
      if (councilIds.length > 0) {
        const activeCouncilMember = await tx.councilMember.findFirst({
          where: {
            councilId: { in: councilIds },
            lecturerId: actorId,
            isActive: true,
          },
          select: { id: true },
        });
        if (activeCouncilMember) {
          return { authoritativeDepartment: null, grantedVia: 'OUTLINE_COUNCIL_MEMBERSHIP' };
        }
      }
    }
    const err = new WorkflowTransitionError(
      'DELEGATION_SCOPE_MISMATCH',
      403,
      'Không xác định được khoa/bộ môn quản lý của hồ sơ hoặc người thực hiện không có thẩm quyền toàn viện.',
    );
    err.statusCode = 403;
    throw err;
  }

  if (authoritativeDepartment) {
    if (hasBaseCapability) {
      const normalizedActorDept = normalizeLecturerDepartment(actor?.department);
      const normalizedAuthDept = normalizeLecturerDepartment(authoritativeDepartment);
      const isDirectDepartmentMatch = Boolean(
        actor?.department && (
          actor.department === authoritativeDepartment
          || (normalizedActorDept && normalizedAuthDept && normalizedActorDept === normalizedAuthDept)
          || normalizeText(actor.department) === normalizeText(authoritativeDepartment)
        )
      );
      if (isDirectDepartmentMatch) {
        return { authoritativeDepartment, grantedVia: 'DIRECT_DEPARTMENT' };
      }

      const groupCodes = (actor?.permissionGroups || [])
        .map((g) => g.permissionGroup?.code || (typeof g === 'string' ? g : null))
        .filter(Boolean);
      if (canonicalCapability === 'DEFENSE_RESULT_APPROVE' && groupCodes.includes('GIAM_DOC_CHUONG_TRINH')) {
        return { authoritativeDepartment, grantedVia: 'INSTITUTE_DEFENSE_APPROVAL' };
      }
      const isInstituteScopeGroup =
        groupCodes.includes('INSTITUTE_DIRECTOR') ||
        groupCodes.includes('THU_KY') ||
        groupCodes.includes('QUAN_TRI_VIEN') ||
        (!hasPermissionGroupData && actor?.role === 'INSTITUTE_DIRECTOR');

      if (isInstituteScopeGroup) {
        const isGlobalAdminOrSecretary =
          groupCodes.includes('THU_KY') ||
          groupCodes.includes('QUAN_TRI_VIEN') ||
          groupCodes.includes('INSTITUTE_DIRECTOR') ||
          (!hasPermissionGroupData && actor?.role === 'INSTITUTE_DIRECTOR');
        const bothUnderCsIt = Boolean(
          isGlobalAdminOrSecretary
          && actor?.department
          && CS_IT_DEPARTMENTS.some((d) => normalizeText(actor.department).includes(d) || d.includes(normalizeText(actor.department)))
          && CS_IT_DEPARTMENTS.some((d) => normalizeText(authoritativeDepartment).includes(d) || d.includes(normalizeText(authoritativeDepartment)))
        );
        if (!actor?.department || isDepartmentUnderInstitute(actor.department, authoritativeDepartment) || bothUnderCsIt) {
          return { authoritativeDepartment, grantedVia: 'INSTITUTE_SCOPE' };
        }
      }
    }

    if (capabilityCode === 'OUTLINE_REVIEW' && typeof tx?.councilMember?.findFirst === 'function') {
      const councilIds = [registration.outlineCouncilId, registration.councilId].filter(Boolean);
      if (councilIds.length > 0) {
        const activeCouncilMember = await tx.councilMember.findFirst({
          where: {
            councilId: { in: councilIds },
            lecturerId: actorId,
            isActive: true,
          },
          select: { id: true },
        });
        if (activeCouncilMember) {
          return { authoritativeDepartment, grantedVia: 'OUTLINE_COUNCIL_MEMBERSHIP' };
        }
      }
    }

    if (typeof tx?.academicDelegation?.findFirst === 'function') {
      const activeDelegation = await tx.academicDelegation.findFirst({
        where: {
          delegateeId: actorId,
          capabilityCode,
          department: authoritativeDepartment,
          status: 'ACTIVE',
          effectiveFrom: { lte: now },
          effectiveTo: { gte: now },
          ...(registration.semesterId !== null && registration.semesterId !== undefined
            ? { OR: [{ semesterId: null }, { semesterId: registration.semesterId }] }
            : {}),
        },
      });

      const semesterMatches = Boolean(
        activeDelegation
        && (
          activeDelegation.semesterId === null
          || activeDelegation.semesterId === undefined
          || registration.semesterId === null
          || registration.semesterId === undefined
          || Number(activeDelegation.semesterId) === Number(registration.semesterId)
        )
      );

      if (semesterMatches) {
        return { authoritativeDepartment, grantedVia: 'ACADEMIC_DELEGATION', delegationId: activeDelegation.id };
      }
    }

    const err = new WorkflowTransitionError(
      'DELEGATION_SCOPE_MISMATCH',
      403,
      `Người thực hiện không có thẩm quyền đối với khoa/bộ môn (${authoritativeDepartment}) của hồ sơ này hoặc ủy quyền đã hết hiệu lực.`,
    );
    err.statusCode = 403;
    throw err;
  }
}

module.exports = { validateAcademicScope, isDepartmentUnderInstitute };



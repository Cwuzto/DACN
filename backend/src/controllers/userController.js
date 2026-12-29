const bcrypt = require('bcryptjs');
const prisma = require('../config/database');
const { clearAuthCache } = require('../middlewares/auth');
const { closeUserConnections } = require('../services/realtimeNotificationHub');
const { COMPLETED_GRADUATION_STATUSES } = require('../utils/studentAccountRestriction');
const { getMentorMaxSlots } = require('../constants/mentorCapacity');
const { validateStudentPayload, normalizeStudentPayload } = require('../services/studentProfileService');
const { normalizeExpertiseAreas } = require('../services/lecturerExpertiseService');
const {
    LECTURER_DEPARTMENTS,
    DEPARTMENT_MAJORS_MAP,
    normalizeLecturerDepartment,
} = require('../constants/academicUnits');
const { invalidatePermissions } = require('../services/permissionInvalidationService');
const { buildAcademicLecturerWhere, EXCLUDE_SECRETARY_WHERE } = require('../auth/lecturerFilter');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const { assertUniqueProgramDirectorPerDepartment } = require('../services/permissionService');
const { auditLog } = require('../services/auditLogService');

const hasAcademicAdminAuthority = (actor) => {
    if (hasAnyCapability(actor, PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC)) {
        return true;
    }
    const userGroupCodes = Array.isArray(actor?.permissionGroups)
        ? actor.permissionGroups
              .map((g) => (typeof g === 'string' ? g : g?.code || g?.permissionGroup?.code))
              .filter(Boolean)
        : [];
    const userPermissions = Array.isArray(actor?.permissions)
        ? actor.permissions
              .map((p) => (typeof p === 'string' ? p : p?.code || p?.permission?.code))
              .filter(Boolean)
        : [];
    return (
        userPermissions.includes(PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC) ||
        userGroupCodes.includes('GIAM_DOC_CHUONG_TRINH')
    );
};

const targetBelongsToProgramDirector = (user) =>
    Array.isArray(user?.permissionGroups) &&
    user.permissionGroups.some((pg) => (pg?.permissionGroup?.code || pg?.code) === 'GIAM_DOC_CHUONG_TRINH');

const targetBelongsToProtectedAcademicGroup = (user) =>
    Array.isArray(user?.permissionGroups) &&
    user.permissionGroups.some((pg) => {
        const code = pg?.permissionGroup?.code || pg?.code;
        return code === 'GIAM_DOC_CHUONG_TRINH' || code === 'THU_KY';
    });

const generateUserCode = async (role) => {
    let prefix = 'US';
    let length = 4;

    if (role === 'ADMIN') {
        prefix = 'AD';
        length = 4;
    } else if (role === 'SECRETARY') {
        prefix = 'TK';
        length = 4;
    } else if (role === 'LECTURER') {
        prefix = 'GV';
        length = 6;
    } else if (role === 'STUDENT') {
        prefix = 'SV';
        length = 8; // VD: SV + 8 digits = SV20261234
    }

    let isUnique = false;
    let code = '';

    while (!isUnique) {
        // Generate random digits
        let randomNum = '';
        for (let i = 0; i < length; i++) {
            randomNum += Math.floor(Math.random() * 10);
        }

        code = `${prefix}${randomNum}`;

        // Kiểm tra xem mã này đã tồn tại chưa
        const existing = await prisma.user.findUnique({ where: { code } });
        if (!existing) {
            isUnique = true;
        }
    }

    return code;
};

// ============================
// USER CONTROLLER (Admin Only)
// CRUD + Lock/Unlock
// ============================

/**
 * GET /api/users
 * Lấy danh sách người dùng (Admin only)
 * Query: ?role=STUDENT&search=keyword&status=active&page=1&limit=10
 */
const getAllUsers = async (req, res, next) => {
    try {
        const { role, search, status, accountRestricted, page = 1, limit = 10 } = req.query;
        const hasFullUserRead = hasAnyCapability(req.user, [
            PERMISSIONS.VIEW_USERS,
            PERMISSIONS.USER_MANAGE,
            PERMISSIONS.NOTIFICATION_MANAGE,
        ]);

        const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
        const rawLimit = parseInt(limit, 10) || 10;
        const parsedLimit = hasFullUserRead ? Math.max(rawLimit, 1) : Math.min(Math.max(rawLimit, 1), 100);
        const skip = (parsedPage - 1) * parsedLimit;

        const conditions = [];

        if (!hasFullUserRead) {
            conditions.push({ role: 'LECTURER' }, { isActive: true }, EXCLUDE_SECRETARY_WHERE);
        } else {
            if (role === 'ADMIN') {
                conditions.push({
                    OR: [
                        { role: 'ADMIN' },
                        {
                            permissionGroups: {
                                some: {
                                    permissionGroup: {
                                        code: { in: ['GIAM_DOC_CHUONG_TRINH', 'THU_KY'] },
                                    },
                                },
                            },
                        },
                    ],
                });
            } else if (role === 'LECTURER') {
                conditions.push({ role: 'LECTURER' }, EXCLUDE_SECRETARY_WHERE);
            } else if (role) {
                conditions.push({ role });
            }

            if (status === 'active') {
                conditions.push({ isActive: true });
            } else if (status === 'locked') {
                conditions.push({ isActive: false });
            }
        }

        if (search) {
            conditions.push({
                OR: [
                    { fullName: { contains: search, mode: 'insensitive' } },
                    { email: { contains: search, mode: 'insensitive' } },
                    { code: { contains: search, mode: 'insensitive' } },
                ],
            });
        }

        if (hasFullUserRead) {
            const parsedAccountRestricted =
                accountRestricted === 'true' ? true : accountRestricted === 'false' ? false : null;
            const shouldFilterByAccountRestricted = parsedAccountRestricted !== null;
            const canApplyRestrictedFilter = !role || role === 'STUDENT';
            if (shouldFilterByAccountRestricted && canApplyRestrictedFilter) {
                conditions.push(
                    parsedAccountRestricted
                        ? {
                              registrations: {
                                  some: {
                                      status: { in: COMPLETED_GRADUATION_STATUSES },
                                  },
                              },
                          }
                        : {
                              registrations: {
                                  none: {
                                      status: { in: COMPLETED_GRADUATION_STATUSES },
                                  },
                              },
                          }
                );
            }
        }

        const where = conditions.length > 0 ? { AND: conditions } : {};

        const selectFields = hasFullUserRead
            ? {
                  id: true,
                  email: true,
                  fullName: true,
                  code: true,
                  role: true,
                  department: true,
                  academicTitle: true,
                  expertiseAreas: true,
                  phone: true,
                  avatarUrl: true,
                  isActive: true,
                  createdAt: true,
                  permissionGroups: {
                      include: { permissionGroup: { select: { code: true, name: true } } },
                  },
                  studentProfile: {
                      select: {
                          studentId: true,
                          gender: true,
                          dateOfBirth: true,
                          className: true,
                          major: true,
                          academicYear: true,
                          placeOfBirth: true,
                          createdAt: true,
                          updatedAt: true,
                      },
                  },
              }
            : {
                  id: true,
                  fullName: true,
                  code: true,
                  email: true,
                  department: true,
                  academicTitle: true,
                  expertiseAreas: true,
                  avatarUrl: true,
                  role: true,
                  isActive: true,
              };

        const [users, total] = await Promise.all([
            prisma.user.findMany({
                where,
                select: selectFields,
                skip,
                take: parsedLimit,
                orderBy: { createdAt: 'desc' },
            }),
            prisma.user.count({ where }),
        ]);

        if (!hasFullUserRead) {
            return res.json({
                success: true,
                data: users,
                pagination: {
                    total,
                    page: parsedPage,
                    limit: parsedLimit,
                    totalPages: Math.ceil(total / parsedLimit),
                },
            });
        }

        let usersWithFlags = users.map((u) => ({
            ...u,
            permissionGroups: u.permissionGroups.map(({ permissionGroup }) => permissionGroup),
            accountRestricted: false,
        }));
        if (users.length > 0) {
            const studentIds = users.filter((u) => u.role === 'STUDENT').map((u) => u.id);
            if (studentIds.length > 0) {
                const completedRegs = await prisma.topicRegistration.findMany({
                    where: {
                        studentId: { in: studentIds },
                        status: { in: COMPLETED_GRADUATION_STATUSES },
                    },
                    select: { studentId: true },
                    distinct: ['studentId'],
                });
                const completedStudentSet = new Set(completedRegs.map((row) => row.studentId));
                usersWithFlags = usersWithFlags.map((u) => ({
                    ...u,
                    accountRestricted: u.role === 'STUDENT' ? completedStudentSet.has(u.id) : false,
                }));
            }
        }

        res.json({
            success: true,
            data: usersWithFlags,
            pagination: {
                total,
                page: parsedPage,
                limit: parsedLimit,
                totalPages: Math.ceil(total / parsedLimit),
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/users/:id
 * Lấy chi tiết một người dùng kèm studentProfile
 */
const getUserById = async (req, res, next) => {
    try {
        const { id } = req.params;
        const user = await prisma.user.findUnique({
            where: { id: parseInt(id) },
            select: {
                id: true,
                email: true,
                fullName: true,
                code: true,
                role: true,
                department: true,
                academicTitle: true,
                phone: true,
                avatarUrl: true,
                isActive: true,
                createdAt: true,
                permissionGroups: {
                    include: { permissionGroup: { select: { code: true, name: true } } },
                },
                studentProfile: {
                    select: {
                        studentId: true,
                        gender: true,
                        dateOfBirth: true,
                        className: true,
                        major: true,
                        academicYear: true,
                        placeOfBirth: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                },
            },
        });

        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        const userDto = {
            ...user,
            permissionGroups: (user.permissionGroups || []).map(({ permissionGroup }) => permissionGroup),
        };

        res.json({
            success: true,
            data: userDto,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/users
 * Admin tạo người dùng mới
 */
const createUser = async (req, res, next) => {
    try {
        const { email, fullName, role, department, phone, academicTitle } = req.body;

        if (role === 'STUDENT') {
            let validated;
            try {
                validated = validateStudentPayload(req.body);
            } catch (validationErr) {
                return res.status(400).json({
                    success: false,
                    message: validationErr.message,
                    errors: validationErr.errors || [validationErr.message],
                });
            }

            // Kiểm tra email trùng
            const existingEmail = await prisma.user.findUnique({ where: { email: validated.user.email } });
            if (existingEmail) {
                return res.status(400).json({
                    success: false,
                    message: 'Email này đã tồn tại trong hệ thống.',
                });
            }

            // Kiểm tra MSSV trùng
            const existingCode = await prisma.user.findUnique({ where: { code: validated.user.code } });
            if (existingCode) {
                return res.status(400).json({
                    success: false,
                    message: 'Mã số sinh viên này đã tồn tại trong hệ thống.',
                });
            }

            const code = validated.user.code;
            const hashedPassword = await bcrypt.hash(code, 10);

            // Gói tạo User + StudentProfile trong một transaction duy nhất (fail-closed rollback)
            const created = await prisma.$transaction(async (tx) => {
                const user = await tx.user.create({
                    data: {
                        email: validated.user.email,
                        fullName: validated.user.fullName,
                        code: validated.user.code,
                        role: 'STUDENT',
                        department: null,
                        academicTitle: null,
                        phone: validated.user.phone,
                        passwordHash: hashedPassword,
                    },
                    select: {
                        id: true,
                        email: true,
                        fullName: true,
                        code: true,
                        role: true,
                        department: true,
                        academicTitle: true,
                        phone: true,
                        isActive: true,
                        createdAt: true,
                    },
                });

                const studentProfile = await tx.studentProfile.create({
                    data: {
                        studentId: user.id,
                        gender: validated.studentProfile.gender,
                        dateOfBirth: validated.studentProfile.dateOfBirth,
                        className: validated.studentProfile.className,
                        major: validated.studentProfile.major,
                        academicYear: validated.studentProfile.academicYear,
                        placeOfBirth: validated.studentProfile.placeOfBirth,
                    },
                    select: {
                        studentId: true,
                        gender: true,
                        dateOfBirth: true,
                        className: true,
                        major: true,
                        academicYear: true,
                        placeOfBirth: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                });

                return {
                    ...user,
                    studentProfile,
                };
            });

            return res.status(201).json({
                success: true,
                message: `Tạo người dùng thành công. Mật khẩu mặc định là mã số: ${code}`,
                data: created,
            });
        }

        // Non-student creation
        if (!email || !fullName || !role) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng nhập đầy đủ: email, họ tên, vai trò.',
            });
        }

        if (role === 'ADMIN' && !hasAcademicAdminAuthority(req.user)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                error: 'FORBIDDEN',
                message: 'Quản trị viên kỹ thuật không có thẩm quyền tạo người dùng với vai trò Quản trị viên',
            });
        }

        const isSecretaryCreation = role === 'SECRETARY';
        if (isSecretaryCreation && !hasAcademicAdminAuthority(req.user)) {
            const activeSecretaryCount = await prisma.user.count({
                where: {
                    isActive: true,
                    permissionGroups: {
                        some: {
                            permissionGroup: { code: 'THU_KY' },
                        },
                    },
                },
            });
            if (activeSecretaryCount > 0) {
                return res.status(403).json({
                    success: false,
                    code: 'ACADEMIC_AUTHORITY_REQUIRED',
                    error: 'ACADEMIC_AUTHORITY_REQUIRED',
                    message: 'Quản trị viên kỹ thuật không có thẩm quyền tạo tài khoản Thư ký khi hệ thống đã có Thư ký hoạt động.',
                });
            }
        }
        const dbRole = isSecretaryCreation ? 'LECTURER' : role;

        let normalizedExpertise = [];
        let normalizedDepartment =
            department !== undefined && department !== null
                ? String(department).trim() || null
                : null;
        if (isSecretaryCreation && !normalizedDepartment) {
            normalizedDepartment = 'Viện Công nghệ Số';
        }
        if (role === 'LECTURER') {
            normalizedExpertise = normalizeExpertiseAreas(req.body.expertiseAreas);
            if (normalizedExpertise.length === 0) {
                return res.status(400).json({
                    success: false,
                    code: 'LECTURER_EXPERTISE_REQUIRED',
                    message: 'Chuyên môn giảng viên không được để trống.',
                });
            }
            if (normalizedDepartment) {
                const canonicalDept = normalizeLecturerDepartment(normalizedDepartment);
                if (!canonicalDept) {
                    return res.status(400).json({
                        success: false,
                        message: 'Bộ môn không hợp lệ. Vui lòng chọn: Công Nghệ Thông Tin hoặc Hệ thống Thông tin.',
                    });
                }
                normalizedDepartment = canonicalDept;
            }
        }

        // Kiểm tra email trùng
        const existingEmail = await prisma.user.findUnique({ where: { email } });
        if (existingEmail) {
            return res.status(400).json({
                success: false,
                message: 'Email này đã tồn tại trong hệ thống.',
            });
        }

        let code = req.body.code ? req.body.code.trim() : null;
        if (code) {
            const existingCode = await prisma.user.findUnique({ where: { code } });
            if (existingCode) {
                return res.status(400).json({
                    success: false,
                    message: 'Mã số này đã tồn tại trong hệ thống.',
                });
            }
        } else {
            code = await generateUserCode(role);
        }

        // Mật khẩu mặc định = mã số
        const hashedPassword = await bcrypt.hash(code, 10);

        const user = await prisma.$transaction(async (tx) => {
            const created = await tx.user.create({
                data: {
                    email,
                    fullName,
                    code,
                    role: dbRole,
                    department: normalizedDepartment,
                    academicTitle: role === 'LECTURER' ? academicTitle : null,
                    expertiseAreas: role === 'LECTURER' ? normalizedExpertise : [],
                    phone: phone || null,
                    passwordHash: hashedPassword,
                },
                select: {
                    id: true,
                    email: true,
                    fullName: true,
                    code: true,
                    role: true,
                    department: true,
                    academicTitle: true,
                    expertiseAreas: true,
                    phone: true,
                    isActive: true,
                    createdAt: true,
                },
            });

            const defaultGroupCode = isSecretaryCreation
                ? 'THU_KY'
                : role === 'LECTURER'
                    ? (hasAcademicAdminAuthority(req.user) ? 'GVHD' : null)
                    : role === 'ADMIN'
                        ? 'QUAN_TRI_VIEN'
                        : null;
            if (defaultGroupCode) {
                const group = await tx.permissionGroup.findUnique({ where: { code: defaultGroupCode } });
                if (group) {
                    await tx.userPermissionGroup.create({
                        data: {
                            userId: created.id,
                            permissionGroupId: group.id,
                        },
                    });
                }
            }

            return created;
        });

        res.status(201).json({
            success: true,
            message: `Tạo người dùng thành công. Mật khẩu mặc định là mã số: ${code}`,
            data: user,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * PUT /api/users/:id
 * Admin chỉnh sửa thông tin người dùng
 */
const updateUser = async (req, res, next) => {
    try {
        const { id } = req.params;
        const targetUserId = parseInt(id, 10);
        const { fullName, email, code, role, department, phone, academicTitle } = req.body;

        const existing = await prisma.user.findUnique({
            where: { id: targetUserId },
            include: {
                studentProfile: true,
                permissionGroups: {
                    include: { permissionGroup: { select: { code: true } } },
                },
            },
        });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        if (targetBelongsToProtectedAcademicGroup(existing) && !hasAcademicAdminAuthority(req.user)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_ACADEMIC_PROTECTED',
                error: 'FORBIDDEN_ACADEMIC_PROTECTED',
                message: 'Không có thẩm quyền chỉnh sửa tài khoản thuộc nhóm học vụ được bảo vệ (Giám đốc chương trình / Thư ký).',
            });
        }

        if (
            existing.role === 'ADMIN' &&
            existing.id !== req.user?.id &&
            !hasAnyCapability(req.user, PERMISSIONS.PERMISSION_GROUP_MANAGE) &&
            !hasAcademicAdminAuthority(req.user)
        ) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                error: 'FORBIDDEN',
                message: 'Không có thẩm quyền chỉnh sửa tài khoản Quản trị viên khác.',
            });
        }

        if (
            existing.role === 'STUDENT' &&
            role === 'LECTURER' &&
            !hasAcademicAdminAuthority(req.user)
        ) {
            return res.status(403).json({
                success: false,
                code: 'ACADEMIC_AUTHORITY_REQUIRED',
                error: 'ACADEMIC_AUTHORITY_REQUIRED',
                message: 'Quản trị viên kỹ thuật không có thẩm quyền chuyển sinh viên thành giảng viên học thuật.',
            });
        }

        const existingGroupCodes = (existing.permissionGroups || [])
            .map((g) => g?.permissionGroup?.code || g?.code)
            .filter(Boolean);
        if (
            role &&
            role !== existing.role &&
            (existingGroupCodes.includes('GIAM_DOC_CHUONG_TRINH') || existingGroupCodes.includes('THU_KY')) &&
            !hasAnyCapability(req.user, PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC)
        ) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_ACADEMIC_PROTECTED',
                error: 'FORBIDDEN_ACADEMIC_PROTECTED',
                message: 'Không có thẩm quyền thay đổi vai trò của tài khoản thuộc nhóm học vụ được bảo vệ.',
            });
        }

        // Kiểm tra 1: Cấm người dùng tự thay đổi vai trò của chính mình
        if (req.user?.id && targetUserId === req.user.id && role && role !== existing.role) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                error: 'FORBIDDEN',
                message: 'Không thể tự thay đổi vai trò của chính mình',
            });
        }

        // Kiểm tra 2: Kiểm tra thẩm quyền khi thay đổi vai trò sang ADMIN
        if (role && role !== existing.role && role === 'ADMIN') {
            const userGroupCodes = Array.isArray(req.user?.permissionGroups)
                ? req.user.permissionGroups.map((g) => (typeof g === 'string' ? g : g?.code || g?.permissionGroup?.code)).filter(Boolean)
                : [];
            const userPermissions = Array.isArray(req.user?.permissions)
                ? req.user.permissions.map((p) => (typeof p === 'string' ? p : p?.code || p?.permission?.code)).filter(Boolean)
                : [];
            const hasAcademicDelegation = userPermissions.includes('PERMISSION_ASSIGN_ACADEMIC');
            const isProgramDirector = userGroupCodes.includes('GIAM_DOC_CHUONG_TRINH');

            if (!hasAcademicDelegation && !isProgramDirector) {
                return res.status(403).json({
                    success: false,
                    code: 'FORBIDDEN',
                    error: 'FORBIDDEN',
                    message: 'Quản trị viên kỹ thuật không có thẩm quyền nâng người dùng lên vai trò Quản trị viên',
                });
            }
        }

        // Kiểm tra 3: Chặn đổi vai trò khi đang có liên kết học vụ hoạt động
        if (role && role !== existing.role) {
            if (existing.role === 'STUDENT') {
                const activeStudentRegistration = await prisma.topicRegistration.findFirst({
                    where: {
                        studentId: existing.id,
                        status: { notIn: ['DROPPED', 'WITHDRAWN', 'REJECTED'] },
                    },
                });
                if (activeStudentRegistration) {
                    return res.status(400).json({
                        success: false,
                        code: 'CANNOT_CHANGE_ROLE_WITH_ACTIVE_ACADEMIC_WORKLOAD',
                        error: 'CANNOT_CHANGE_ROLE_WITH_ACTIVE_ACADEMIC_WORKLOAD',
                        message: 'Không thể đổi vai trò khi sinh viên đang có đề tài đồ án hoạt động',
                    });
                }
            }

            if (existing.role === 'LECTURER') {
                const activeMentoredTopic = await prisma.topicRegistration.findFirst({
                    where: {
                        topic: { mentorId: existing.id },
                        status: { notIn: ['DROPPED', 'WITHDRAWN', 'REJECTED'] },
                    },
                });
                const activeCouncil = await prisma.councilMember.findFirst({
                    where: {
                        lecturerId: existing.id,
                        isActive: true,
                        council: {
                            isActive: true,
                            deletedAt: null,
                            scoreBookLocked: false,
                        },
                    },
                });
                if (activeMentoredTopic || activeCouncil) {
                    return res.status(400).json({
                        success: false,
                        code: 'CANNOT_CHANGE_ROLE_WITH_ACTIVE_ACADEMIC_WORKLOAD',
                        error: 'CANNOT_CHANGE_ROLE_WITH_ACTIVE_ACADEMIC_WORKLOAD',
                        message: 'Không thể đổi vai trò khi giảng viên đang hướng dẫn đề tài hoặc tham gia hội đồng hoạt động',
                    });
                }
            }
        }

        // Kiểm tra email trùng (nếu đổi email)
        if (email && email !== existing.email) {
            const dup = await prisma.user.findUnique({ where: { email } });
            if (dup) {
                return res.status(400).json({ success: false, message: 'Email này đã tồn tại.' });
            }
        }

        // Kiểm tra code trùng (nếu đổi code)
        if (code && code !== existing.code) {
            const dup = await prisma.user.findUnique({ where: { code } });
            if (dup) {
                return res.status(400).json({ success: false, message: 'Mã số này đã tồn tại.' });
            }
        }

        const isRoleChanged = Boolean(role && role !== existing.role);
        const effectiveRole = role || existing.role;

        const ROLE_TO_DEFAULT_GROUP = {
            STUDENT: 'SYSTEM_STUDENT_BASE',
            LECTURER: 'GVHD',
            ADMIN: 'QUAN_TRI_VIEN',
        };

        const syncRoleGroupsAndAuditTx = async (tx, userId, oldRole, nextRole) => {
            if (nextRole === 'STUDENT') {
                await tx.userPermissionGroup.deleteMany({
                    where: { userId },
                });
            } else {
                const oldRoleGroups = [ROLE_TO_DEFAULT_GROUP[oldRole]];
                if (oldRole === 'LECTURER') {
                    oldRoleGroups.push('GIAM_DOC_CHUONG_TRINH', 'THU_KY');
                }

                await tx.userPermissionGroup.deleteMany({
                    where: {
                        userId,
                        permissionGroup: { code: { in: oldRoleGroups.filter(Boolean) } },
                    },
                });
            }

            const newGroupCode = ROLE_TO_DEFAULT_GROUP[nextRole];
            if (newGroupCode) {
                const group = await tx.permissionGroup.findUnique({ where: { code: newGroupCode } });
                if (group) {
                    await tx.userPermissionGroup.create({
                        data: {
                            userId,
                            permissionGroupId: group.id,
                        },
                    });
                }
            }

            if (req.user?.id) {
                await tx.auditLog.create({
                    data: {
                        userId: req.user.id,
                        action: 'UPDATE_USER_ROLE',
                        entityType: 'User',
                        entityId: String(userId),
                        details: {
                            previousRole: oldRole,
                            newRole: nextRole,
                        },
                        ipAddress: req.ip || null,
                    },
                });
            }
        };

        if (effectiveRole === 'STUDENT') {
            const rawDob = req.body.dateOfBirth !== undefined
                ? req.body.dateOfBirth
                : (existing.studentProfile?.dateOfBirth || (isRoleChanged ? '01/01/2000' : undefined));

            let normalizedDob = rawDob;
            if (rawDob instanceof Date && !isNaN(rawDob.getTime())) {
                const d = String(rawDob.getDate()).padStart(2, '0');
                const m = String(rawDob.getMonth() + 1).padStart(2, '0');
                const y = rawDob.getFullYear();
                normalizedDob = `${d}/${m}/${y}`;
            } else if (typeof rawDob === 'string') {
                const trimmed = rawDob.trim();
                const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (isoMatch) {
                    normalizedDob = `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
                }
            }

            const mergedPayload = {
                code: code !== undefined ? code : existing.code,
                fullName: fullName !== undefined ? fullName : existing.fullName,
                email: email !== undefined ? email : existing.email,
                phone: phone !== undefined ? phone : (existing.phone || (isRoleChanged ? '0900000000' : '')),
                gender: req.body.gender !== undefined
                    ? req.body.gender
                    : (existing.studentProfile?.gender || (isRoleChanged ? 'OTHER' : undefined)),
                dateOfBirth: normalizedDob,
                className: (req.body.className || req.body.lop) !== undefined
                    ? (req.body.className || req.body.lop)
                    : (existing.studentProfile?.className || (isRoleChanged ? 'CHUA_PHAN_LOP' : undefined)),
                major: (req.body.major || req.body.nganh) !== undefined
                    ? (req.body.major || req.body.nganh)
                    : (existing.studentProfile?.major || (isRoleChanged ? 'Công Nghệ Thông Tin' : undefined)),
                academicYear: (req.body.academicYear ?? req.body.khoaDaoTao ?? req.body.khoa) !== undefined
                    ? (req.body.academicYear ?? req.body.khoaDaoTao ?? req.body.khoa)
                    : existing.studentProfile?.academicYear,
                placeOfBirth: (req.body.placeOfBirth ?? req.body.noiSinh) !== undefined
                    ? (req.body.placeOfBirth ?? req.body.noiSinh)
                    : existing.studentProfile?.placeOfBirth,
            };

            let validated;
            try {
                validated = validateStudentPayload(mergedPayload);
            } catch (validationErr) {
                return res.status(400).json({
                    success: false,
                    message: validationErr.message,
                    errors: validationErr.errors || [validationErr.message],
                });
            }

            const updated = await prisma.$transaction(async (tx) => {
                const userUpdateData = {
                    fullName: validated.user.fullName,
                    email: validated.user.email,
                    code: validated.user.code,
                    role: 'STUDENT',
                    department: null,
                    academicTitle: null,
                    phone: validated.user.phone,
                };
                if (isRoleChanged) {
                    userUpdateData.permissionVersion = { increment: 1 };
                }

                const user = await tx.user.update({
                    where: { id: existing.id },
                    data: userUpdateData,
                    select: {
                        id: true,
                        email: true,
                        fullName: true,
                        code: true,
                        role: true,
                        department: true,
                        academicTitle: true,
                        phone: true,
                        isActive: true,
                        createdAt: true,
                    },
                });

                const studentProfile = await tx.studentProfile.upsert({
                    where: { studentId: existing.id },
                    create: {
                        studentId: existing.id,
                        gender: validated.studentProfile.gender,
                        dateOfBirth: validated.studentProfile.dateOfBirth,
                        className: validated.studentProfile.className,
                        major: validated.studentProfile.major,
                        academicYear: validated.studentProfile.academicYear,
                        placeOfBirth: validated.studentProfile.placeOfBirth,
                    },
                    update: {
                        gender: validated.studentProfile.gender,
                        dateOfBirth: validated.studentProfile.dateOfBirth,
                        className: validated.studentProfile.className,
                        major: validated.studentProfile.major,
                        academicYear: validated.studentProfile.academicYear,
                        placeOfBirth: validated.studentProfile.placeOfBirth,
                    },
                    select: {
                        studentId: true,
                        gender: true,
                        dateOfBirth: true,
                        className: true,
                        major: true,
                        academicYear: true,
                        placeOfBirth: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                });

                if (isRoleChanged) {
                    await syncRoleGroupsAndAuditTx(tx, existing.id, existing.role, 'STUDENT');
                }

                return {
                    ...user,
                    studentProfile,
                };
            });

            if (isRoleChanged || existing.department !== null) {
                clearAuthCache(existing.id);
            }
            if (isRoleChanged) {
                closeUserConnections(existing.id, 4001, 'Account updated');
            }

            return res.json({ success: true, message: 'Cập nhật người dùng thành công.', data: updated });
        }

        const updateData = {};
        if (fullName) updateData.fullName = fullName;
        if (email) updateData.email = email;
        if (code) updateData.code = code;
        if (role) updateData.role = role;
        if (department !== undefined) updateData.department = department;
        if (phone !== undefined) updateData.phone = phone;
        if (effectiveRole === 'LECTURER') {
            if (department !== undefined) {
                const trimmedDept = department === null ? '' : String(department).trim();
                if (trimmedDept) {
                    const canonicalDept = normalizeLecturerDepartment(trimmedDept);
                    if (!canonicalDept) {
                        return res.status(400).json({
                            success: false,
                            message: 'Bộ môn không hợp lệ. Vui lòng chọn: Công Nghệ Thông Tin hoặc Hệ thống Thông tin.',
                        });
                    }
                    updateData.department = canonicalDept;
                } else {
                    updateData.department = null;
                }
            }
            if (academicTitle !== undefined) updateData.academicTitle = academicTitle;
            if (req.body.expertiseAreas !== undefined) {
                const normalized = normalizeExpertiseAreas(req.body.expertiseAreas);
                if (normalized.length === 0) {
                    return res.status(400).json({
                        success: false,
                        code: 'LECTURER_EXPERTISE_REQUIRED',
                        message: 'Chuyên môn giảng viên không được để trống.',
                    });
                }
                updateData.expertiseAreas = normalized;
            }
        }
        if (effectiveRole !== 'LECTURER') {
            updateData.academicTitle = null;
            if (isRoleChanged) {
                updateData.expertiseAreas = [];
            }
        }
        if (isRoleChanged) {
            updateData.permissionVersion = { increment: 1 };
        }

        const updated = await prisma.$transaction(async (tx) => {
            const willBeProgramDirector = targetBelongsToProgramDirector(existing) && !isRoleChanged;
            if (willBeProgramDirector && department !== undefined) {
                await assertUniqueProgramDirectorPerDepartment(tx, {
                    userId: existing.id,
                    department: updateData.department,
                    willBeProgramDirector: true,
                });
            }

            const user = await tx.user.update({
                where: { id: parseInt(id, 10) },
                data: updateData,
                select: {
                    id: true,
                    email: true,
                    fullName: true,
                    code: true,
                    role: true,
                    department: true,
                    academicTitle: true,
                    expertiseAreas: true,
                    phone: true,
                    isActive: true,
                    createdAt: true,
                },
            });

            if (isRoleChanged) {
                await syncRoleGroupsAndAuditTx(tx, existing.id, existing.role, role);
            }

            if (req.user?.id && tx.auditLog?.create) {
                await tx.auditLog.create({
                    data: {
                        userId: req.user.id,
                        action: 'UPDATE_USER',
                        entityType: 'User',
                        entityId: String(existing.id),
                        details: {
                            previousDepartment: existing.department || null,
                            department: user.department || null,
                        },
                        ipAddress: req.ip || null,
                    },
                });
            }

            return user;
        }, { isolationLevel: 'Serializable' });

        const isDepartmentChanged = department !== undefined && updated.department !== existing.department;
        const isActiveChanged = typeof updated.isActive === 'boolean' && updated.isActive !== existing.isActive;
        if (isRoleChanged || isDepartmentChanged || isActiveChanged) {
            clearAuthCache(existing.id);
        }
        if ((isActiveChanged && updated.isActive === false) || isRoleChanged) {
            closeUserConnections(existing.id, 4001, 'Session revoked');
        }

        res.json({ success: true, message: 'Cập nhật người dùng thành công.', data: updated });
    } catch (error) {
        if (error?.statusCode && error?.code) {
            return res.status(error.statusCode).json({
                success: false,
                code: error.code,
                error: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

/**
 * PATCH /api/users/:id/toggle-active
 * Admin khóa / mở khóa tài khoản
 */
const toggleActive = async (req, res, next) => {
    try {
        const { id } = req.params;

        const existing = await prisma.user.findUnique({
            where: { id: parseInt(id) },
            include: {
                permissionGroups: {
                    include: { permissionGroup: { select: { code: true } } },
                },
            },
        });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        // Không cho khóa chính mình
        if (existing.id === req.user.id) {
            return res.status(400).json({ success: false, message: 'Bạn không thể khóa chính tài khoản của mình.' });
        }

        if (targetBelongsToProtectedAcademicGroup(existing) && !hasAcademicAdminAuthority(req.user)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_ACADEMIC_PROTECTED',
                message: 'Không có thẩm quyền khóa hoặc mở khóa tài khoản thuộc nhóm học vụ được bảo vệ.',
            });
        }

        if (existing.role === 'ADMIN' && existing.id !== req.user?.id && !hasAnyCapability(req.user, PERMISSIONS.PERMISSION_GROUP_MANAGE)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Không có thẩm quyền khóa hoặc mở khóa tài khoản Quản trị viên khác.',
            });
        }

        const nextIsActive = !existing.isActive;
        const user = await prisma.$transaction(async (tx) => {
            if (nextIsActive && targetBelongsToProgramDirector(existing)) {
                await assertUniqueProgramDirectorPerDepartment(tx, {
                    userId: existing.id,
                    department: existing.department,
                    willBeProgramDirector: true,
                });
            }

            return tx.user.update({
                where: { id: parseInt(id, 10) },
                data: {
                    isActive: nextIsActive,
                    permissionVersion: { increment: 1 },
                },
                select: { id: true, fullName: true, isActive: true },
            });
        }, { isolationLevel: 'Serializable' });
        clearAuthCache(existing.id);
        if (!user.isActive) {
            closeUserConnections(existing.id, 4001, 'Account locked');
        }

        res.json({
            success: true,
            message: user.isActive ? `Đã mở khóa tài khoản ${user.fullName}.` : `Đã khóa tài khoản ${user.fullName}.`,
            data: user,
        });
    } catch (error) {
        if (error?.statusCode && error?.code) {
            return res.status(error.statusCode).json({
                success: false,
                code: error.code,
                error: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

/**
 * DELETE /api/users/:id
 * Admin xóa người dùng
 */
const deleteUser = async (req, res, next) => {
    try {
        const { id } = req.params;

        const existing = await prisma.user.findUnique({
            where: { id: parseInt(id) },
            include: {
                permissionGroups: {
                    include: { permissionGroup: { select: { code: true } } },
                },
            },
        });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        // Không cho xóa chính mình
        if (existing.id === req.user.id) {
            return res.status(400).json({ success: false, message: 'Bạn không thể xóa chính tài khoản của mình.' });
        }

        if (targetBelongsToProtectedAcademicGroup(existing) && !hasAcademicAdminAuthority(req.user)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_ACADEMIC_PROTECTED',
                message: 'Không có thẩm quyền xóa tài khoản thuộc nhóm học vụ được bảo vệ.',
            });
        }

        if (existing.role === 'ADMIN' && existing.id !== req.user?.id && !hasAnyCapability(req.user, PERMISSIONS.PERMISSION_GROUP_MANAGE)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Không có thẩm quyền xóa tài khoản Quản trị viên khác.',
            });
        }

        await prisma.user.delete({ where: { id: parseInt(id) } });
        clearAuthCache(existing.id);
        closeUserConnections(existing.id, 4001, 'Account deleted');

        res.json({ success: true, message: `Đã xóa người dùng: ${existing.fullName}.` });
    } catch (error) {
        // Foreign key constraint
        if (error.code === 'P2003') {
            return res.status(400).json({
                success: false,
                message: 'Không thể xóa người dùng này vì đã có dữ liệu liên kết (nhóm, đề tài, ...). Hãy thử khóa tài khoản thay vì xóa.',
            });
        }
        next(error);
    }
};

/**
 * POST /api/users/:id/reset-password
 * Admin reset mật khẩu về mã số
 */
const resetPassword = async (req, res, next) => {
    try {
        const { id } = req.params;

        const existing = await prisma.user.findUnique({
            where: { id: parseInt(id) },
            include: {
                permissionGroups: {
                    include: { permissionGroup: { select: { code: true } } },
                },
            },
        });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        if (targetBelongsToProtectedAcademicGroup(existing) && !hasAcademicAdminAuthority(req.user)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_ACADEMIC_PROTECTED',
                message: 'Không có thẩm quyền đặt lại mật khẩu tài khoản thuộc nhóm học vụ được bảo vệ.',
            });
        }

        if (existing.role === 'ADMIN' && existing.id !== req.user?.id && !hasAnyCapability(req.user, PERMISSIONS.PERMISSION_GROUP_MANAGE)) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN',
                message: 'Không có thẩm quyền đặt lại mật khẩu tài khoản Quản trị viên khác.',
            });
        }

        const hashedPassword = await bcrypt.hash(existing.code, 10);
        await prisma.user.update({
            where: { id: parseInt(id) },
            data: {
                passwordHash: hashedPassword,
                permissionVersion: { increment: 1 },
            },
        });
        clearAuthCache(existing.id);
        closeUserConnections(existing.id, 4001, 'Password reset');

        res.json({
            success: true,
            message: `Đã reset mật khẩu của ${existing.fullName} về mã số: ${existing.code}`,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/users/:id/permissions
 * Xem nhóm quyền + permission của user
 */
const getUserPermissions = async (req, res, next) => {
    try {
        const { id } = req.params;
        const existing = await prisma.user.findUnique({ where: { id: parseInt(id) } });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        const { setUserGroups, getUserPermissions: fetchPermissions } = require('../services/permissionService');
        const data = await fetchPermissions(id);
        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/users/:id/permission-groups
 * Gán nhóm quyền cho user (thay thế toàn bộ)
 */
const updateUserPermissionGroups = async (req, res, next) => {
    try {
        const { id } = req.params;
        const targetUserId = parseInt(id, 10);
        const { groupIds } = req.body;

        const existing = await prisma.user.findUnique({ where: { id: targetUserId } });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
        }

        if (existing.role === 'STUDENT') {
            return res.status(400).json({
                success: false,
                code: 'STUDENT_CANNOT_HAVE_PERMISSION_GROUPS',
                message: 'Tài khoản Sinh viên không thể gán nhóm quyền chức vụ.',
            });
        }

        if (targetUserId === req.user?.id) {
            return res.status(403).json({
                success: false,
                error: 'CANNOT_ASSIGN_PERMISSIONS_TO_SELF',
                message: 'Không thể tự gán nhóm quyền cho chính mình.',
            });
        }

        if (!Array.isArray(groupIds)) {
            return res.status(400).json({ success: false, message: 'groupIds phải là mảng.' });
        }

        const groupIdsInt = [...new Set(groupIds.map((v) => parseInt(v, 10)).filter((v) => !isNaN(v)))];

        const { setUserGroups } = require('../services/permissionService');
        await setUserGroups(targetUserId, groupIdsInt, req.user);
        clearAuthCache(targetUserId);

        res.json({ success: true, message: 'Cập nhật nhóm quyền thành công.' });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                error: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

/**
 * GET /api/users/template
 * Tải file mẫu Excel cho Sinh viên hoặc Giảng viên
 */
const downloadUserTemplate = async (req, res, next) => {
    try {
        const { role = 'STUDENT' } = req.query;
        const { generateStudentTemplateBuffer, generateLecturerTemplateBuffer } = require('../utils/excelHelper');

        if (role === 'LECTURER') {
            const buffer = generateLecturerTemplateBuffer();
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename="Mau_Import_Giang_Vien.xlsx"');
            return res.send(buffer);
        }

        const buffer = generateStudentTemplateBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Mau_Import_Sinh_Vien.xlsx"');
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

const normalizeAcademicTitle = (title) => {
    if (!title) return null;
    const str = String(title).trim().toUpperCase();
    if (str.includes('PHO_GIAO_SU') || str.includes('PHÓ GIÁO SƯ') || str.includes('PGS')) return 'PHO_GIAO_SU';
    if (str.includes('TIEN_SI') || str.includes('TIẾN SĨ') || str.includes('TS')) return 'TIEN_SI';
    if (str.includes('THAC_SI') || str.includes('THẠC SĨ') || str.includes('THS')) return 'THAC_SI';
    return 'THAC_SI';
};

/**
 * POST /api/users/import-excel
 * Import người dùng từ danh sách đã parse
 * Body: { role: 'STUDENT'|'LECTURER', items: [...], onDuplicate: 'SKIP'|'UPDATE' }
 */
const importUsersExcel = async (req, res, next) => {
    try {
        const { role = 'STUDENT', items, onDuplicate = 'SKIP' } = req.body;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Danh sách import không được để trống.' });
        }

        if (!['STUDENT', 'LECTURER'].includes(role)) {
            return res.status(400).json({
                success: false,
                code: 'ADMIN_IMPORT_FORBIDDEN',
                message: 'Không được phép import tài khoản Quản trị viên qua file Excel.',
            });
        }

        const validRole = role;

        if (validRole === 'STUDENT') {
            const errorRows = [];
            const parsedStudentRows = [];

            // 1. Validate each student row using studentProfileService
            items.forEach((item, index) => {
                const rowIdx = index + 1;
                const result = validateStudentPayload(item, { throwOnError: false });

                if (!result.isValid) {
                    result.errors.forEach((err) => {
                        errorRows.push({
                            row: rowIdx,
                            code: result.normalized.code || '',
                            mssv: result.normalized.code || '',
                            message: err,
                        });
                    });
                } else {
                    parsedStudentRows.push({
                        rowIdx,
                        data: result.data,
                        normalized: result.normalized,
                    });
                }
            });

            // 2. In-file duplicate checks for MSSV and Email
            const seenCodes = new Map();
            const seenEmails = new Map();

            items.forEach((item, index) => {
                const rowIdx = index + 1;
                const normalized = normalizeStudentPayload(item);
                const code = normalized.code;
                const email = normalized.email;

                if (code) {
                    if (seenCodes.has(code)) {
                        errorRows.push({
                            row: rowIdx,
                            code,
                            mssv: code,
                            message: 'Mã số sinh viên bị trùng lặp trong file import',
                        });
                    } else {
                        seenCodes.set(code, rowIdx);
                    }
                }

                if (email) {
                    if (seenEmails.has(email)) {
                        errorRows.push({
                            row: rowIdx,
                            code: code || '',
                            mssv: code || '',
                            message: 'Email bị trùng lặp trong file import',
                        });
                    } else {
                        seenEmails.set(email, rowIdx);
                    }
                }
            });

            // 3. Database collision checks
            const allCodes = Array.from(seenCodes.keys());
            const allEmails = Array.from(seenEmails.keys());

            const existingUsers = (allCodes.length > 0 || allEmails.length > 0)
                ? await prisma.user.findMany({
                      where: {
                          OR: [
                              ...(allCodes.length > 0 ? [{ code: { in: allCodes } }] : []),
                              ...(allEmails.length > 0 ? [{ email: { in: allEmails } }] : []),
                          ],
                      },
                      select: { id: true, code: true, email: true, role: true },
                  })
                : [];

            const existingByCodeMap = new Map();
            const existingByEmailMap = new Map();
            existingUsers.forEach((u) => {
                if (u.code) existingByCodeMap.set(u.code, u);
                if (u.email) existingByEmailMap.set(u.email.toLowerCase(), u);
            });

            items.forEach((item, index) => {
                const rowIdx = index + 1;
                const normalized = normalizeStudentPayload(item);
                const code = normalized.code;
                const email = normalized.email;

                const userByCode = code ? existingByCodeMap.get(code) : null;
                const userByEmail = email ? existingByEmailMap.get(email) : null;

                if (onDuplicate === 'UPDATE') {
                    if (userByCode && userByEmail && userByCode.id !== userByEmail.id) {
                        errorRows.push({
                            row: rowIdx,
                            code: code || '',
                            mssv: code || '',
                            message: 'Mã số sinh viên và email thuộc hai tài khoản khác nhau trong hệ thống',
                        });
                    }
                } else if (onDuplicate !== 'SKIP') {
                    if (userByCode) {
                        errorRows.push({
                            row: rowIdx,
                            code: code || '',
                            mssv: code || '',
                            message: 'Mã số sinh viên đã tồn tại trong hệ thống',
                        });
                    }
                    if (userByEmail) {
                        errorRows.push({
                            row: rowIdx,
                            code: code || '',
                            mssv: code || '',
                            message: 'Email đã tồn tại trong hệ thống',
                        });
                    }
                }
            });

            // ALL-OR-NOTHING: ZERO database writes if ANY row is invalid
            if (errorRows.length > 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Dữ liệu import không hợp lệ. Vui lòng kiểm tra lại các dòng lỗi.',
                    errors: errorRows,
                });
            }

            // 100% valid: Commit all Users and StudentProfiles atomically
            let createdCount = 0;
            let updatedCount = 0;
            let skippedCount = 0;

            await prisma.$transaction(async (tx) => {
                for (const row of parsedStudentRows) {
                    const { user, studentProfile } = row.data;
                    const existing = existingByCodeMap.get(user.code) || existingByEmailMap.get(user.email);

                    if (existing && onDuplicate === 'UPDATE') {
                        if (existing.role !== 'STUDENT') {
                            skippedCount++;
                            continue;
                        }

                        await tx.user.update({
                            where: { id: existing.id },
                            data: {
                                fullName: user.fullName,
                                email: user.email,
                                code: user.code,
                                role: 'STUDENT',
                                department: null,
                                academicTitle: null,
                                phone: user.phone,
                            },
                        });

                        await tx.studentProfile.upsert({
                            where: { studentId: existing.id },
                            create: {
                                studentId: existing.id,
                                gender: studentProfile.gender,
                                dateOfBirth: studentProfile.dateOfBirth,
                                className: studentProfile.className,
                                major: studentProfile.major,
                                academicYear: studentProfile.academicYear,
                                placeOfBirth: studentProfile.placeOfBirth,
                            },
                            update: {
                                gender: studentProfile.gender,
                                dateOfBirth: studentProfile.dateOfBirth,
                                className: studentProfile.className,
                                major: studentProfile.major,
                                ...(row.normalized?._hasAcademicYear ? { academicYear: studentProfile.academicYear } : {}),
                                ...(row.normalized?._hasPlaceOfBirth ? { placeOfBirth: studentProfile.placeOfBirth } : {}),
                            },
                        });

                        updatedCount++;
                    } else if (existing && onDuplicate === 'SKIP') {
                        skippedCount++;
                        continue;
                    } else {
                        const passwordHash = await bcrypt.hash(user.code, 10);
                        const newUser = await tx.user.create({
                            data: {
                                code: user.code,
                                fullName: user.fullName,
                                email: user.email,
                                phone: user.phone,
                                role: 'STUDENT',
                                department: null,
                                academicTitle: null,
                                passwordHash,
                                isActive: true,
                            },
                        });

                        await tx.studentProfile.create({
                            data: {
                                studentId: newUser.id,
                                gender: studentProfile.gender,
                                dateOfBirth: studentProfile.dateOfBirth,
                                className: studentProfile.className,
                                major: studentProfile.major,
                                academicYear: studentProfile.academicYear,
                                placeOfBirth: studentProfile.placeOfBirth,
                            },
                        });

                        createdCount++;
                    }
                }
            });

            return res.json({
                success: true,
                message: `Import hoàn tất: Tạo mới ${createdCount}, Cập nhật ${updatedCount}, Bỏ qua ${skippedCount}, Lỗi 0`,
                data: {
                    total: items.length,
                    createdCount,
                    updatedCount,
                    skippedCount,
                    errors: [],
                },
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        const errorRows = [];
        const validatedItems = [];

        items.forEach((item, index) => {
            const rowIdx = index + 1;
            const code = item.code || item['Mã SV (*)'] || item['Mã GV (*)'] || item['Mã SV'] || item['Mã GV'] || item['Mã số'];
            const fullName = item.fullName || item['Họ và tên (*)'] || item['Họ và tên'] || item['Họ tên'];
            const email = item.email || item['Email (*)'] || item['Email'];
            const phone = item.phone || item['Số điện thoại'] || item['SĐT'] || null;
            const department = item.department || item['Bộ môn / Khoa'] || item['Bộ môn'] || item['Khoa'] || null;
            const rawTitle = item.academicTitle || item['Học vị (*)'] || item['Học vị'] || null;
            const rawExpertise = item.expertiseAreas ?? item['Chuyên môn (*)'] ?? item['Chuyên môn'] ?? item['Lĩnh vực chuyên môn'] ?? null;

            if (!code || !String(code).trim()) {
                errorRows.push({ row: rowIdx, code: '', message: 'Thiếu mã số (code)' });
                return;
            }

            if (!fullName || !String(fullName).trim()) {
                errorRows.push({ row: rowIdx, code: String(code), message: 'Thiếu họ và tên' });
                return;
            }

            if (!email || !emailRegex.test(String(email).trim())) {
                errorRows.push({ row: rowIdx, code: String(code), message: 'Email không hợp lệ' });
                return;
            }

            const cleanCode = String(code).trim().toUpperCase();
            const cleanEmail = String(email).trim().toLowerCase();
            const cleanFullName = String(fullName).trim();
            const cleanPhone = phone ? String(phone).trim() : null;
            const cleanDept = department ? (normalizeLecturerDepartment(department) || String(department).trim()) : null;
            const academicTitle = validRole === 'LECTURER' ? normalizeAcademicTitle(rawTitle) : null;
            const expertiseAreas = validRole === 'LECTURER' ? normalizeExpertiseAreas(rawExpertise) : [];

            validatedItems.push({
                rowIdx,
                code: cleanCode,
                email: cleanEmail,
                fullName: cleanFullName,
                phone: cleanPhone,
                department: cleanDept,
                academicTitle,
                expertiseAreas,
            });
        });

        // Kiểm tra trùng lặp trong nội bộ file
        const seenCodes = new Set();
        const seenEmails = new Set();
        const nonDuplicateItems = [];

        for (const row of validatedItems) {
            if (seenCodes.has(row.code)) {
                errorRows.push({ row: row.rowIdx, code: row.code, message: 'Mã số bị trùng lặp trong file import' });
                continue;
            }
            if (seenEmails.has(row.email)) {
                errorRows.push({ row: row.rowIdx, code: row.code, message: 'Email bị trùng lặp trong file import' });
                continue;
            }
            seenCodes.add(row.code);
            seenEmails.add(row.email);
            nonDuplicateItems.push(row);
        }

        let createdCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;

        await prisma.$transaction(async (tx) => {
            for (const row of nonDuplicateItems) {
                // Kiểm tra xem user đã tồn tại theo code hoặc email
                const existing = await tx.user.findFirst({
                    where: {
                        OR: [
                            { code: row.code },
                            { email: row.email },
                        ],
                    },
                    include: {
                        permissionGroups: {
                            include: { permissionGroup: { select: { code: true } } },
                        },
                    },
                });

                if (existing) {
                    if (onDuplicate === 'UPDATE') {
                        if (existing.role === 'ADMIN' || targetBelongsToProgramDirector(existing)) {
                            skippedCount++;
                            continue;
                        }
                        await tx.user.update({
                            where: { id: existing.id },
                            data: {
                                fullName: row.fullName,
                                phone: row.phone || existing.phone,
                                department: row.department || existing.department,
                                ...(validRole === 'LECTURER' && row.academicTitle ? { academicTitle: row.academicTitle } : {}),
                                ...(validRole === 'LECTURER' && row.expertiseAreas?.length ? { expertiseAreas: row.expertiseAreas } : {}),
                            },
                        });
                        updatedCount++;
                    } else {
                        skippedCount++;
                    }
                } else {
                    const passwordHash = await bcrypt.hash(row.code, 10);
                    const newUser = await tx.user.create({
                        data: {
                            email: row.email,
                            fullName: row.fullName,
                            code: row.code,
                            role: validRole,
                            phone: row.phone,
                            department: row.department,
                            academicTitle: row.academicTitle,
                            expertiseAreas: validRole === 'LECTURER' ? (row.expertiseAreas || []) : [],
                            passwordHash,
                            isActive: true,
                        },
                    });

                    const defaultGroupCode = validRole === 'LECTURER' ? 'GVHD' : null;
                    if (defaultGroupCode) {
                        const group = await tx.permissionGroup.findUnique({ where: { code: defaultGroupCode } });
                        if (group) {
                            await tx.userPermissionGroup.create({
                                data: {
                                    userId: newUser.id,
                                    permissionGroupId: group.id,
                                },
                            });
                        }
                    }

                    createdCount++;
                }
            }
        });

        res.json({
            success: true,
            message: `Import hoàn tất: Tạo mới ${createdCount}, Cập nhật ${updatedCount}, Bỏ qua ${skippedCount}, Lỗi ${errorRows.length}`,
            data: {
                total: items.length,
                createdCount,
                updatedCount,
                skippedCount,
                errors: errorRows,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/users/export-excel
 * Xuất danh sách người dùng ra file Excel
 */
const exportUsersExcel = async (req, res, next) => {
    try {
        const { role, department, status, search } = req.query;
        const { createExcelBuffer } = require('../utils/excelHelper');

        const conditions = [];
        if (role) conditions.push({ role });
        if (department) conditions.push({ department: { contains: department, mode: 'insensitive' } });
        if (status === 'active') conditions.push({ isActive: true });
        if (status === 'locked') conditions.push({ isActive: false });
        if (search) {
            conditions.push({
                OR: [
                    { fullName: { contains: search, mode: 'insensitive' } },
                    { email: { contains: search, mode: 'insensitive' } },
                    { code: { contains: search, mode: 'insensitive' } },
                ],
            });
        }

        const where = conditions.length > 0 ? { AND: conditions } : {};

        const users = await prisma.user.findMany({
            where,
            include: {
                studentProfile: true,
            },
            orderBy: [{ role: 'asc' }, { code: 'asc' }],
        });

        if (role === 'STUDENT') {
            const rows = users.map((u) => {
                let genderStr = '';
                if (u.studentProfile?.gender === 'MALE') genderStr = 'Nam';
                else if (u.studentProfile?.gender === 'FEMALE') genderStr = 'Nữ';
                else if (u.studentProfile?.gender === 'OTHER') genderStr = 'Khác';

                let dobStr = '';
                if (u.studentProfile?.dateOfBirth) {
                    const dob = new Date(u.studentProfile.dateOfBirth);
                    const day = String(dob.getUTCDate()).padStart(2, '0');
                    const month = String(dob.getUTCMonth() + 1).padStart(2, '0');
                    const year = dob.getUTCFullYear();
                    dobStr = `${day}/${month}/${year}`;
                }

                return {
                    'MSSV (*)': u.code,
                    'Họ và tên (*)': u.fullName,
                    'Giới tính (*)': genderStr,
                    'Ngày sinh (*)': dobStr,
                    'Số điện thoại (*)': u.phone || '',
                    'Lớp (*)': u.studentProfile?.className || '',
                    'Email (*)': u.email,
                    'Ngành (*)': u.studentProfile?.major || '',
                };
            });

            const colWidths = [
                { wch: 16 },
                { wch: 26 },
                { wch: 14 },
                { wch: 16 },
                { wch: 16 },
                { wch: 16 },
                { wch: 34 },
                { wch: 26 },
            ];

            const buffer = createExcelBuffer('Danh_Sach_Sinh_Vien', rows, colWidths);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="Danh_sach_sinh_vien_${Date.now()}.xlsx"`);
            return res.send(buffer);
        }

        const rows = users.map((u) => {
            let titleStr = '';
            if (u.academicTitle === 'PHO_GIAO_SU') titleStr = 'Phó Giáo sư';
            else if (u.academicTitle === 'TIEN_SI') titleStr = 'Tiến sĩ';
            else if (u.academicTitle === 'THAC_SI') titleStr = 'Thạc sĩ';

            let roleStr = 'Sinh viên';
            if (u.role === 'LECTURER') roleStr = 'Giảng viên';
            if (u.role === 'ADMIN') roleStr = 'Quản trị viên';

            return {
                'Mã số': u.code,
                'Họ và tên': u.fullName,
                'Email': u.email,
                'Vai trò': roleStr,
                'Bộ môn / Khoa': u.role === 'STUDENT' ? (u.studentProfile?.major || '') : (u.department || ''),
                'Số điện thoại': u.phone || '',
                'Học vị': titleStr,
                'Trạng thái': u.isActive ? 'Hoạt động' : 'Bị khóa',
                'Ngày tạo': u.createdAt ? new Date(u.createdAt).toLocaleDateString('vi-VN') : '',
            };
        });

        const colWidths = [
            { wch: 14 },
            { wch: 26 },
            { wch: 32 },
            { wch: 16 },
            { wch: 30 },
            { wch: 16 },
            { wch: 16 },
            { wch: 14 },
            { wch: 16 },
        ];

        const buffer = createExcelBuffer('Danh_Sach_Nguoi_Dung', rows, colWidths);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Danh_sach_nguoi_dung_${Date.now()}.xlsx"`);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/users/public-lecturers
 * Lấy danh sách giảng viên công khai (không cần login) để hiển thị trên Homepage
 */
const getPublicLecturers = async (req, res, next) => {
    try {
        const { search, department } = req.query;
        const where = buildAcademicLecturerWhere();

        if (department && department !== 'ALL') {
            where.department = { contains: department, mode: 'insensitive' };
        }

        if (search && search.trim()) {
            const keyword = search.trim();
            where.OR = [
                { fullName: { contains: keyword, mode: 'insensitive' } },
                { code: { contains: keyword, mode: 'insensitive' } },
                { department: { contains: keyword, mode: 'insensitive' } },
            ];
        }

        const [lecturers, currentSemester] = await Promise.all([
            prisma.user.findMany({
                where,
                select: {
                    id: true,
                    fullName: true,
                    code: true,
                    academicTitle: true,
                    expertiseAreas: true,
                    department: true,
                    avatarUrl: true,
                    email: true,
                    mentoredTopics: {
                        where: { status: 'APPROVED' },
                        select: {
                            id: true,
                            title: true,
                            description: true,
                        },
                        take: 6,
                    },
                    _count: {
                        select: {
                            mentoredTopics: true,
                        },
                    },
                },
                orderBy: [{ academicTitle: 'desc' }, { fullName: 'asc' }],
            }),
            prisma.semester.findFirst({
                where: { status: { in: ['ONGOING', 'REGISTRATION', 'DEFENSE'] } },
                orderBy: { startDate: 'desc' },
                select: { id: true },
            }).then((found) => found || prisma.semester.findFirst({
                orderBy: { startDate: 'desc' },
                select: { id: true },
            })),
        ]);

        const mentoredCountByLecturerId = new Map();
        if (currentSemester?.id) {
            const activeRegistrations = await prisma.topicRegistration.findMany({
                where: {
                    semesterId: currentSemester.id,
                    status: { notIn: ['REJECTED', 'WITHDRAWN', 'DROPPED'] },
                },
                select: {
                    topic: {
                        select: {
                            mentorId: true,
                        },
                    },
                },
            });
            for (const reg of activeRegistrations) {
                const mId = reg.topic?.mentorId;
                if (mId) {
                    mentoredCountByLecturerId.set(mId, (mentoredCountByLecturerId.get(mId) || 0) + 1);
                }
            }
        }

        const data = lecturers.map((lec) => ({
            ...lec,
            activeMentoredCount: currentSemester?.id
                ? (mentoredCountByLecturerId.get(lec.id) || 0)
                : (lec._count?.mentoredTopics ?? 0),
            maxSlots: getMentorMaxSlots(lec.academicTitle),
        }));

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const getDepartmentProgramDirectors = async (req, res, next) => {
    try {
        const lecturers = await prisma.user.findMany({
            where: buildAcademicLecturerWhere(),
            select: {
                id: true,
                code: true,
                fullName: true,
                email: true,
                department: true,
                academicTitle: true,
                permissionGroups: {
                    select: {
                        permissionGroup: {
                            select: { code: true },
                        },
                    },
                },
            },
            orderBy: { fullName: 'asc' },
        });

        const data = LECTURER_DEPARTMENTS.map((department) => {
            const deptLecturers = lecturers.filter(
                (lec) => normalizeLecturerDepartment(lec.department) === department
            );

            const formatLecturer = (lec) => ({
                id: lec.id,
                code: lec.code,
                fullName: lec.fullName,
                email: lec.email,
                department,
                academicTitle: lec.academicTitle || null,
            });

            const currentDirectorRaw = deptLecturers.find((lec) =>
                (lec.permissionGroups || []).some(
                    (pg) => pg?.permissionGroup?.code === 'GIAM_DOC_CHUONG_TRINH'
                )
            );

            return {
                department,
                majors: DEPARTMENT_MAJORS_MAP[department] || [],
                currentDirector: currentDirectorRaw ? formatLecturer(currentDirectorRaw) : null,
                candidates: deptLecturers.map(formatLecturer),
            };
        });

        res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const assignDepartmentProgramDirector = async (req, res, next) => {
    try {
        const canonicalDepartment = normalizeLecturerDepartment(req.body?.department);
        if (!canonicalDepartment) {
            return res.status(400).json({
                success: false,
                message: `Bộ môn không hợp lệ. Chỉ chấp nhận: ${LECTURER_DEPARTMENTS.join(', ')}.`,
            });
        }

        const lecturerId = Number.parseInt(req.body?.lecturerId, 10);
        if (!Number.isInteger(lecturerId) || lecturerId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng chọn giảng viên hợp lệ để bổ nhiệm.',
            });
        }

        const targetLecturer = await prisma.user.findFirst({
            where: buildAcademicLecturerWhere({ id: lecturerId }),
            select: {
                id: true,
                code: true,
                fullName: true,
                email: true,
                department: true,
            },
        });

        if (!targetLecturer) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy giảng viên học thuật đang hoạt động (tài khoản Thư ký không thể làm Giám đốc chương trình).',
            });
        }

        if (normalizeLecturerDepartment(targetLecturer.department) !== canonicalDepartment) {
            return res.status(400).json({
                success: false,
                message: `Giảng viên ${targetLecturer.fullName} không thuộc bộ môn ${canonicalDepartment}.`,
            });
        }

        const result = await prisma.$transaction(async (tx) => {
            const [gdctGroup, gvhdGroup] = await Promise.all([
                tx.permissionGroup.findUnique({ where: { code: 'GIAM_DOC_CHUONG_TRINH' } }),
                tx.permissionGroup.findUnique({ where: { code: 'GVHD' } }),
            ]);

            if (!gdctGroup) {
                const err = new Error('Chưa cấu hình nhóm quyền GIAM_DOC_CHUONG_TRINH trong hệ thống.');
                err.statusCode = 500;
                throw err;
            }

            const existingDirectorsInSystem = await tx.user.findMany({
                where: {
                    role: 'LECTURER',
                    id: { not: lecturerId },
                    permissionGroups: {
                        some: {
                            permissionGroup: { code: 'GIAM_DOC_CHUONG_TRINH' },
                        },
                    },
                },
                select: {
                    id: true,
                    code: true,
                    fullName: true,
                    email: true,
                    department: true,
                },
            });

            const previousDirectors = existingDirectorsInSystem.filter(
                (dir) => normalizeLecturerDepartment(dir.department) === canonicalDepartment
            );

            const actorPerms = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
            const hasAcademicAuthority = actorPerms.includes(PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC);
            const hasGroupManage = actorPerms.includes(PERMISSIONS.PERMISSION_GROUP_MANAGE);
            const actorGroupCodes = Array.isArray(req.user?.permissionGroupCodes)
                ? req.user.permissionGroupCodes
                : (req.user?.permissionGroups || [])
                    .map((g) => g?.permissionGroup?.code || g?.code)
                    .filter(Boolean);

            if (!hasAcademicAuthority) {
                if (!(hasGroupManage && previousDirectors.length === 0)) {
                    const err = new Error('Chỉ người có thẩm quyền học thuật (PERMISSION_ASSIGN_ACADEMIC) mới được thay thế Giám đốc chương trình đang hoạt động.');
                    err.statusCode = 403;
                    err.code = 'FORBIDDEN_PROGRAM_DIRECTOR_REPLACEMENT';
                    throw err;
                }
            }

            if (actorGroupCodes.includes('GIAM_DOC_CHUONG_TRINH') && !hasGroupManage) {
                if (normalizeLecturerDepartment(req.user?.department) !== canonicalDepartment) {
                    const err = new Error(`Bạn không có quyền bổ nhiệm Giám đốc chương trình cho bộ môn ${canonicalDepartment}.`);
                    err.statusCode = 403;
                    err.code = 'DEPARTMENT_SCOPE_FORBIDDEN';
                    throw err;
                }
                if (previousDirectors.some((d) => d.id !== req.user?.id)) {
                    const err = new Error('Giám đốc chương trình không được phép bãi nhiệm Giám đốc chương trình khác.');
                    err.statusCode = 403;
                    err.code = 'CANNOT_MODIFY_PEER_PROGRAM_DIRECTOR';
                    throw err;
                }
            }

            for (const prev of previousDirectors) {
                await tx.userPermissionGroup.deleteMany({
                    where: {
                        userId: prev.id,
                        permissionGroupId: gdctGroup.id,
                    },
                });
                if (gvhdGroup) {
                    const hasGvhd = await tx.userPermissionGroup.findFirst({
                        where: { userId: prev.id, permissionGroupId: gvhdGroup.id },
                    });
                    if (!hasGvhd) {
                        await tx.userPermissionGroup.create({
                            data: { userId: prev.id, permissionGroupId: gvhdGroup.id },
                        });
                    }
                }
            }

            const hasGdctAlready = await tx.userPermissionGroup.findFirst({
                where: { userId: lecturerId, permissionGroupId: gdctGroup.id },
            });
            if (!hasGdctAlready) {
                await tx.userPermissionGroup.create({
                    data: { userId: lecturerId, permissionGroupId: gdctGroup.id },
                });
            }

            if (gvhdGroup) {
                await tx.userPermissionGroup.deleteMany({
                    where: {
                        userId: lecturerId,
                        permissionGroupId: gvhdGroup.id,
                    },
                });
            }

            const affectedUserIds = [...previousDirectors.map((d) => d.id), lecturerId];
            await invalidatePermissions({
                userIds: affectedUserIds,
                actor: req.user,
                reason: `Bổ nhiệm GĐCT bộ môn ${canonicalDepartment}`,
                tx,
            });

            return {
                department: canonicalDepartment,
                previousDirector: previousDirectors[0] || null,
                previousDirectorIds: previousDirectors.map((d) => d.id),
                newDirector: {
                    id: targetLecturer.id,
                    code: targetLecturer.code,
                    fullName: targetLecturer.fullName,
                    email: targetLecturer.email,
                    department: canonicalDepartment,
                },
            };
        });

        for (const prevId of result.previousDirectorIds || []) {
            try {
                closeUserConnections(prevId, 4001, 'Program director role reassigned');
            } catch (_) {
                // ignore connection close errors
            }
        }
        try {
            await auditLog(
                req.user.id,
                'PROGRAM_DIRECTOR_ASSIGN',
                'User',
                lecturerId,
                { department: canonicalDepartment, previousDirectorIds: result.previousDirectorIds || [] },
                req.ip || null,
            );
        } catch (_) {
            // ignore audit errors
        }

        res.json({
            success: true,
            message: `Đã bổ nhiệm ${result.newDirector.fullName} làm Giám đốc chương trình bộ môn ${canonicalDepartment}.`,
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAllUsers,
    getUserById,
    getPublicLecturers,
    getDepartmentProgramDirectors,
    assignDepartmentProgramDirector,
    createUser,
    updateUser,
    toggleActive,
    deleteUser,
    resetPassword,
    getUserPermissions,
    updateUserPermissionGroups,
    downloadUserTemplate,
    importUsersExcel,
    exportUsersExcel,
};


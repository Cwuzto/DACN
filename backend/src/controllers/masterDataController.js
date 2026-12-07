const prisma = require('../config/database');
const { auditLog } = require('../services/auditLogService');
const capabilityResolver = require('../auth/capabilityResolver');
const { LECTURER_DEPARTMENTS, STUDENT_MAJORS } = require('../constants/academicUnits');

const CODE_REGEX = /^[A-Z0-9_-]{2,20}$/;
const VALID_ACADEMIC_UNIT_TYPES = new Set(['DEPARTMENT', 'MAJOR']);

const DEFAULT_DEPARTMENT_CODE_MAP = {
    'Công Nghệ Thông Tin': 'DEPT_CNTT',
    'Hệ thống Thông tin': 'DEPT_HTTT',
};

const DEFAULT_MAJOR_CODE_MAP = {
    'Công Nghệ Thông Tin': 'MAJ_CNTT',
    'Kỹ thuật Phần mềm': 'MAJ_KTPM',
    'Hệ thống Thông tin': 'MAJ_HTTT',
    'Trí Tuệ Nhân Tạo': 'MAJ_TTNT',
};

const collapseSpaces = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');

const parsePositiveInt = (value) => {
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const parseNonNegativeInt = (value, fallback = 0) => {
    if (value === undefined || value === null || value === '') return fallback;
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
};

const stripVietnameseDiacritics = (value) =>
    String(value || '')
        .replace(/Đ/g, 'D')
        .replace(/đ/g, 'd')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

const buildUnitCodeFromName = (type, name) => {
    const prefix = type === 'DEPARTMENT' ? 'DEPT_' : 'MAJ_';
    const ascii = stripVietnameseDiacritics(name).toUpperCase();
    const words = ascii
        .split(/[^A-Z0-9]+/)
        .map((w) => w.trim())
        .filter(Boolean);

    let suffix = '';
    if (words.length >= 2) {
        suffix = words.map((w) => w[0]).join('');
    } else if (words.length === 1) {
        suffix = words[0];
    }

    if (suffix.length < 2) {
        suffix = ascii.replace(/[^A-Z0-9]+/g, '');
    }

    const maxSuffixLen = 20 - prefix.length;
    const cleanSuffix = (suffix || 'UNIT').slice(0, maxSuffixLen);
    return `${prefix}${cleanSuffix}`;
};

const ensureDefaultProjectCatalog = async () => {
    const count = await prisma.projectCatalog.count();
    if (count > 0) return;

    await prisma.projectCatalog.upsert({
        where: { code: 'DATN' },
        update: {},
        create: {
            code: 'DATN',
            name: 'Đồ án Tốt nghiệp',
            isActive: true,
        },
    });
};

const ensureDefaultAcademicUnits = async () => {
    const [departmentCount, majorCount] = await Promise.all([
        prisma.academicUnit.count({ where: { type: 'DEPARTMENT' } }),
        prisma.academicUnit.count({ where: { type: 'MAJOR' } }),
    ]);

    const seedRows = [];

    if (departmentCount === 0) {
        LECTURER_DEPARTMENTS.forEach((name, idx) => {
            seedRows.push({
                type: 'DEPARTMENT',
                code: DEFAULT_DEPARTMENT_CODE_MAP[name] || buildUnitCodeFromName('DEPARTMENT', name),
                name,
                isActive: true,
                sortOrder: idx + 1,
            });
        });
    }

    if (majorCount === 0) {
        STUDENT_MAJORS.forEach((name, idx) => {
            seedRows.push({
                type: 'MAJOR',
                code: DEFAULT_MAJOR_CODE_MAP[name] || buildUnitCodeFromName('MAJOR', name),
                name,
                isActive: true,
                sortOrder: idx + 1,
            });
        });
    }

    if (seedRows.length > 0) {
        await prisma.academicUnit.createMany({
            data: seedRows,
            skipDuplicates: true,
        });
    }
};

// ==========================================
// PROJECT CATALOGS (DANH MỤC MÔN / LOẠI ĐỒ ÁN)
// ==========================================

const listProjectCatalogs = async (req, res, next) => {
    try {
        const includeInactive = String(req.query.includeInactive).toLowerCase() === 'true';
        const where = includeInactive ? {} : { isActive: true };

        const rows = await prisma.projectCatalog.findMany({
            where,
            include: {
                _count: {
                    select: {
                        topics: true,
                        enrollments: true,
                        lecturerAssignments: true,
                    },
                },
            },
            orderBy: [{ isActive: 'desc' }, { id: 'asc' }],
        });

        res.json({ success: true, data: rows });
    } catch (error) {
        next(error);
    }
};

const createProjectCatalog = async (req, res, next) => {
    try {
        const rawCode = collapseSpaces(req.body.code).toUpperCase();
        const name = collapseSpaces(req.body.name);
        const isActive = req.body.isActive === undefined ? true : Boolean(req.body.isActive);

        if (!rawCode || !CODE_REGEX.test(rawCode)) {
            return res.status(400).json({
                success: false,
                message: 'Mã loại đồ án phải từ 2 đến 20 ký tự, chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).',
            });
        }

        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Tên loại đồ án không được để trống.',
            });
        }

        const existing = await prisma.projectCatalog.findUnique({
            where: { code: rawCode },
            select: { id: true },
        });
        if (existing) {
            return res.status(409).json({
                success: false,
                error: 'PROJECT_CATALOG_CODE_EXISTS',
                message: `Mã loại đồ án "${rawCode}" đã tồn tại.`,
            });
        }

        const created = await prisma.projectCatalog.create({
            data: {
                code: rawCode,
                name,
                isActive,
            },
            include: {
                _count: {
                    select: {
                        topics: true,
                        enrollments: true,
                        lecturerAssignments: true,
                    },
                },
            },
        });

        await auditLog(
            req.user?.id,
            'CREATE_PROJECT_CATALOG',
            'ProjectCatalog',
            created.id,
            { code: created.code, name: created.name, isActive: created.isActive },
            req.ip
        );

        res.status(201).json({
            success: true,
            data: created,
            message: 'Đã thêm loại đồ án mới thành công.',
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                success: false,
                error: 'PROJECT_CATALOG_CODE_EXISTS',
                message: 'Mã loại đồ án đã tồn tại.',
            });
        }
        next(error);
    }
};

const updateProjectCatalog = async (req, res, next) => {
    try {
        const id = parsePositiveInt(req.params.id);
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'ID loại đồ án không hợp lệ.',
            });
        }

        const existing = await prisma.projectCatalog.findUnique({
            where: { id },
        });
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy loại đồ án.',
            });
        }

        const data = {};

        if (req.body.code !== undefined) {
            const normalizedCode = collapseSpaces(req.body.code).toUpperCase();
            if (!CODE_REGEX.test(normalizedCode)) {
                return res.status(400).json({
                    success: false,
                    message: 'Mã loại đồ án phải từ 2 đến 20 ký tự, chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).',
                });
            }
            if (normalizedCode !== existing.code) {
                const duplicate = await prisma.projectCatalog.findUnique({
                    where: { code: normalizedCode },
                    select: { id: true },
                });
                if (duplicate && duplicate.id !== id) {
                    return res.status(409).json({
                        success: false,
                        error: 'PROJECT_CATALOG_CODE_EXISTS',
                        message: `Mã loại đồ án "${normalizedCode}" đã tồn tại.`,
                    });
                }
            }
            data.code = normalizedCode;
        }

        if (req.body.name !== undefined) {
            const name = collapseSpaces(req.body.name);
            if (!name) {
                return res.status(400).json({
                    success: false,
                    message: 'Tên loại đồ án không được để trống.',
                });
            }
            data.name = name;
        }

        if (req.body.isActive !== undefined) {
            data.isActive = Boolean(req.body.isActive);
        }

        const updated = await prisma.projectCatalog.update({
            where: { id },
            data,
            include: {
                _count: {
                    select: {
                        topics: true,
                        enrollments: true,
                        lecturerAssignments: true,
                    },
                },
            },
        });

        await auditLog(
            req.user?.id,
            'UPDATE_PROJECT_CATALOG',
            'ProjectCatalog',
            updated.id,
            { before: { code: existing.code, name: existing.name, isActive: existing.isActive }, after: data },
            req.ip
        );

        res.json({
            success: true,
            data: updated,
            message: 'Đã cập nhật loại đồ án thành công.',
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                success: false,
                error: 'PROJECT_CATALOG_CODE_EXISTS',
                message: 'Mã loại đồ án đã tồn tại.',
            });
        }
        next(error);
    }
};

const deleteProjectCatalog = async (req, res, next) => {
    try {
        const id = parsePositiveInt(req.params.id);
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'ID loại đồ án không hợp lệ.',
            });
        }

        const existing = await prisma.projectCatalog.findUnique({
            where: { id },
            include: {
                _count: {
                    select: {
                        topics: true,
                        enrollments: true,
                        lecturerAssignments: true,
                    },
                },
            },
        });

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy loại đồ án.',
            });
        }

        const totalUsage =
            (existing._count?.topics || 0)
            + (existing._count?.enrollments || 0)
            + (existing._count?.lecturerAssignments || 0);

        if (totalUsage > 0) {
            return res.status(409).json({
                success: false,
                error: 'PROJECT_CATALOG_IN_USE',
                message: `Không thể xóa loại đồ án "${existing.name}" vì đang có ${totalUsage} dữ liệu liên quan. Vui lòng chuyển sang trạng thái "Ngừng áp dụng".`,
            });
        }

        await prisma.projectCatalog.delete({ where: { id } });

        await auditLog(
            req.user?.id,
            'DELETE_PROJECT_CATALOG',
            'ProjectCatalog',
            id,
            { code: existing.code, name: existing.name },
            req.ip
        );

        res.json({
            success: true,
            data: { id },
            message: 'Đã xóa loại đồ án thành công.',
        });
    } catch (error) {
        next(error);
    }
};

// ==========================================
// ACADEMIC UNITS (BỘ MÔN & NGÀNH HỌC)
// ==========================================

const listAcademicUnits = async (req, res, next) => {
    try {
        const rawType = req.query.type ? String(req.query.type).trim().toUpperCase() : null;
        if (rawType && !VALID_ACADEMIC_UNIT_TYPES.has(rawType)) {
            return res.status(400).json({
                success: false,
                message: 'Tham số type chỉ chấp nhận DEPARTMENT hoặc MAJOR.',
            });
        }

        const includeInactive = String(req.query.includeInactive).toLowerCase() === 'true';
        const where = {};
        if (rawType) where.type = rawType;
        if (!includeInactive) where.isActive = true;

        const units = await prisma.academicUnit.findMany({
            where,
            orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        });

        const departmentNames = units.filter((u) => u.type === 'DEPARTMENT').map((u) => u.name);
        const majorNames = units.filter((u) => u.type === 'MAJOR').map((u) => u.name);

        const [deptCounts, majorCounts] = await Promise.all([
            departmentNames.length > 0
                ? prisma.user.groupBy({
                    by: ['department'],
                    where: { department: { in: departmentNames } },
                    _count: { _all: true },
                })
                : [],
            majorNames.length > 0
                ? prisma.studentProfile.groupBy({
                    by: ['major'],
                    where: { major: { in: majorNames } },
                    _count: { _all: true },
                })
                : [],
        ]);

        const deptCountMap = new Map(deptCounts.map((row) => [row.department, row._count._all]));
        const majorCountMap = new Map(majorCounts.map((row) => [row.major, row._count._all]));

        const enriched = units.map((unit) => ({
            ...unit,
            usageCount: unit.type === 'DEPARTMENT'
                ? (deptCountMap.get(unit.name) || 0)
                : (majorCountMap.get(unit.name) || 0),
        }));

        res.json({ success: true, data: enriched });
    } catch (error) {
        next(error);
    }
};

const createAcademicUnit = async (req, res, next) => {
    try {
        const type = String(req.body.type || '').trim().toUpperCase();
        if (!VALID_ACADEMIC_UNIT_TYPES.has(type)) {
            return res.status(400).json({
                success: false,
                message: 'Loại đơn vị học thuật phải là DEPARTMENT (Bộ môn) hoặc MAJOR (Ngành học).',
            });
        }

        const name = collapseSpaces(req.body.name);
        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Tên đơn vị học thuật không được để trống.',
            });
        }

        const sortOrder = parseNonNegativeInt(req.body.sortOrder, 0);
        if (sortOrder === null) {
            return res.status(400).json({
                success: false,
                message: 'Thứ tự hiển thị (sortOrder) phải là số nguyên không âm.',
            });
        }

        const isActive = req.body.isActive === undefined ? true : Boolean(req.body.isActive);

        let code = collapseSpaces(req.body.code).toUpperCase();
        if (!code) {
            const baseCode = buildUnitCodeFromName(type, name);
            code = baseCode;
            let suffix = 2;
            while (await prisma.academicUnit.findUnique({ where: { code }, select: { id: true } })) {
                const suffixStr = `_${suffix}`;
                code = `${baseCode.slice(0, 20 - suffixStr.length)}${suffixStr}`;
                suffix += 1;
            }
        } else if (!CODE_REGEX.test(code)) {
            return res.status(400).json({
                success: false,
                message: 'Mã đơn vị phải từ 2 đến 20 ký tự, chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).',
            });
        }

        const [existingCode, existingName] = await Promise.all([
            prisma.academicUnit.findUnique({ where: { code }, select: { id: true } }),
            prisma.academicUnit.findUnique({
                where: { type_name: { type, name } },
                select: { id: true },
            }),
        ]);

        if (existingCode) {
            return res.status(409).json({
                success: false,
                error: 'ACADEMIC_UNIT_CODE_EXISTS',
                message: `Mã đơn vị "${code}" đã tồn tại.`,
            });
        }

        if (existingName) {
            return res.status(409).json({
                success: false,
                error: 'ACADEMIC_UNIT_NAME_EXISTS',
                message: `${type === 'DEPARTMENT' ? 'Bộ môn' : 'Ngành học'} "${name}" đã tồn tại.`,
            });
        }

        const created = await prisma.academicUnit.create({
            data: {
                type,
                code,
                name,
                sortOrder,
                isActive,
            },
        });

        await auditLog(
            req.user?.id,
            'CREATE_ACADEMIC_UNIT',
            'AcademicUnit',
            created.id,
            { type: created.type, code: created.code, name: created.name, sortOrder: created.sortOrder, isActive: created.isActive },
            req.ip
        );

        res.status(201).json({
            success: true,
            data: { ...created, usageCount: 0 },
            message: `Đã thêm ${type === 'DEPARTMENT' ? 'bộ môn' : 'ngành học'} mới thành công.`,
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                success: false,
                error: 'ACADEMIC_UNIT_DUPLICATE',
                message: 'Mã hoặc tên đơn vị học thuật đã tồn tại.',
            });
        }
        next(error);
    }
};

const updateAcademicUnit = async (req, res, next) => {
    try {
        const id = parsePositiveInt(req.params.id);
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'ID đơn vị học thuật không hợp lệ.',
            });
        }

        const existing = await prisma.academicUnit.findUnique({ where: { id } });
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đơn vị học thuật.',
            });
        }

        const data = {};

        if (req.body.code !== undefined) {
            const normalizedCode = collapseSpaces(req.body.code).toUpperCase();
            if (!CODE_REGEX.test(normalizedCode)) {
                return res.status(400).json({
                    success: false,
                    message: 'Mã đơn vị phải từ 2 đến 20 ký tự, chỉ gồm chữ in hoa, số, dấu gạch dưới (_) hoặc gạch ngang (-).',
                });
            }
            if (normalizedCode !== existing.code) {
                const duplicateCode = await prisma.academicUnit.findUnique({
                    where: { code: normalizedCode },
                    select: { id: true },
                });
                if (duplicateCode && duplicateCode.id !== id) {
                    return res.status(409).json({
                        success: false,
                        error: 'ACADEMIC_UNIT_CODE_EXISTS',
                        message: `Mã đơn vị "${normalizedCode}" đã tồn tại.`,
                    });
                }
            }
            data.code = normalizedCode;
        }

        let nameChanged = false;
        if (req.body.name !== undefined) {
            const name = collapseSpaces(req.body.name);
            if (!name) {
                return res.status(400).json({
                    success: false,
                    message: 'Tên đơn vị học thuật không được để trống.',
                });
            }
            if (name !== existing.name) {
                const duplicateName = await prisma.academicUnit.findUnique({
                    where: { type_name: { type: existing.type, name } },
                    select: { id: true },
                });
                if (duplicateName && duplicateName.id !== id) {
                    return res.status(409).json({
                        success: false,
                        error: 'ACADEMIC_UNIT_NAME_EXISTS',
                        message: `${existing.type === 'DEPARTMENT' ? 'Bộ môn' : 'Ngành học'} "${name}" đã tồn tại.`,
                    });
                }
                nameChanged = true;
            }
            data.name = name;
        }

        if (req.body.sortOrder !== undefined) {
            const sortOrder = parseNonNegativeInt(req.body.sortOrder, null);
            if (sortOrder === null) {
                return res.status(400).json({
                    success: false,
                    message: 'Thứ tự hiển thị (sortOrder) phải là số nguyên không âm.',
                });
            }
            data.sortOrder = sortOrder;
        }

        if (req.body.isActive !== undefined) {
            data.isActive = Boolean(req.body.isActive);
        }

        const updated = await prisma.$transaction(async (tx) => {
            const record = await tx.academicUnit.update({
                where: { id },
                data,
            });

            if (nameChanged && data.name) {
                if (existing.type === 'DEPARTMENT') {
                    await tx.user.updateMany({
                        where: { department: existing.name },
                        data: { department: data.name },
                    });
                    await tx.academicDelegation.updateMany({
                        where: { department: existing.name },
                        data: { department: data.name },
                    });
                } else if (existing.type === 'MAJOR') {
                    await tx.studentProfile.updateMany({
                        where: { major: existing.name },
                        data: { major: data.name },
                    });
                }
            }

            return record;
        });

        if (nameChanged && data.name && existing.type === 'DEPARTMENT') {
            capabilityResolver.clearAuthCache();
        }

        const usageCount = updated.type === 'DEPARTMENT'
            ? await prisma.user.count({ where: { department: updated.name } })
            : await prisma.studentProfile.count({ where: { major: updated.name } });

        await auditLog(
            req.user?.id,
            'UPDATE_ACADEMIC_UNIT',
            'AcademicUnit',
            updated.id,
            { before: { code: existing.code, name: existing.name, sortOrder: existing.sortOrder, isActive: existing.isActive }, after: data },
            req.ip
        );

        res.json({
            success: true,
            data: { ...updated, usageCount },
            message: `Đã cập nhật ${updated.type === 'DEPARTMENT' ? 'bộ môn' : 'ngành học'} thành công.`,
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                success: false,
                error: 'ACADEMIC_UNIT_DUPLICATE',
                message: 'Mã hoặc tên đơn vị học thuật đã tồn tại.',
            });
        }
        next(error);
    }
};

const deleteAcademicUnit = async (req, res, next) => {
    try {
        const id = parsePositiveInt(req.params.id);
        if (!id) {
            return res.status(400).json({
                success: false,
                message: 'ID đơn vị học thuật không hợp lệ.',
            });
        }

        const existing = await prisma.academicUnit.findUnique({ where: { id } });
        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy đơn vị học thuật.',
            });
        }

        const usageCount = existing.type === 'DEPARTMENT'
            ? await prisma.user.count({ where: { department: existing.name } })
            : await prisma.studentProfile.count({ where: { major: existing.name } });

        if (usageCount > 0) {
            return res.status(409).json({
                success: false,
                error: 'ACADEMIC_UNIT_IN_USE',
                message: `Không thể xóa ${existing.type === 'DEPARTMENT' ? 'bộ môn' : 'ngành học'} "${existing.name}" vì đang có ${usageCount} hồ sơ sử dụng. Vui lòng chuyển sang trạng thái "Ngừng áp dụng".`,
            });
        }

        await prisma.academicUnit.delete({ where: { id } });

        await auditLog(
            req.user?.id,
            'DELETE_ACADEMIC_UNIT',
            'AcademicUnit',
            id,
            { type: existing.type, code: existing.code, name: existing.name },
            req.ip
        );

        res.json({
            success: true,
            data: { id },
            message: `Đã xóa ${existing.type === 'DEPARTMENT' ? 'bộ môn' : 'ngành học'} thành công.`,
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    ensureDefaultAcademicUnits,
    ensureDefaultProjectCatalog,
    listProjectCatalogs,
    createProjectCatalog,
    updateProjectCatalog,
    deleteProjectCatalog,
    listAcademicUnits,
    createAcademicUnit,
    updateAcademicUnit,
    deleteAcademicUnit,
};

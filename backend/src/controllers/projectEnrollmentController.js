const fs = require('fs');
const path = require('path');
const prisma = require('../config/database');
const { safeNotifyMany } = require('../services/notificationService');
const { parseExcelBuffer } = require('../utils/excelHelper');

const RESTRICTED_GRADUATION_STATUSES = ['COMPLETED', 'DEFENDED', 'DEFENSE_PASSED'];
const CLOSED_SEMESTER_STATUSES = new Set(['COMPLETED', 'CLOSED']);
const ALLOWED_EXCEL_EXTENSIONS = new Set(['.xlsx', '.xls']);

const normalizeExcelHeader = (header) =>
    String(header || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .replace(/\(\*\)/g, '')
        .replace(/[^a-zA-Z0-9]+/g, ' ')
        .trim()
        .toLowerCase();

const sanitizeExcelCellValue = (value) => {
    if (value === null || value === undefined) return '';
    let str = String(value).trim();
    // Neutralize leading spreadsheet formula characters (=, +, -, @, tab, CR)
    str = str.replace(/^[=+\-@\t\r]+/, '').trim();
    return str;
};

const pickExcelColumn = (normalizedRow, aliases) => {
    for (const alias of aliases) {
        if (Object.prototype.hasOwnProperty.call(normalizedRow, alias)) {
            const val = normalizedRow[alias];
            if (val !== null && val !== undefined && String(val).trim() !== '') {
                return sanitizeExcelCellValue(val);
            }
        }
    }
    return '';
};

const STUDENT_CODE_ALIASES = ['mssv', 'ma sv', 'ma sinh vien', 'studentcode', 'student code', 'code', 'ma so', 'ma so sv'];
const FULL_NAME_ALIASES = ['ho ten', 'ho va ten', 'fullname', 'full name', 'ten sinh vien', 'ten sv', 'name'];
const SEMESTER_CODE_ALIASES = ['ma hoc ky', 'hoc ky', 'semestercode', 'semester code', 'ma dot', 'dot', 'semester'];
const CATALOG_CODE_ALIASES = ['ma do an', 'ma mon', 'ma mon do an', 'projectcatalogcode', 'project catalog code', 'catalogcode', 'catalog code', 'ma hoc phan'];

const parsePositiveInt = (value) => {
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const listProjectCatalogs = async (req, res, next) => {
    try {
        const rows = await prisma.projectCatalog.findMany({
            where: { isActive: true },
            orderBy: [{ code: 'asc' }],
        });
        res.json({ success: true, data: rows });
    } catch (error) {
        next(error);
    }
};

const listStudentProjectEnrollments = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.query.semesterId);
        const studentId = parsePositiveInt(req.query.studentId);
        const projectCatalogId = parsePositiveInt(req.query.projectCatalogId);
        const source = ['SEED', 'MANUAL', 'EXCEL'].includes(req.query.source) ? req.query.source : null;
        const importBatchId = typeof req.query.importBatchId === 'string' && req.query.importBatchId.trim()
            ? req.query.importBatchId.trim()
            : null;

        const where = {};
        if (semesterId) where.semesterId = semesterId;
        if (studentId) where.studentId = studentId;
        if (projectCatalogId) where.projectCatalogId = projectCatalogId;
        if (source) where.source = source;
        if (importBatchId) where.importBatchId = importBatchId;

        const rows = await prisma.studentProjectEnrollment.findMany({
            where,
            include: {
                student: { select: { id: true, fullName: true, code: true, email: true } },
                semester: { select: { id: true, name: true, status: true } },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ semesterId: 'desc' }, { studentId: 'asc' }],
        });

        res.json({ success: true, data: rows });
    } catch (error) {
        next(error);
    }
};

const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;

const bulkUpsertStudentProjectEnrollments = async (req, res, next) => {
    try {
        const { items } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'items phải là mảng không rỗng.' });
        }
        if (items.length > MAX_IMPORT_ROWS) {
            return res.status(400).json({
                success: false,
                message: `Số lượng dòng vượt quá giới hạn tối đa ${MAX_IMPORT_ROWS} dòng mỗi lần xử lý.`,
            });
        }

        const normalized = items.map((item) => ({
            studentId: parsePositiveInt(item.studentId),
            semesterId: parsePositiveInt(item.semesterId),
            projectCatalogId: parsePositiveInt(item.projectCatalogId),
            status: item.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE',
            source: item.source === 'MANUAL' || item.source === 'EXCEL' || item.source === 'SEED' ? item.source : 'MANUAL',
            importBatchId: item.importBatchId || null,
        }));

        if (normalized.some((row) => !row.studentId || !row.semesterId || !row.projectCatalogId)) {
            return res.status(400).json({
                success: false,
                message: 'Mỗi item phải có studentId, semesterId, projectCatalogId hợp lệ.',
            });
        }

        const dedupedMap = new Map();
        for (const row of normalized) {
            dedupedMap.set(`${row.studentId}:${row.semesterId}:${row.projectCatalogId}`, row);
        }
        const dedupedRows = Array.from(dedupedMap.values());

        const newlyAssignedRows = [];
        const txResult = await prisma.$transaction(async (tx) => {
            const db =
                tx.semester?.findMany &&
                tx.projectCatalog?.findMany &&
                tx.user?.findMany &&
                tx.topicRegistration?.findMany
                    ? tx
                    : prisma;

            const uniqueSemesterIds = Array.from(new Set(dedupedRows.map((r) => r.semesterId)));
            const uniqueCatalogIds = Array.from(new Set(dedupedRows.map((r) => r.projectCatalogId)));
            const uniqueStudentIds = Array.from(new Set(dedupedRows.map((r) => r.studentId)));
            const activeStudentIds = Array.from(
                new Set(dedupedRows.filter((r) => r.status === 'ACTIVE').map((r) => r.studentId))
            );

            const [semesters, catalogs, users, restrictedRegistrations] = await Promise.all([
                db.semester?.findMany
                    ? db.semester.findMany({ where: { id: { in: uniqueSemesterIds } }, select: { id: true, name: true, status: true } })
                    : Promise.all(uniqueSemesterIds.map((id) => db.semester.findUnique({ where: { id }, select: { id: true, name: true, status: true } }))).then((rows) => rows.filter(Boolean)),
                db.projectCatalog.findMany({ where: { id: { in: uniqueCatalogIds } }, select: { id: true, name: true, isActive: true } }),
                db.user.findMany({ where: { id: { in: uniqueStudentIds } }, select: { id: true, fullName: true, role: true, isActive: true } }),
                activeStudentIds.length > 0
                    ? db.topicRegistration.findMany({
                        where: {
                            studentId: { in: activeStudentIds },
                            status: { in: RESTRICTED_GRADUATION_STATUSES },
                        },
                        select: { studentId: true },
                        distinct: ['studentId'],
                    })
                    : [],
            ]);

            const semesterMap = new Map((semesters || []).map((s) => [s.id, s]));
            const catalogMap = new Map((catalogs || []).map((c) => [c.id, c]));
            const userMap = new Map((users || []).map((u) => [u.id, u]));
            const restrictedStudentIds = new Set((restrictedRegistrations || []).map((r) => r.studentId));

            for (const row of dedupedRows) {
                const sem = semesterMap.get(row.semesterId);
                if (!sem) {
                    return { validationError: { status: 400, message: `Đợt đồ án ${row.semesterId} không tồn tại.` } };
                }
                if (CLOSED_SEMESTER_STATUSES.has(sem.status)) {
                    return { validationError: { status: 400, message: `Đợt đồ án ${sem.name || row.semesterId} đã kết thúc.` } };
                }

                const catalog = catalogMap.get(row.projectCatalogId);
                if (!catalog) {
                    return { validationError: { status: 400, message: `Danh mục đồ án ${row.projectCatalogId} không tồn tại.` } };
                }
                if (row.status === 'ACTIVE' && !catalog.isActive) {
                    return { validationError: { status: 400, message: `Danh mục đồ án ${catalog.name || row.projectCatalogId} đã ngừng áp dụng.` } };
                }

                const student = userMap.get(row.studentId);
                if (!student || student.role !== 'STUDENT') {
                    return { validationError: { status: 400, message: `Người dùng ID ${row.studentId} không phải là sinh viên hợp lệ.` } };
                }
                if (row.status === 'ACTIVE' && !student.isActive) {
                    return { validationError: { status: 400, message: `Tài khoản sinh viên (${student.fullName || row.studentId}) hiện đang bị khóa.` } };
                }
                if (row.status === 'ACTIVE' && restrictedStudentIds.has(row.studentId)) {
                    return { validationError: { status: 400, message: `Sinh viên (${student.fullName || row.studentId}) đã hoàn thành hoặc bảo vệ đồ án tốt nghiệp.` } };
                }
            }

            let created = 0;
            let updated = 0;

            for (const row of dedupedRows) {
                const existing = await tx.studentProjectEnrollment.findUnique({
                    where: {
                        studentId_semesterId_projectCatalogId: {
                            studentId: row.studentId,
                            semesterId: row.semesterId,
                            projectCatalogId: row.projectCatalogId,
                        },
                    },
                    select: { id: true, status: true },
                });

                if (existing) {
                    await tx.studentProjectEnrollment.update({
                        where: { id: existing.id },
                        data: {
                            status: row.status,
                            source: row.source,
                            importBatchId: row.importBatchId,
                        },
                    });
                    if (existing.status !== 'ACTIVE' && row.status === 'ACTIVE') {
                        newlyAssignedRows.push(row);
                    }
                    updated += 1;
                } else {
                    await tx.studentProjectEnrollment.create({ data: row });
                    if (row.status === 'ACTIVE') {
                        newlyAssignedRows.push(row);
                    }
                    created += 1;
                }
            }

            return { created, updated };
        });

        if (txResult?.validationError) {
            return res.status(txResult.validationError.status).json({
                success: false,
                message: txResult.validationError.message,
            });
        }

        const result = { created: txResult.created, updated: txResult.updated };

        if (newlyAssignedRows.length > 0) {
            const semesterNameMap = new Map();
            try {
                if (prisma.semester?.findMany) {
                    const semIds = Array.from(new Set(newlyAssignedRows.map((r) => r.semesterId)));
                    const semesters = await prisma.semester.findMany({
                        where: { id: { in: semIds } },
                        select: { id: true, name: true },
                    });
                    for (const sem of semesters || []) {
                        semesterNameMap.set(sem.id, sem.name);
                    }
                }
            } catch (_) {
                // Non-fatal lookup failure
            }

            await safeNotifyMany(
                newlyAssignedRows.map((row) => {
                    const semName = semesterNameMap.get(row.semesterId) || `đợt đồ án #${row.semesterId}`;
                    return {
                        userId: row.studentId,
                        title: 'Bạn đã được gán vào đợt đồ án',
                        content: `Bạn đã được gán tham gia ${semName}. Vui lòng truy cập mục Đề tài để chọn hoặc đề xuất đề tài với GVHD.`,
                        type: 'REGISTRATION',
                        referenceUrl: '/student/topics',
                    };
                }),
                'bulkUpsertStudentProjectEnrollments',
            );
        }

        res.json({
            success: true,
            message: 'Đã cập nhật enrollment thành công.',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

const deleteStudentProjectEnrollment = async (req, res, next) => {
    try {
        const id = parsePositiveInt(req.params.id);
        if (!id) {
            return res.status(400).json({ success: false, message: 'id không hợp lệ.' });
        }

        const existing = await prisma.studentProjectEnrollment.findUnique({
            where: { id },
            include: { semester: { select: { id: true, status: true } } },
        });
        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy enrollment.' });
        }
        if (['COMPLETED', 'CLOSED'].includes(existing.semester?.status)) {
            return res.status(409).json({
                success: false,
                message: 'Không thể xóa sinh viên khỏi đợt đồ án đã đóng hoặc hoàn tất.',
            });
        }
        const activeReg = await prisma.topicRegistration.findFirst({
            where: {
                studentId: existing.studentId,
                semesterId: existing.semesterId,
                status: { notIn: ['DROPPED', 'WITHDRAWN', 'REJECTED'] },
            },
            select: { id: true },
        });
        if (activeReg) {
            return res.status(409).json({
                success: false,
                message: 'Sinh viên đã có đăng ký đề tài hoạt động trong học kỳ này, không thể xóa enrollment.',
            });
        }

        await prisma.studentProjectEnrollment.delete({ where: { id } });
        res.json({ success: true, message: 'Đã xóa enrollment.' });
    } catch (error) {
        next(error);
    }
};

const downloadEnrollmentTemplate = async (req, res, next) => {
    try {
        const { generateEnrollmentTemplateBuffer } = require('../utils/excelHelper');
        const buffer = generateEnrollmentTemplateBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Mau_Gan_Mon_Do_An.xlsx"');
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

const importEnrollmentsExcel = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.body.semesterId);
        const projectCatalogId = parsePositiveInt(req.body.projectCatalogId);
        const { items, importBatchId } = req.body;

        if (!semesterId || !projectCatalogId) {
            return res.status(400).json({ success: false, message: 'Vui lòng chọn Học kỳ và Tên đồ án hợp lệ.' });
        }

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'Danh sách sinh viên import không được để trống.' });
        }
        if (items.length > MAX_IMPORT_ROWS) {
            return res.status(400).json({
                success: false,
                message: `Số lượng dòng vượt quá giới hạn tối đa ${MAX_IMPORT_ROWS} dòng mỗi lần import.`,
            });
        }

        const [semester, catalog] = await Promise.all([
            prisma.semester.findUnique({ where: { id: semesterId }, select: { id: true, name: true, status: true } }),
            prisma.projectCatalog.findUnique({ where: { id: projectCatalogId }, select: { id: true, name: true, isActive: true } }),
        ]);

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy thông tin học kỳ.' });
        }
        if (CLOSED_SEMESTER_STATUSES.has(semester.status)) {
            return res.status(400).json({ success: false, message: 'Không thể import sinh viên vào học kỳ đã kết thúc.' });
        }
        if (!catalog) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục đồ án.' });
        }
        if (!catalog.isActive) {
            return res.status(400).json({ success: false, message: 'Danh mục đồ án đã ngừng áp dụng.' });
        }

        const batchCode = typeof importBatchId === 'string' && importBatchId.trim()
            ? importBatchId.trim()
            : `BATCH_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Math.floor(1000 + Math.random() * 9000)}`;

        const errorRows = [];
        const rawCodes = [];

        items.forEach((item, index) => {
            const rowIdx = index + 1;
            const code = item.studentCode || item.code || item['Mã SV (*)'] || item['Mã SV'] || item['Mã số'];
            if (!code || !String(code).trim()) {
                errorRows.push({ row: rowIdx, code: '', message: 'Thiếu mã sinh viên' });
                return;
            }
            rawCodes.push({ rowIdx, code: String(code).trim().toUpperCase() });
        });

        const seenCodes = new Set();
        const uniqueItems = [];
        for (const item of rawCodes) {
            if (seenCodes.has(item.code)) {
                errorRows.push({ row: item.rowIdx, code: item.code, message: 'Mã SV bị trùng lặp trong file' });
                continue;
            }
            seenCodes.add(item.code);
            uniqueItems.push(item);
        }

        // Tìm kiếm các sinh viên trong database
        const lookupCodes = uniqueItems.map((it) => it.code);
        const students = await prisma.user.findMany({
            where: {
                code: { in: lookupCodes },
                role: 'STUDENT',
            },
            select: { id: true, code: true, fullName: true, isActive: true },
        });

        const studentMap = new Map(students.map((s) => [s.code, s]));
        const activeFoundIds = students.filter((s) => s.isActive).map((s) => s.id);
        const restrictedRegistrations = activeFoundIds.length > 0 && prisma.topicRegistration?.findMany
            ? await prisma.topicRegistration.findMany({
                where: {
                    studentId: { in: activeFoundIds },
                    status: { in: RESTRICTED_GRADUATION_STATUSES },
                },
                select: { studentId: true },
                distinct: ['studentId'],
            })
            : [];
        const restrictedStudentIds = new Set((restrictedRegistrations || []).map((r) => r.studentId));
        const validStudentRows = [];

        for (const item of uniqueItems) {
            const foundStudent = studentMap.get(item.code);
            if (!foundStudent) {
                errorRows.push({
                    row: item.rowIdx,
                    code: item.code,
                    message: 'Không tìm thấy tài khoản sinh viên với mã này trong hệ thống',
                });
                continue;
            }
            if (!foundStudent.isActive) {
                errorRows.push({
                    row: item.rowIdx,
                    code: item.code,
                    message: `Tài khoản sinh viên (${foundStudent.fullName}) hiện đang bị khóa`,
                });
                continue;
            }
            if (restrictedStudentIds.has(foundStudent.id)) {
                errorRows.push({
                    row: item.rowIdx,
                    code: item.code,
                    message: `Sinh viên (${foundStudent.fullName}) đã hoàn thành hoặc bảo vệ đồ án tốt nghiệp`,
                });
                continue;
            }

            validStudentRows.push({
                studentId: foundStudent.id,
                semesterId,
                projectCatalogId,
                status: 'ACTIVE',
                source: 'EXCEL',
                importBatchId: batchCode,
            });
        }

        let createdCount = 0;
        let updatedCount = 0;
        const newlyAssignedStudentIds = [];

        if (validStudentRows.length > 0) {
            await prisma.$transaction(async (tx) => {
                for (const row of validStudentRows) {
                    const existing = await tx.studentProjectEnrollment.findUnique({
                        where: {
                            studentId_semesterId_projectCatalogId: {
                                studentId: row.studentId,
                                semesterId: row.semesterId,
                                projectCatalogId: row.projectCatalogId,
                            },
                        },
                        select: { id: true, status: true },
                    });

                    if (existing) {
                        await tx.studentProjectEnrollment.update({
                            where: { id: existing.id },
                            data: {
                                status: 'ACTIVE',
                                source: 'EXCEL',
                                importBatchId: row.importBatchId,
                            },
                        });
                        if (existing.status !== 'ACTIVE') {
                            newlyAssignedStudentIds.push(row.studentId);
                        }
                        updatedCount += 1;
                    } else {
                        await tx.studentProjectEnrollment.create({ data: row });
                        newlyAssignedStudentIds.push(row.studentId);
                        createdCount += 1;
                    }
                }
            });
        }

        if (newlyAssignedStudentIds.length > 0) {
            const uniqueStudentIds = Array.from(new Set(newlyAssignedStudentIds));
            await safeNotifyMany(
                uniqueStudentIds.map((studentId) => ({
                    userId: studentId,
                    title: 'Bạn đã được gán vào đợt đồ án',
                    content: `Bạn đã được gán tham gia ${semester.name} (${catalog.name}). Vui lòng truy cập mục Đề tài để chọn hoặc đề xuất đề tài với GVHD.`,
                    type: 'REGISTRATION',
                    referenceUrl: '/student/topics',
                })),
                'importEnrollmentsExcel',
            );
        }

        res.json({
            success: true,
            message: `Gán môn đồ án hoàn tất: Thêm mới ${createdCount}, Cập nhật ${updatedCount}, Lỗi ${errorRows.length}`,
            data: {
                total: items.length,
                createdCount,
                updatedCount,
                batchId: batchCode,
                errors: errorRows,
            },
        });
    } catch (error) {
        next(error);
    }
};

const exportEnrollmentsExcel = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.query.semesterId);
        const studentId = parsePositiveInt(req.query.studentId);
        const projectCatalogId = parsePositiveInt(req.query.projectCatalogId);
        const source = ['SEED', 'MANUAL', 'EXCEL'].includes(req.query.source) ? req.query.source : null;
        const importBatchId = typeof req.query.importBatchId === 'string' && req.query.importBatchId.trim()
            ? req.query.importBatchId.trim()
            : null;

        const where = {};
        if (semesterId) where.semesterId = semesterId;
        if (studentId) where.studentId = studentId;
        if (projectCatalogId) where.projectCatalogId = projectCatalogId;
        if (source) where.source = source;
        if (importBatchId) where.importBatchId = importBatchId;

        const rows = await prisma.studentProjectEnrollment.findMany({
            where,
            include: {
                student: { select: { id: true, fullName: true, code: true, email: true, department: true } },
                semester: { select: { id: true, name: true, status: true } },
                projectCatalog: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ semesterId: 'desc' }, { studentId: 'asc' }],
        });

        const excelData = rows.map((r) => ({
            'Mã SV': r.student?.code || '',
            'Họ và tên': r.student?.fullName || '',
            'Email': r.student?.email || '',
            'Khoa / Bộ môn': r.student?.department || '',
            'Học kỳ': r.semester?.name || '',
            'Tên đồ án': r.projectCatalog?.name || '',
            'Mã đồ án': r.projectCatalog?.code || '',
            'Nguồn gán': r.source || 'MANUAL',
            'Đợt Import': r.importBatchId || '',
            'Trạng thái': r.status === 'ACTIVE' ? 'Đang hiệu lực' : 'Đã hủy',
            'Ngày gán': r.createdAt ? new Date(r.createdAt).toLocaleDateString('vi-VN') : '',
        }));

        const colWidths = [
            { wch: 14 },
            { wch: 26 },
            { wch: 32 },
            { wch: 28 },
            { wch: 24 },
            { wch: 30 },
            { wch: 14 },
            { wch: 14 },
            { wch: 24 },
            { wch: 16 },
            { wch: 16 },
        ];

        const { createExcelBuffer } = require('../utils/excelHelper');
        const buffer = createExcelBuffer('Danh_Sach_Gan_Do_An', excelData, colWidths);

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Danh_sach_gan_do_an_${Date.now()}.xlsx"`);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

const getAvailableStudents = async (req, res, next) => {
    try {
        const semesterId = parsePositiveInt(req.query.semesterId);
        const projectCatalogId = parsePositiveInt(req.query.projectCatalogId);

        if (!semesterId) {
            return res.status(400).json({ success: false, message: 'semesterId là bắt buộc.' });
        }

        const targetSemester = await prisma.semester.findUnique({
            where: { id: semesterId },
            select: { id: true },
        });

        if (!targetSemester) {
            return res.status(404).json({ success: false, message: 'Đợt đồ án không tồn tại.' });
        }

        // 1. Lấy tất cả sinh viên role: 'STUDENT', isActive: true
        const allStudents = await prisma.user.findMany({
            where: {
                role: 'STUDENT',
                isActive: true,
            },
            select: {
                id: true,
                fullName: true,
                code: true,
                email: true,
                department: true,
                studentProfile: {
                    select: {
                        major: true,
                        className: true,
                    },
                },
            },
            orderBy: [{ code: 'asc' }, { fullName: 'asc' }],
        });

        if (allStudents.length === 0) {
            return res.json({ success: true, data: [] });
        }

        // 2. Lấy danh sách các sinh viên đã được gán (active enrollment) trong đợt này
        const enrollmentWhere = {
            semesterId,
            status: 'ACTIVE',
        };
        if (projectCatalogId) {
            enrollmentWhere.projectCatalogId = projectCatalogId;
        }

        const activeEnrollments = await prisma.studentProjectEnrollment.findMany({
            where: enrollmentWhere,
            select: { studentId: true },
        });
        const enrolledStudentIds = new Set(activeEnrollments.map((e) => e.studentId));

        // 3. Lấy danh sách sinh viên đã bảo vệ xong / hoàn thành đồ án (accountRestricted)
        const restrictedRegistrations = await prisma.topicRegistration.findMany({
            where: {
                status: { in: ['COMPLETED', 'DEFENDED', 'DEFENSE_PASSED'] },
            },
            select: { studentId: true },
            distinct: ['studentId'],
        });
        const restrictedStudentIds = new Set(restrictedRegistrations.map((r) => r.studentId));

        // 4. Lọc chỉ giữ lại các sinh viên khả dụng: không nằm trong danh sách đã gán trong đợt và không bị accountRestricted
        const availableStudents = allStudents
            .filter((s) => !enrolledStudentIds.has(s.id) && !restrictedStudentIds.has(s.id))
            .map((s) => ({
                id: s.id,
                fullName: s.fullName,
                code: s.code,
                email: s.email,
                department: s.department,
                major: s.studentProfile?.major || null,
                className: s.studentProfile?.className || null,
            }));

        // Sắp xếp theo mã sinh viên (code) và họ tên
        availableStudents.sort((a, b) => {
            const codeA = a.code || '';
            const codeB = b.code || '';
            const codeComp = codeA.localeCompare(codeB);
            if (codeComp !== 0) return codeComp;
            return (a.fullName || '').localeCompare(b.fullName || '');
        });

        return res.json({ success: true, data: availableStudents });
    } catch (error) {
        next(error);
    }
};

const importEnrollmentsExcelFile = async (req, res, next) => {
    const filePath = req.file?.path || null;
    try {
        if (!req.file || !filePath) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng tải lên tệp Excel (.xlsx hoặc .xls).',
            });
        }

        const ext = path.extname(req.file.originalname || '').toLowerCase();
        if (!ALLOWED_EXCEL_EXTENSIONS.has(ext)) {
            return res.status(400).json({
                success: false,
                message: 'Chỉ hỗ trợ tệp Excel định dạng .xlsx hoặc .xls.',
            });
        }

        if (req.file.size > MAX_EXCEL_FILE_BYTES) {
            return res.status(400).json({
                success: false,
                message: 'Tệp Excel vượt quá dung lượng tối đa 5 MB.',
            });
        }

        const defaultSemesterId = parsePositiveInt(req.body?.semesterId);
        const defaultCatalogId = parsePositiveInt(req.body?.projectCatalogId);
        const dryRun = req.body?.dryRun === true || String(req.body?.dryRun || '').trim().toLowerCase() === 'true';

        let rawRows = [];
        try {
            const fileBuffer = await fs.promises.readFile(filePath);
            rawRows = parseExcelBuffer(fileBuffer, { maxRows: MAX_IMPORT_ROWS });
        } catch (parseErr) {
            return res.status(parseErr?.statusCode || 400).json({
                success: false,
                message: parseErr?.code === 'EXCEL_TOO_MANY_ROWS'
                    ? parseErr.message
                    : 'Không thể đọc tệp Excel. Vui lòng kiểm tra định dạng hoặc cấu trúc tệp.',
            });
        }

        if (!Array.isArray(rawRows) || rawRows.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Tệp Excel không có dòng dữ liệu nào để import.',
            });
        }

        const parsedRows = rawRows.map((raw, idx) => {
            const normalizedRow = {};
            for (const [k, v] of Object.entries(raw || {})) {
                normalizedRow[normalizeExcelHeader(k)] = v;
            }
            const studentCode = pickExcelColumn(normalizedRow, STUDENT_CODE_ALIASES).toUpperCase();
            const fullName = pickExcelColumn(normalizedRow, FULL_NAME_ALIASES);
            const semesterCode = pickExcelColumn(normalizedRow, SEMESTER_CODE_ALIASES).toUpperCase();
            const projectCatalogCode = pickExcelColumn(normalizedRow, CATALOG_CODE_ALIASES).toUpperCase();
            return {
                rowNumber: idx + 2,
                studentCode,
                fullName,
                semesterCode,
                projectCatalogCode,
            };
        });

        const uniqueStudentCodes = Array.from(new Set(parsedRows.map((r) => r.studentCode).filter(Boolean)));
        const uniqueSemesterCodes = Array.from(new Set(parsedRows.map((r) => r.semesterCode).filter(Boolean)));
        const uniqueCatalogCodes = Array.from(new Set(parsedRows.map((r) => r.projectCatalogCode).filter(Boolean)));

        const [
            defaultSemester,
            defaultCatalog,
            semestersByCode,
            catalogsByCode,
            students,
        ] = await Promise.all([
            defaultSemesterId
                ? prisma.semester.findUnique({ where: { id: defaultSemesterId }, select: { id: true, code: true, name: true, status: true } })
                : Promise.resolve(null),
            defaultCatalogId
                ? prisma.projectCatalog.findUnique({ where: { id: defaultCatalogId }, select: { id: true, code: true, name: true, isActive: true } })
                : Promise.resolve(null),
            uniqueSemesterCodes.length > 0
                ? prisma.semester.findMany({
                    where: { code: { in: uniqueSemesterCodes, mode: 'insensitive' } },
                    select: { id: true, code: true, name: true, status: true },
                })
                : Promise.resolve([]),
            uniqueCatalogCodes.length > 0
                ? prisma.projectCatalog.findMany({
                    where: { code: { in: uniqueCatalogCodes, mode: 'insensitive' } },
                    select: { id: true, code: true, name: true, isActive: true },
                })
                : Promise.resolve([]),
            uniqueStudentCodes.length > 0
                ? prisma.user.findMany({
                    where: { code: { in: uniqueStudentCodes }, role: 'STUDENT' },
                    select: { id: true, code: true, fullName: true, isActive: true },
                })
                : Promise.resolve([]),
        ]);

        const semesterByCodeMap = new Map(
            (semestersByCode || []).map((s) => [String(s.code || '').trim().toUpperCase(), s]),
        );
        const catalogByCodeMap = new Map(
            (catalogsByCode || []).map((c) => [String(c.code || '').trim().toUpperCase(), c]),
        );
        const studentMap = new Map(
            (students || []).map((s) => [String(s.code || '').trim().toUpperCase(), s]),
        );

        const activeFoundIds = (students || []).filter((s) => s.isActive).map((s) => s.id);
        const allResolvedSemesterIds = Array.from(
            new Set([
                ...(defaultSemester ? [defaultSemester.id] : []),
                ...(semestersByCode || []).map((s) => s.id),
            ]),
        );

        const [restrictedRegistrations, existingEnrollments] = await Promise.all([
            activeFoundIds.length > 0 && prisma.topicRegistration?.findMany
                ? prisma.topicRegistration.findMany({
                    where: {
                        studentId: { in: activeFoundIds },
                        status: { in: RESTRICTED_GRADUATION_STATUSES },
                    },
                    select: { studentId: true },
                    distinct: ['studentId'],
                })
                : Promise.resolve([]),
            activeFoundIds.length > 0 && allResolvedSemesterIds.length > 0
                ? prisma.studentProjectEnrollment.findMany({
                    where: {
                        studentId: { in: activeFoundIds },
                        semesterId: { in: allResolvedSemesterIds },
                    },
                    select: { id: true, studentId: true, semesterId: true, projectCatalogId: true, status: true },
                })
                : Promise.resolve([]),
        ]);

        const restrictedStudentIds = new Set((restrictedRegistrations || []).map((r) => r.studentId));
        const existingEnrollmentMap = new Map(
            (existingEnrollments || []).map((e) => [`${e.studentId}:${e.semesterId}:${e.projectCatalogId}`, e]),
        );

        const seenRowKeys = new Set();
        const previewRows = [];
        const validUpsertRows = [];

        for (const row of parsedRows) {
            const errors = [];
            const resolvedSemester = row.semesterCode
                ? semesterByCodeMap.get(row.semesterCode) || null
                : defaultSemester;
            const resolvedCatalog = row.projectCatalogCode
                ? catalogByCodeMap.get(row.projectCatalogCode) || null
                : defaultCatalog;
            const foundStudent = row.studentCode ? studentMap.get(row.studentCode) || null : null;

            if (!row.studentCode) {
                errors.push('Thiếu mã sinh viên (MSSV).');
            } else if (!foundStudent) {
                errors.push('Không tìm thấy tài khoản sinh viên trong hệ thống.');
            } else {
                if (!foundStudent.isActive) {
                    errors.push(`Tài khoản sinh viên (${foundStudent.fullName}) hiện đang bị khóa.`);
                }
                if (restrictedStudentIds.has(foundStudent.id)) {
                    errors.push(`Sinh viên (${foundStudent.fullName}) đã hoàn thành hoặc bảo vệ đồ án tốt nghiệp.`);
                }
            }

            if (!resolvedSemester) {
                errors.push(
                    row.semesterCode
                        ? `Không tìm thấy học kỳ với mã "${row.semesterCode}".`
                        : 'Thiếu thông tin học kỳ (vui lòng chọn học kỳ hoặc bổ sung cột Mã học kỳ).',
                );
            } else if (CLOSED_SEMESTER_STATUSES.has(resolvedSemester.status)) {
                errors.push(`Học kỳ "${resolvedSemester.name}" đã kết thúc, không thể import.`);
            }

            if (!resolvedCatalog) {
                errors.push(
                    row.projectCatalogCode
                        ? `Không tìm thấy danh mục đồ án với mã "${row.projectCatalogCode}".`
                        : 'Thiếu thông tin môn đồ án (vui lòng chọn môn đồ án hoặc bổ sung cột Mã đồ án).',
                );
            } else if (!resolvedCatalog.isActive) {
                errors.push(`Danh mục đồ án "${resolvedCatalog.name}" đã ngừng áp dụng.`);
            }

            const dedupeKey = `${row.studentCode}:${resolvedSemester?.id || row.semesterCode || ''}:${resolvedCatalog?.id || row.projectCatalogCode || ''}`;
            if (row.studentCode && seenRowKeys.has(dedupeKey)) {
                errors.push('Trùng lặp sinh viên trong cùng đợt/môn đồ án trong tệp Excel.');
            } else if (row.studentCode) {
                seenRowKeys.add(dedupeKey);
            }

            const existingEnrollment = foundStudent && resolvedSemester && resolvedCatalog
                ? existingEnrollmentMap.get(`${foundStudent.id}:${resolvedSemester.id}:${resolvedCatalog.id}`)
                : null;
            const alreadyEnrolled = Boolean(existingEnrollment && existingEnrollment.status === 'ACTIVE');
            const valid = errors.length === 0;

            previewRows.push({
                rowNumber: row.rowNumber,
                studentCode: row.studentCode || null,
                fullName: foundStudent?.fullName || row.fullName || null,
                semesterCode: resolvedSemester?.code || row.semesterCode || null,
                projectCatalogCode: resolvedCatalog?.code || row.projectCatalogCode || null,
                valid,
                errors,
                alreadyEnrolled,
            });

            if (valid) {
                validUpsertRows.push({
                    studentId: foundStudent.id,
                    semesterId: resolvedSemester.id,
                    projectCatalogId: resolvedCatalog.id,
                    semesterName: resolvedSemester.name,
                    catalogName: resolvedCatalog.name,
                });
            }
        }

        const validCount = previewRows.filter((r) => r.valid).length;
        const invalidCount = previewRows.length - validCount;

        if (dryRun) {
            return res.json({
                success: true,
                data: {
                    dryRun: true,
                    totalRows: previewRows.length,
                    validCount,
                    invalidCount,
                    rows: previewRows,
                },
            });
        }

        const batchCode = typeof req.body?.importBatchId === 'string' && req.body.importBatchId.trim()
            ? req.body.importBatchId.trim()
            : `BATCH_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${Math.floor(1000 + Math.random() * 9000)}`;

        let createdCount = 0;
        let updatedCount = 0;
        const newlyAssignedNotifications = [];

        if (validUpsertRows.length > 0) {
            await prisma.$transaction(async (tx) => {
                for (const row of validUpsertRows) {
                    const existing = await tx.studentProjectEnrollment.findUnique({
                        where: {
                            studentId_semesterId_projectCatalogId: {
                                studentId: row.studentId,
                                semesterId: row.semesterId,
                                projectCatalogId: row.projectCatalogId,
                            },
                        },
                        select: { id: true, status: true },
                    });

                    if (existing) {
                        await tx.studentProjectEnrollment.update({
                            where: { id: existing.id },
                            data: {
                                status: 'ACTIVE',
                                source: 'EXCEL',
                                importBatchId: batchCode,
                            },
                        });
                        if (existing.status !== 'ACTIVE') {
                            newlyAssignedNotifications.push(row);
                        }
                        updatedCount += 1;
                    } else {
                        await tx.studentProjectEnrollment.create({
                            data: {
                                studentId: row.studentId,
                                semesterId: row.semesterId,
                                projectCatalogId: row.projectCatalogId,
                                status: 'ACTIVE',
                                source: 'EXCEL',
                                importBatchId: batchCode,
                            },
                        });
                        newlyAssignedNotifications.push(row);
                        createdCount += 1;
                    }
                }
            });
        }

        if (newlyAssignedNotifications.length > 0) {
            const seenNotif = new Set();
            const notifications = [];
            for (const item of newlyAssignedNotifications) {
                const key = `${item.studentId}:${item.semesterId}:${item.projectCatalogId}`;
                if (seenNotif.has(key)) continue;
                seenNotif.add(key);
                notifications.push({
                    userId: item.studentId,
                    title: 'Bạn đã được gán vào đợt đồ án',
                    content: `Bạn đã được gán tham gia ${item.semesterName} (${item.catalogName}). Vui lòng truy cập mục Đề tài để chọn hoặc đề xuất đề tài với GVHD.`,
                    type: 'REGISTRATION',
                    referenceUrl: '/student/topics',
                });
            }
            if (notifications.length > 0) {
                await safeNotifyMany(notifications, 'importEnrollmentsExcelFile');
            }
        }

        return res.json({
            success: true,
            message: `Import Excel hoàn tất: Thêm mới ${createdCount}, Cập nhật ${updatedCount}, Lỗi ${invalidCount}.`,
            data: {
                dryRun: false,
                totalRows: previewRows.length,
                validCount,
                invalidCount,
                createdCount,
                updatedCount,
                batchId: batchCode,
                rows: previewRows,
            },
        });
    } catch (error) {
        next(error);
    } finally {
        if (filePath) {
            await fs.promises.unlink(filePath).catch(() => {});
        }
    }
};

module.exports = {
    listProjectCatalogs,
    listStudentProjectEnrollments,
    bulkUpsertStudentProjectEnrollments,
    deleteStudentProjectEnrollment,
    downloadEnrollmentTemplate,
    importEnrollmentsExcel,
    importEnrollmentsExcelFile,
    exportEnrollmentsExcel,
    getAvailableStudents,
};



const prisma = require('../config/database');
const { safeNotifyMany } = require('../services/notificationService');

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

const bulkUpsertStudentProjectEnrollments = async (req, res, next) => {
    try {
        const { items } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'items phải là mảng không rỗng.' });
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

        const newlyAssignedRows = [];
        const result = await prisma.$transaction(async (tx) => {
            let created = 0;
            let updated = 0;

            for (const row of normalized) {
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

        const [semester, catalog] = await Promise.all([
            prisma.semester.findUnique({ where: { id: semesterId }, select: { id: true, name: true } }),
            prisma.projectCatalog.findUnique({ where: { id: projectCatalogId }, select: { id: true, name: true } }),
        ]);

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy thông tin học kỳ.' });
        }
        if (!catalog) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy danh mục đồ án.' });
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

module.exports = {
    listProjectCatalogs,
    listStudentProjectEnrollments,
    bulkUpsertStudentProjectEnrollments,
    deleteStudentProjectEnrollment,
    downloadEnrollmentTemplate,
    importEnrollmentsExcel,
    exportEnrollmentsExcel,
    getAvailableStudents,
};



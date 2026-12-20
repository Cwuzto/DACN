const prisma = require('../config/database');
const { validatePlannedQuotaSweep, calculateMentorPeakWorkload } = require('../utils/workloadSweep');
const { getDefaultSemester } = require('../utils/semesterResolver');
const { safeNotify, safeNotifyMany } = require('../services/notificationService');
const { fetchMentorWorkloadRegistrations } = require('../services/advisorAssignmentService');
const { buildAcademicLecturerWhere } = require('../auth/lecturerFilter');

const INACTIVE_REGISTRATION_STATUSES = [
    'PENDING',
    'DROPPED',
    'WITHDRAWN',
    'REJECTED',
    'TERMINATED_BM01',
    'TERMINATED_BM02',
    'TERMINATED_FAILED_PROGRESS',
    'TERMINATED_BM04',
];

/**
 * GET /api/lecturer-assignments
 * Query lecturer assignments with workload metrics
 */
const listLecturerAssignments = async (req, res, next) => {
    try {
        const { semesterId, projectCatalogId, lecturerId, status } = req.query;

        const where = {};
        if (semesterId) where.semesterId = Number(semesterId);
        if (projectCatalogId) where.projectCatalogId = Number(projectCatalogId);
        if (lecturerId) where.lecturerId = Number(lecturerId);
        if (status) where.status = status;

        const assignments = await prisma.lecturerProjectAssignment.findMany({
            where,
            include: {
                lecturer: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        department: true,
                        academicTitle: true,
                    },
                },
                semester: {
                    select: {
                        id: true,
                        name: true,
                        startDate: true,
                        endDate: true,
                        status: true,
                    },
                },
                projectCatalog: {
                    select: {
                        id: true,
                        name: true,
                        code: true,
                    },
                },
                assignedBy: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                    },
                },
            },
            orderBy: [{ semesterId: 'desc' }, { lecturerId: 'asc' }],
        });

        if (assignments.length === 0) {
            return res.json({ success: true, data: [] });
        }

        const uniqueLecturerIds = Array.from(new Set(assignments.map((a) => a.lecturerId)));

        const registrations = await prisma.topicRegistration.findMany({
            where: {
                topic: { mentorId: { in: uniqueLecturerIds } },
                status: { notIn: INACTIVE_REGISTRATION_STATUSES },
            },
            include: {
                topic: {
                    select: {
                        id: true,
                        mentorId: true,
                        projectCatalogId: true,
                        semester: {
                            select: { id: true, name: true, startDate: true, endDate: true },
                        },
                    },
                },
            },
        });

        // Group registrations by mentorId
        const regsByMentor = new Map();
        for (const reg of registrations) {
            const mId = reg.topic?.mentorId;
            if (!mId) continue;
            if (!regsByMentor.has(mId)) {
                regsByMentor.set(mId, []);
            }
            regsByMentor.get(mId).push(reg);
        }

        // Compute metrics per assignment
        const now = new Date();
        const data = assignments.map((assignment) => {
            const lecturerRegs = regsByMentor.get(assignment.lecturerId) || [];

            // Active registrations in this specific semester
            const currentRoundLoad = lecturerRegs.filter(
                (r) => r.semesterId === assignment.semesterId && (r.assignmentStatus || 'ACTIVE') === 'ACTIVE'
            ).length;

            const workload = calculateMentorPeakWorkload({
                existingRegistrations: lecturerRegs,
                now,
            });

            return {
                ...assignment,
                currentRoundLoad,
                activeTodayLoad: workload.currentLoad,
                peakConcurrentLoad: workload.peakLoad,
                peakInterval: workload.peakInterval,
            };
        });

        return res.json({ success: true, data });
    } catch (error) {
        next(error);
    }
};

const VALID_ASSIGNMENT_STATUSES = new Set(['DRAFT', 'ACTIVE', 'CLOSED']);
const CLOSED_SEMESTER_STATUSES = new Set(['COMPLETED', 'CLOSED']);

/**
 * POST /api/lecturer-assignments
 * Create or upsert lecturer assignment with sweep validation
 */
const createLecturerAssignment = async (req, res, next) => {
    try {
        const { lecturerId, semesterId, projectCatalogId, plannedQuota, status } = req.body;

        const proposedQuota = plannedQuota !== undefined ? Number(plannedQuota) : 10;
        if (!Number.isInteger(proposedQuota) || proposedQuota < 1 || proposedQuota > 10) {
            return res.status(400).json({ success: false, message: 'plannedQuota phải là số nguyên từ 1 đến 10.' });
        }

        const proposedStatus = status || 'ACTIVE';
        if (!VALID_ASSIGNMENT_STATUSES.has(proposedStatus)) {
            return res.status(400).json({ success: false, message: 'status không hợp lệ.' });
        }

        const targetSemester = await prisma.semester.findUnique({
            where: { id: Number(semesterId) },
        });
        if (!targetSemester) {
            return res.status(404).json({ success: false, message: 'Đợt đồ án không tồn tại.' });
        }
        if (proposedStatus !== 'CLOSED' && CLOSED_SEMESTER_STATUSES.has(targetSemester.status)) {
            return res.status(400).json({ success: false, message: 'Không thể phân công giảng viên cho đợt đồ án đã kết thúc.' });
        }

        const targetCatalog = await prisma.projectCatalog.findUnique({
            where: { id: Number(projectCatalogId) },
            select: { id: true, name: true, isActive: true },
        });
        if (!targetCatalog) {
            return res.status(404).json({ success: false, message: 'Danh mục đồ án không tồn tại.' });
        }
        if (proposedStatus !== 'CLOSED' && !targetCatalog.isActive) {
            return res.status(400).json({ success: false, message: 'Danh mục đồ án đã ngừng áp dụng.' });
        }

        const lecturer = await prisma.user.findUnique({
            where: { id: Number(lecturerId) },
        });
        if (!lecturer) {
            return res.status(404).json({ success: false, message: 'Giảng viên không tồn tại.' });
        }
        if (lecturer.role !== 'LECTURER' || !lecturer.isActive) {
            return res.status(400).json({ success: false, message: 'Người được phân công phải là giảng viên đang hoạt động.' });
        }

        const existingAssignments = await prisma.lecturerProjectAssignment.findMany({
            where: { lecturerId: Number(lecturerId) },
            include: {
                semester: {
                    select: { id: true, name: true, startDate: true, endDate: true },
                },
            },
        });

        const existingSame = existingAssignments.find(
            (a) => a.semesterId === Number(semesterId) && a.projectCatalogId === Number(projectCatalogId)
        );

        const validation = validatePlannedQuotaSweep({
            existingAssignments,
            newAssignment: {
                id: existingSame?.id,
                semesterId: Number(semesterId),
                projectCatalogId: Number(projectCatalogId),
                plannedQuota: proposedQuota,
                status: proposedStatus,
                semester: targetSemester,
            },
        });

        if (!validation.valid) {
            return res.status(400).json({
                success: false,
                message: validation.message,
                data: {
                    peakQuota: validation.peakQuota,
                    conflictingRounds: validation.conflictingRounds,
                    peakInterval: validation.peakInterval,
                },
            });
        }

        const assignment = await prisma.lecturerProjectAssignment.upsert({
            where: {
                lecturerId_semesterId_projectCatalogId: {
                    lecturerId: Number(lecturerId),
                    semesterId: Number(semesterId),
                    projectCatalogId: Number(projectCatalogId),
                },
            },
            create: {
                lecturerId: Number(lecturerId),
                semesterId: Number(semesterId),
                projectCatalogId: Number(projectCatalogId),
                plannedQuota: proposedQuota,
                status: proposedStatus,
                assignedById: req.user.id,
            },
            update: {
                plannedQuota: proposedQuota,
                status: proposedStatus,
                assignedById: req.user.id,
            },
            include: {
                lecturer: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        department: true,
                        academicTitle: true,
                    },
                },
                semester: {
                    select: { id: true, name: true, startDate: true, endDate: true },
                },
                projectCatalog: {
                    select: { id: true, name: true, code: true },
                },
            },
        });

        if (proposedStatus === 'ACTIVE' && (!existingSame || existingSame.status !== 'ACTIVE')) {
            const catalogName = assignment.projectCatalog?.name ? ` (${assignment.projectCatalog.name})` : '';
            await safeNotify(
                {
                    userId: Number(lecturerId),
                    title: 'Phân công hướng dẫn đợt đồ án mới',
                    content: `Bạn đã được phân công hướng dẫn đồ án trong ${targetSemester.name}${catalogName} với định mức ${proposedQuota} sinh viên. Vui lòng tạo hoặc quản lý danh sách đề tài.`,
                    type: 'REGISTRATION',
                    referenceUrl: '/lecturer/topics',
                },
                'createLecturerAssignment',
            );
        }

        return res.status(201).json({ success: true, data: assignment });
    } catch (error) {
        next(error);
    }
};

/**
 * PUT /api/lecturer-assignments/:id
 * Update lecturer assignment plannedQuota or status
 */
const updateLecturerAssignment = async (req, res, next) => {
    try {
        const id = Number(req.params.id);
        const { plannedQuota, status } = req.body;

        const assignment = await prisma.lecturerProjectAssignment.findUnique({
            where: { id },
            include: {
                lecturer: {
                    select: { id: true, role: true, isActive: true },
                },
                semester: {
                    select: { id: true, name: true, startDate: true, endDate: true, status: true },
                },
                projectCatalog: {
                    select: { id: true, isActive: true },
                },
            },
        });

        if (!assignment) {
            return res.status(404).json({ success: false, message: 'Phân công không tồn tại.' });
        }

        const newQuota = plannedQuota !== undefined ? Number(plannedQuota) : assignment.plannedQuota;
        const newStatus = status !== undefined ? status : assignment.status;

        if (!Number.isInteger(newQuota) || newQuota < 1 || newQuota > 10) {
            return res.status(400).json({ success: false, message: 'plannedQuota phải là số nguyên từ 1 đến 10.' });
        }
        if (!VALID_ASSIGNMENT_STATUSES.has(newStatus)) {
            return res.status(400).json({ success: false, message: 'status không hợp lệ.' });
        }

        if (newStatus !== 'CLOSED') {
            if (!assignment.lecturer || assignment.lecturer.role !== 'LECTURER' || !assignment.lecturer.isActive) {
                return res.status(400).json({ success: false, message: 'Người được phân công phải là giảng viên đang hoạt động.' });
            }
            if (!assignment.projectCatalog || !assignment.projectCatalog.isActive) {
                return res.status(400).json({ success: false, message: 'Danh mục đồ án đã ngừng áp dụng.' });
            }
            if (!assignment.semester || CLOSED_SEMESTER_STATUSES.has(assignment.semester.status)) {
                return res.status(400).json({ success: false, message: 'Không thể cập nhật phân công cho đợt đồ án đã kết thúc.' });
            }
        }

        // If plannedQuota or status changes, re-validate sweep
        if (plannedQuota !== undefined || status !== undefined) {
            const existingAssignments = await prisma.lecturerProjectAssignment.findMany({
                where: { lecturerId: assignment.lecturerId },
                include: {
                    semester: {
                        select: { id: true, name: true, startDate: true, endDate: true },
                    },
                },
            });

            const validation = validatePlannedQuotaSweep({
                existingAssignments,
                newAssignment: {
                    id: assignment.id,
                    semesterId: assignment.semesterId,
                    projectCatalogId: assignment.projectCatalogId,
                    plannedQuota: newQuota,
                    status: newStatus,
                    semester: assignment.semester,
                },
            });

            if (!validation.valid) {
                return res.status(400).json({
                    success: false,
                    message: validation.message,
                    data: {
                        peakQuota: validation.peakQuota,
                        conflictingRounds: validation.conflictingRounds,
                        peakInterval: validation.peakInterval,
                    },
                });
            }
        }

        const updated = await prisma.lecturerProjectAssignment.update({
            where: { id },
            data: {
                ...(plannedQuota !== undefined && { plannedQuota: newQuota }),
                ...(status !== undefined && { status: newStatus }),
                assignedById: req.user.id,
            },
            include: {
                lecturer: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        department: true,
                        academicTitle: true,
                    },
                },
                semester: {
                    select: { id: true, name: true, startDate: true, endDate: true },
                },
                projectCatalog: {
                    select: { id: true, name: true, code: true },
                },
            },
        });

        return res.json({ success: true, data: updated });
    } catch (error) {
        next(error);
    }
};

/**
 * DELETE /api/lecturer-assignments/:id
 * Delete or close lecturer assignment
 */
const deleteLecturerAssignment = async (req, res, next) => {
    try {
        const id = Number(req.params.id);

        const assignment = await prisma.lecturerProjectAssignment.findUnique({
            where: { id },
        });

        if (!assignment) {
            return res.status(404).json({ success: false, message: 'Phân công không tồn tại.' });
        }

        const activeRegistrationsCount = await prisma.topicRegistration.count({
            where: {
                semesterId: assignment.semesterId,
                topic: { mentorId: assignment.lecturerId },
                status: { notIn: INACTIVE_REGISTRATION_STATUSES },
                assignmentStatus: 'ACTIVE',
            },
        });

        if (activeRegistrationsCount > 0) {
            if (req.query.closeIfActive === 'true' || req.query.close === 'true') {
                const updated = await prisma.lecturerProjectAssignment.update({
                    where: { id },
                    data: { status: 'CLOSED' },
                });
                return res.json({
                    success: true,
                    message: 'Đã đóng phân công do có sinh viên đang thực hiện.',
                    data: updated,
                });
            }

            return res.status(400).json({
                success: false,
                message: 'Không thể xoá phân công vì giảng viên đã có sinh viên đăng ký trong đợt này.',
            });
        }

        await prisma.lecturerProjectAssignment.delete({
            where: { id },
        });

        return res.json({ success: true, message: 'Đã xoá phân công giảng viên.' });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/lecturer-assignments/bulk-upsert
 * Batch upsert lecturer assignments
 */
const bulkUpsertLecturerAssignments = async (req, res, next) => {
    try {
        const { items } = req.body;
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ success: false, message: 'items phải là mảng không rỗng.' });
        }

        const normalized = [];
        for (const item of items) {
            const lecturerId = Number(item.lecturerId);
            const semesterId = Number(item.semesterId);
            const projectCatalogId = Number(item.projectCatalogId);
            const plannedQuota = item.plannedQuota !== undefined ? Number(item.plannedQuota) : 10;
            const status = item.status !== undefined ? item.status : 'ACTIVE';

            if (!Number.isInteger(lecturerId) || lecturerId <= 0 || !Number.isInteger(semesterId) || semesterId <= 0 || !Number.isInteger(projectCatalogId) || projectCatalogId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Mỗi item phải có lecturerId, semesterId, projectCatalogId hợp lệ.',
                });
            }
            if (!Number.isInteger(plannedQuota) || plannedQuota < 1 || plannedQuota > 10) {
                return res.status(400).json({
                    success: false,
                    message: 'plannedQuota phải là số nguyên từ 1 đến 10.',
                });
            }
            if (!VALID_ASSIGNMENT_STATUSES.has(status)) {
                return res.status(400).json({
                    success: false,
                    message: 'status không hợp lệ.',
                });
            }
            normalized.push({ lecturerId, semesterId, projectCatalogId, plannedQuota, status });
        }

        // Collapse duplicate (lecturerId, semesterId, projectCatalogId) within the same batch (latest wins)
        const dedupedMap = new Map();
        for (const row of normalized) {
            dedupedMap.set(`${row.lecturerId}:${row.semesterId}:${row.projectCatalogId}`, row);
        }
        const dedupedRows = Array.from(dedupedMap.values());

        const newlyAssignedRows = [];
        const txResult = await prisma.$transaction(async (tx) => {
            const uniqueLecturerIds = Array.from(new Set(dedupedRows.map((r) => r.lecturerId)));
            const uniqueSemesterIds = Array.from(new Set(dedupedRows.map((r) => r.semesterId)));
            const uniqueCatalogIds = Array.from(new Set(dedupedRows.map((r) => r.projectCatalogId)));

            const [semesters, catalogs, lecturers] = await Promise.all([
                tx.semester.findMany({ where: { id: { in: uniqueSemesterIds } } }),
                tx.projectCatalog.findMany({ where: { id: { in: uniqueCatalogIds } } }),
                tx.user.findMany({
                    where: { id: { in: uniqueLecturerIds } },
                    select: { id: true, role: true, isActive: true, fullName: true },
                }),
            ]);

            const semesterMap = new Map((semesters || []).map((s) => [s.id, s]));
            const catalogMap = new Map((catalogs || []).map((c) => [c.id, c]));
            const lecturerMap = new Map((lecturers || []).map((u) => [u.id, u]));

            for (const row of dedupedRows) {
                const sem = semesterMap.get(row.semesterId);
                if (!sem) {
                    return { validationError: { status: 400, message: `Đợt đồ án ${row.semesterId} không tồn tại.` } };
                }
                if (row.status !== 'CLOSED' && CLOSED_SEMESTER_STATUSES.has(sem.status)) {
                    return { validationError: { status: 400, message: `Đợt đồ án ${sem.name || row.semesterId} đã kết thúc.` } };
                }

                const catalog = catalogMap.get(row.projectCatalogId);
                if (!catalog) {
                    return { validationError: { status: 400, message: `Danh mục đồ án ${row.projectCatalogId} không tồn tại.` } };
                }
                if (row.status !== 'CLOSED' && !catalog.isActive) {
                    return { validationError: { status: 400, message: `Danh mục đồ án ${catalog.name || row.projectCatalogId} đã ngừng áp dụng.` } };
                }

                const lecturer = lecturerMap.get(row.lecturerId);
                if (!lecturer || lecturer.role !== 'LECTURER' || !lecturer.isActive) {
                    return { validationError: { status: 400, message: `Giảng viên ID ${row.lecturerId} không hợp lệ hoặc đã bị khóa.` } };
                }
            }

            // Group by lecturerId and validate cumulative merged intervals per lecturer before any DB writes
            const rowsByLecturer = new Map();
            for (const row of dedupedRows) {
                if (!rowsByLecturer.has(row.lecturerId)) {
                    rowsByLecturer.set(row.lecturerId, []);
                }
                rowsByLecturer.get(row.lecturerId).push(row);
            }

            for (const [lecturerId, lecturerRows] of rowsByLecturer.entries()) {
                const existingAssignments = await tx.lecturerProjectAssignment.findMany({
                    where: { lecturerId },
                    include: {
                        semester: {
                            select: { id: true, name: true, startDate: true, endDate: true },
                        },
                    },
                });

                const validation = validatePlannedQuotaSweep({
                    existingAssignments,
                    newAssignments: lecturerRows.map((row) => ({
                        semesterId: row.semesterId,
                        projectCatalogId: row.projectCatalogId,
                        plannedQuota: row.plannedQuota,
                        status: row.status,
                        semester: semesterMap.get(row.semesterId),
                    })),
                });

                if (!validation.valid) {
                    return {
                        validationError: {
                            status: 400,
                            message: `Giảng viên ID ${lecturerId}: ${validation.message}`,
                            data: {
                                lecturerId,
                                peakQuota: validation.peakQuota,
                                conflictingRounds: validation.conflictingRounds,
                                peakInterval: validation.peakInterval,
                            },
                        },
                    };
                }
            }

            let created = 0;
            let updated = 0;

            for (const row of dedupedRows) {
                const existing = await tx.lecturerProjectAssignment.findUnique({
                    where: {
                        lecturerId_semesterId_projectCatalogId: {
                            lecturerId: row.lecturerId,
                            semesterId: row.semesterId,
                            projectCatalogId: row.projectCatalogId,
                        },
                    },
                    select: { id: true, status: true },
                });

                if (existing) {
                    await tx.lecturerProjectAssignment.update({
                        where: { id: existing.id },
                        data: {
                            plannedQuota: row.plannedQuota,
                            status: row.status,
                            assignedById: req.user.id,
                        },
                    });
                    if (existing.status !== 'ACTIVE' && row.status === 'ACTIVE') {
                        newlyAssignedRows.push(row);
                    }
                    updated++;
                } else {
                    await tx.lecturerProjectAssignment.create({
                        data: {
                            lecturerId: row.lecturerId,
                            semesterId: row.semesterId,
                            projectCatalogId: row.projectCatalogId,
                            plannedQuota: row.plannedQuota,
                            status: row.status,
                            assignedById: req.user.id,
                        },
                    });
                    if (row.status === 'ACTIVE') {
                        newlyAssignedRows.push(row);
                    }
                    created++;
                }
            }

            return { created, updated };
        });

        if (txResult?.validationError) {
            return res.status(txResult.validationError.status).json({
                success: false,
                message: txResult.validationError.message,
                ...(txResult.validationError.data ? { data: txResult.validationError.data } : {}),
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
                        userId: row.lecturerId,
                        title: 'Phân công hướng dẫn đợt đồ án mới',
                        content: `Bạn đã được phân công hướng dẫn đồ án trong ${semName} với định mức ${row.plannedQuota} sinh viên. Vui lòng tạo hoặc quản lý danh sách đề tài.`,
                        type: 'REGISTRATION',
                        referenceUrl: '/lecturer/topics',
                    };
                }),
                'bulkUpsertLecturerAssignments',
            );
        }

        return res.json({ success: true, data: result });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/lecturer-assignments/overview
 * Get coordination overview metrics for a round
 */
const getRoundCoordinationOverview = async (req, res, next) => {
    try {
        const { semesterId, projectCatalogId } = req.query;

        let targetSemester = null;
        if (semesterId) {
            targetSemester = await prisma.semester.findUnique({
                where: { id: Number(semesterId) },
            });
        } else {
            targetSemester = await getDefaultSemester({
                id: true,
                name: true,
                startDate: true,
                endDate: true,
                status: true,
            });
        }

        if (!targetSemester) {
            return res.json({
                success: true,
                data: null,
                message: 'Chưa có học kỳ để thống kê.',
            });
        }

        const semId = targetSemester.id;
        const catId = projectCatalogId ? Number(projectCatalogId) : undefined;

        // 1. Total enrolled students
        const totalEnrolledStudents = await prisma.studentProjectEnrollment.count({
            where: {
                semesterId: semId,
                status: 'ACTIVE',
                ...(catId && { projectCatalogId: catId }),
            },
        });

        // 2. Total assigned students in this round
        const totalAssignedStudents = await prisma.topicRegistration.count({
            where: {
                semesterId: semId,
                status: { notIn: INACTIVE_REGISTRATION_STATUSES },
                assignmentStatus: 'ACTIVE',
                ...(catId && { topic: { projectCatalogId: catId } }),
            },
        });

        // 3. Lecturer assignments for this round
        const assignments = await prisma.lecturerProjectAssignment.findMany({
            where: {
                semesterId: semId,
                status: { not: 'CLOSED' },
                ...(catId && { projectCatalogId: catId }),
            },
            include: {
                lecturer: {
                    select: {
                        id: true,
                        fullName: true,
                        code: true,
                        email: true,
                        department: true,
                        academicTitle: true,
                    },
                },
                semester: {
                    select: { id: true, name: true, startDate: true, endDate: true },
                },
            },
        });

        const uniqueLecturersMap = new Map();
        for (const a of assignments) {
            if (!uniqueLecturersMap.has(a.lecturerId) && a.lecturer) {
                uniqueLecturersMap.set(a.lecturerId, a.lecturer);
            }
        }
        const totalAssignedLecturers = uniqueLecturersMap.size;

        const totalPlannedSlots = assignments.reduce((sum, a) => sum + (Number(a.plannedQuota) || 0), 0);

        const capacityUtilization =
            totalPlannedSlots > 0 ? Number(((totalAssignedStudents / totalPlannedSlots) * 100).toFixed(1)) : 0;

        const unassignedStudents = Math.max(0, totalEnrolledStudents - totalAssignedStudents);

        const assignedAdvisorWaitingTopicCount = prisma.studentAdvisorAssignment?.count
            ? await prisma.studentAdvisorAssignment.count({
                where: {
                    semesterId: semId,
                    status: 'ASSIGNED',
                    ...(catId && { projectCatalogId: catId }),
                },
            })
            : 0;

        const pendingOptOutCount = prisma.semesterOptOutRequest?.count
            ? await prisma.semesterOptOutRequest.count({
                where: {
                    semesterId: semId,
                    status: 'PENDING',
                },
            })
            : 0;

        // 4. Calculate overload warning alerts for all assigned lecturers (including ASSIGNED advisor assignments)
        const now = new Date();
        const overloadAlerts = [];

        for (const [lecturerId, lecturer] of uniqueLecturersMap.entries()) {
            const lecturerRegs = await fetchMentorWorkloadRegistrations(prisma, lecturerId);

            const workload = calculateMentorPeakWorkload({
                existingRegistrations: lecturerRegs,
                now,
            });

            if (workload.peakLoad >= 8) {
                const currentRoundLoad = lecturerRegs.filter(
                    (r) => r.semesterId === semId && (r.assignmentStatus || 'ACTIVE') === 'ACTIVE'
                ).length;

                overloadAlerts.push({
                    lecturerId,
                    lecturerName: lecturer.fullName,
                    lecturerCode: lecturer.code,
                    department: lecturer.department,
                    currentRoundLoad,
                    activeTodayLoad: workload.currentLoad,
                    peakConcurrentLoad: workload.peakLoad,
                    peakInterval: workload.peakInterval,
                    severity: workload.peakLoad >= 10 ? 'CRITICAL' : 'WARNING',
                });
            }
        }

        // Sort alerts: CRITICAL first, then peakConcurrentLoad desc
        overloadAlerts.sort((a, b) => {
            if (a.severity === 'CRITICAL' && b.severity !== 'CRITICAL') return -1;
            if (a.severity !== 'CRITICAL' && b.severity === 'CRITICAL') return 1;
            return b.peakConcurrentLoad - a.peakConcurrentLoad;
        });

        return res.json({
            success: true,
            data: {
                semester: targetSemester,
                totalEnrolledStudents,
                totalAssignedStudents,
                unassignedStudents,
                assignedAdvisorWaitingTopicCount,
                pendingOptOutCount,
                totalAssignedLecturers,
                totalPlannedSlots,
                capacityUtilization,
                overloadAlerts,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/lecturer-assignments/available-lecturers
 * Query lecturers who are available to be assigned to the given semester & projectCatalog.
 * A lecturer is available if:
 * 1. They are active lecturers.
 * 2. They do NOT already have an active assignment in this semester (and projectCatalogId if specified).
 * 3. Their current peak load across overlapping rounds allows taking at least 1 student (sweep validation valid for quota = 1).
 */
const getAvailableLecturers = async (req, res, next) => {
    try {
        const semesterId = Number(req.query.semesterId);
        const projectCatalogId = req.query.projectCatalogId ? Number(req.query.projectCatalogId) : undefined;

        if (!semesterId) {
            return res.status(400).json({ success: false, message: 'semesterId là bắt buộc.' });
        }

        const targetSemester = await prisma.semester.findUnique({
            where: { id: semesterId },
        });

        if (!targetSemester) {
            return res.status(404).json({ success: false, message: 'Đợt đồ án không tồn tại.' });
        }

        // 1. All active academic lecturers (excluding THU_KY)
        const allLecturers = await prisma.user.findMany({
            where: buildAcademicLecturerWhere(),
            select: {
                id: true,
                fullName: true,
                code: true,
                email: true,
                department: true,
                academicTitle: true,
            },
            orderBy: [{ fullName: 'asc' }],
        });

        if (allLecturers.length === 0) {
            return res.json({ success: true, data: [] });
        }

        // 2. Already assigned in this round (for the target catalog if provided, or all in semester if not)
        const roundAssignments = await prisma.lecturerProjectAssignment.findMany({
            where: {
                semesterId,
                status: { not: 'CLOSED' },
                ...(projectCatalogId ? { projectCatalogId } : {}),
            },
            select: {
                lecturerId: true,
                projectCatalogId: true,
            },
        });

        const assignedLecturerIds = new Set(roundAssignments.map((a) => a.lecturerId));

        // Filter out lecturers already assigned in this round (with this catalog)
        const unassignedLecturers = allLecturers.filter((l) => !assignedLecturerIds.has(l.id));

        if (unassignedLecturers.length === 0) {
            return res.json({ success: true, data: [] });
        }

        const candidateIds = unassignedLecturers.map((l) => l.id);

        // 3. Fetch all other active assignments for candidate lecturers to compute sweep workload
        const otherAssignments = await prisma.lecturerProjectAssignment.findMany({
            where: {
                lecturerId: { in: candidateIds },
                status: { not: 'CLOSED' },
            },
            include: {
                semester: {
                    select: { id: true, name: true, startDate: true, endDate: true },
                },
            },
        });

        const assignmentsByLecturer = new Map();
        for (const a of otherAssignments) {
            if (!assignmentsByLecturer.has(a.lecturerId)) {
                assignmentsByLecturer.set(a.lecturerId, []);
            }
            assignmentsByLecturer.get(a.lecturerId).push(a);
        }

        // 4. Validate capacity sweep for each candidate lecturer
        const availableLecturers = [];

        for (const lecturer of unassignedLecturers) {
            const existingAssignments = assignmentsByLecturer.get(lecturer.id) || [];

            // Sweep test for plannedQuota: 1 (minimum to be available)
            const minTest = validatePlannedQuotaSweep({
                existingAssignments,
                newAssignment: {
                    plannedQuota: 1,
                    status: 'ACTIVE',
                    semester: targetSemester,
                },
            });

            if (minTest.valid) {
                // Calculate max available quota they can take (up to 10)
                const fullTest = validatePlannedQuotaSweep({
                    existingAssignments,
                    newAssignment: {
                        plannedQuota: 10,
                        status: 'ACTIVE',
                        semester: targetSemester,
                    },
                });

                let availableQuota = 10;
                if (!fullTest.valid) {
                    availableQuota = Math.max(1, 10 - (fullTest.peakQuota - 10));
                }

                availableLecturers.push({
                    ...lecturer,
                    availableQuota,
                });
            }
        }

        return res.json({ success: true, data: availableLecturers });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/lecturer-assignments/publish
 * Publish lecturer assignments (transition DRAFT -> ACTIVE or mark published)
 */
const publishLecturerAssignments = async (req, res, next) => {
    try {
        const { semesterId, projectCatalogId, assignmentIds } = req.body;

        const where = {
            status: 'DRAFT',
        };
        if (semesterId) where.semesterId = Number(semesterId);
        if (projectCatalogId) where.projectCatalogId = Number(projectCatalogId);
        if (Array.isArray(assignmentIds) && assignmentIds.length > 0) {
            where.id = { in: assignmentIds.map(Number) };
        }

        const txResult = await prisma.$transaction(async (tx) => {
            const draftAssignments = await tx.lecturerProjectAssignment.findMany({
                where,
                include: {
                    lecturer: {
                        select: { id: true, fullName: true, role: true, isActive: true },
                    },
                    semester: {
                        select: { id: true, name: true, startDate: true, endDate: true, status: true },
                    },
                    projectCatalog: {
                        select: { id: true, name: true, isActive: true },
                    },
                },
            });

            if (!draftAssignments || draftAssignments.length === 0) {
                return { count: 0 };
            }

            const draftsByLecturer = new Map();
            for (const draft of draftAssignments) {
                if (!draft.lecturer || draft.lecturer.role !== 'LECTURER' || !draft.lecturer.isActive) {
                    return {
                        validationError: {
                            status: 400,
                            message: `Giảng viên ID ${draft.lecturerId} không hợp lệ hoặc đã bị khóa.`,
                        },
                    };
                }
                if (!draft.projectCatalog || !draft.projectCatalog.isActive) {
                    return {
                        validationError: {
                            status: 400,
                            message: `Danh mục đồ án ${draft.projectCatalog?.name || draft.projectCatalogId} không tồn tại hoặc đã ngừng áp dụng.`,
                        },
                    };
                }
                if (!draft.semester || CLOSED_SEMESTER_STATUSES.has(draft.semester.status)) {
                    return {
                        validationError: {
                            status: 400,
                            message: `Không thể công bố phân công cho đợt đồ án ${draft.semester?.name || draft.semesterId} đã kết thúc.`,
                        },
                    };
                }
                if (!draftsByLecturer.has(draft.lecturerId)) {
                    draftsByLecturer.set(draft.lecturerId, []);
                }
                draftsByLecturer.get(draft.lecturerId).push(draft);
            }

            for (const [lecturerId, lecturerDrafts] of draftsByLecturer.entries()) {
                const allLecturerAssignments = await tx.lecturerProjectAssignment.findMany({
                    where: {
                        lecturerId,
                        status: { not: 'CLOSED' },
                    },
                    include: {
                        semester: {
                            select: { id: true, name: true, startDate: true, endDate: true },
                        },
                    },
                });

                const draftIdSet = new Set(lecturerDrafts.map((d) => d.id));
                const nonDraftExisting = (allLecturerAssignments || []).filter((a) => !draftIdSet.has(a.id));
                const proposedActive = lecturerDrafts.map((d) => ({
                    id: d.id,
                    semesterId: d.semesterId,
                    projectCatalogId: d.projectCatalogId,
                    plannedQuota: d.plannedQuota,
                    status: 'ACTIVE',
                    semester: d.semester,
                }));

                const validation = validatePlannedQuotaSweep({
                    existingAssignments: nonDraftExisting,
                    newAssignments: proposedActive,
                });

                if (!validation.valid) {
                    return {
                        validationError: {
                            status: 400,
                            message: `Giảng viên ID ${lecturerId}: ${validation.message}`,
                            data: {
                                lecturerId,
                                peakQuota: validation.peakQuota,
                                conflictingRounds: validation.conflictingRounds,
                                peakInterval: validation.peakInterval,
                            },
                        },
                    };
                }
            }

            const draftIds = draftAssignments.map((d) => d.id);
            const updateResult = await tx.lecturerProjectAssignment.updateMany({
                where: {
                    id: { in: draftIds },
                    status: 'DRAFT',
                },
                data: {
                    status: 'ACTIVE',
                    assignedById: req.user.id,
                    assignedAt: new Date(),
                },
            });

            return { count: updateResult.count };
        });

        if (txResult?.validationError) {
            return res.status(txResult.validationError.status).json({
                success: false,
                message: txResult.validationError.message,
                ...(txResult.validationError.data ? { data: txResult.validationError.data } : {}),
            });
        }

        return res.json({
            success: true,
            message: 'Đã công bố phân công giảng viên thành công.',
            data: {
                count: txResult.count,
            },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    listLecturerAssignments,
    createLecturerAssignment,
    updateLecturerAssignment,
    deleteLecturerAssignment,
    bulkUpsertLecturerAssignments,
    getRoundCoordinationOverview,
    getAvailableLecturers,
    publishLecturerAssignments,
};

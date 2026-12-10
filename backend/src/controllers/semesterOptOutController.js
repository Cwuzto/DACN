const prisma = require('../config/database');
const { auditLog } = require('../services/auditLogService');
const { safeNotify, safeNotifyMany } = require('../services/notificationService');
const { createExcelBuffer } = require('../utils/excelHelper');
const { STUDENT_SAFE_SELECT } = require('../services/advisorAssignmentService');

const getRequestIp = (req) => req.ip || req.headers['x-forwarded-for'] || null;

// Các trạng thái TopicRegistration cho phép SV vẫn có thể báo không tham gia đợt (chưa APPROVED)
const OPT_OUT_NON_BLOCKING_REG_STATUSES = ['PENDING', 'REJECTED', 'WITHDRAWN', 'DROPPED'];

/**
 * Ngăn Excel Formula Injection bằng cách thêm tiền tố `'` với chuỗi bắt đầu bằng `=`, `+`, `-`, `@`, `\t`, `\r`.
 */
const sanitizeExcelCell = (value) => {
    if (value === null || value === undefined) return '';
    const str = String(value);
    if (/^[=+\-@\t\r]/.test(str)) {
        return `'${str}`;
    }
    return str;
};

/**
 * GET /api/semester-opt-outs/me
 * Sinh viên xem danh sách thông báo không tham gia đợt của chính mình (hoạt động cả sau khi enrollment đã CANCELLED).
 */
const getMyOptOutRequests = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const semesterId = req.query.semesterId ? parseInt(req.query.semesterId, 10) : null;

        const requests = await prisma.semesterOptOutRequest.findMany({
            where: {
                studentId,
                ...(semesterId ? { semesterId } : {}),
            },
            include: {
                semester: {
                    select: {
                        id: true,
                        code: true,
                        name: true,
                        startDate: true,
                        endDate: true,
                        registrationDeadline: true,
                        status: true,
                    },
                },
                reviewedBy: {
                    select: { id: true, fullName: true, code: true },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        return res.json({ success: true, data: requests });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/semester-opt-outs
 * Sinh viên gửi thông báo không có nhu cầu thực hiện BCTN đợt này (trong hoặc sau hạn đăng ký, miễn chưa APPROVED).
 */
const createOptOutRequest = async (req, res, next) => {
    try {
        const studentId = req.user.id;
        const semesterId = parseInt(req.body.semesterId, 10);
        const reason = String(req.body.reason || '').trim();

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
            select: { id: true, name: true, status: true },
        });

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        if (semester.status === 'COMPLETED') {
            return res.status(400).json({ success: false, message: 'Đợt đồ án đã kết thúc.' });
        }

        // Security: Resolve enrollment server-side (ignore any enrollmentId from req.body)
        const enrollment = await prisma.studentProjectEnrollment.findFirst({
            where: {
                studentId,
                semesterId,
                status: 'ACTIVE',
            },
            select: { id: true, projectCatalogId: true },
        });

        if (!enrollment) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không nằm trong danh sách sinh viên đang tham gia đợt đồ án này.',
            });
        }

        const existingReg = await prisma.topicRegistration.findUnique({
            where: { studentId_semesterId: { studentId, semesterId } },
            select: { id: true, status: true },
        });

        if (existingReg && !OPT_OUT_NON_BLOCKING_REG_STATUSES.includes(existingReg.status)) {
            return res.status(400).json({
                success: false,
                code: 'TOPIC_ALREADY_APPROVED',
                message: 'Bạn đã có đề tài được duyệt hoặc đang thực hiện trong đợt này, không thể gửi thông báo rút khỏi đợt.',
            });
        }

        const existingPending = await prisma.semesterOptOutRequest.findFirst({
            where: {
                studentId,
                semesterId,
                status: 'PENDING',
            },
            select: { id: true },
        });

        if (existingPending) {
            return res.status(409).json({
                success: false,
                message: 'Bạn đã gửi thông báo không tham gia đợt này và đang chờ Viện xác nhận.',
            });
        }

        const created = await prisma.semesterOptOutRequest.create({
            data: {
                semesterId,
                studentId,
                enrollmentId: enrollment.id,
                reason,
                status: 'PENDING',
            },
            include: {
                semester: {
                    select: { id: true, code: true, name: true },
                },
            },
        });

        await auditLog(
            studentId,
            'CREATE_SEMESTER_OPT_OUT',
            'SemesterOptOutRequest',
            String(created.id),
            { semesterId, enrollmentId: enrollment.id },
            getRequestIp(req),
        );

        return res.status(201).json({
            success: true,
            message: 'Đã gửi thông báo không tham gia đợt đồ án về Viện để cập nhật danh sách.',
            data: created,
        });
    } catch (error) {
        if (error?.code === 'P2002') {
            return res.status(409).json({
                success: false,
                message: 'Bạn đã gửi thông báo không tham gia đợt này và đang chờ Viện xác nhận.',
            });
        }
        next(error);
    }
};

/**
 * PATCH /api/semester-opt-outs/:id/withdraw
 * Sinh viên rút lại yêu cầu không tham gia đợt khi đang PENDING.
 */
const withdrawOptOutRequest = async (req, res, next) => {
    try {
        const requestId = parseInt(req.params.id, 10);
        const studentId = req.user.id;

        const existing = await prisma.semesterOptOutRequest.findUnique({
            where: { id: requestId },
            select: { id: true, studentId: true, status: true, semesterId: true },
        });

        if (!existing || existing.studentId !== studentId) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo không tham gia đợt.' });
        }

        if (existing.status !== 'PENDING') {
            return res.status(400).json({
                success: false,
                message: `Chỉ có thể rút thông báo khi đang chờ xử lý (trạng thái hiện tại: ${existing.status}).`,
            });
        }

        const updated = await prisma.semesterOptOutRequest.updateMany({
            where: { id: requestId, studentId, status: 'PENDING' },
            data: { status: 'WITHDRAWN' },
        });

        if (!updated.count) {
            return res.status(409).json({
                success: false,
                message: 'Thông báo không còn ở trạng thái chờ xử lý để rút lại.',
            });
        }

        await auditLog(
            studentId,
            'WITHDRAW_SEMESTER_OPT_OUT',
            'SemesterOptOutRequest',
            String(requestId),
            { semesterId: existing.semesterId },
            getRequestIp(req),
        );

        return res.json({
            success: true,
            message: 'Đã rút lại thông báo không tham gia đợt.',
            data: updated,
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/semester-opt-outs/semester/:semesterId
 * Viện / Giáo vụ xem danh sách thông báo không tham gia đợt kèm thống kê.
 */
const listSemesterOptOutRequests = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.semesterId, 10);
        const statusFilter = req.query.status && ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'].includes(req.query.status)
            ? req.query.status
            : null;

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
            select: { id: true, code: true, name: true, status: true },
        });

        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        const [items, allCounts, totalActiveEnrolled, totalCancelledEnrolled] = await Promise.all([
            prisma.semesterOptOutRequest.findMany({
                where: {
                    semesterId,
                    ...(statusFilter ? { status: statusFilter } : {}),
                },
                include: {
                    student: { select: STUDENT_SAFE_SELECT },
                    reviewedBy: { select: { id: true, fullName: true, code: true } },
                    enrollment: {
                        select: {
                            id: true,
                            status: true,
                            projectCatalog: { select: { id: true, code: true, name: true } },
                        },
                    },
                },
                orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
            }),
            prisma.semesterOptOutRequest.groupBy({
                by: ['status'],
                where: { semesterId },
                _count: { _all: true },
            }),
            prisma.studentProjectEnrollment.count({
                where: { semesterId, status: 'ACTIVE' },
            }),
            prisma.studentProjectEnrollment.count({
                where: { semesterId, status: 'CANCELLED' },
            }),
        ]);

        const countsByStatus = {
            PENDING: 0,
            APPROVED: 0,
            REJECTED: 0,
            WITHDRAWN: 0,
        };
        for (const row of allCounts) {
            countsByStatus[row.status] = row._count._all;
        }

        return res.json({
            success: true,
            data: {
                semester,
                items,
                summary: {
                    pendingCount: countsByStatus.PENDING,
                    approvedCount: countsByStatus.APPROVED,
                    rejectedCount: countsByStatus.REJECTED,
                    withdrawnCount: countsByStatus.WITHDRAWN,
                    totalActiveEnrolled,
                    totalCancelledEnrolled,
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Helper thực thi duyệt 1 yêu cầu Opt-out trong transaction:
 * - Chặn nếu SV vừa có đề tài được duyệt (APPROVED+)
 * - Chuyển StudentProjectEnrollment -> CANCELLED
 * - Hủy StudentAdvisorAssignment (ASSIGNED -> CANCELLED)
 * - Hủy TopicRegistration (PENDING -> WITHDRAWN) và Topic đề xuất (PENDING -> CANCELLED)
 */
const approveSingleOptOutTx = async (tx, { request, reviewerId, reviewNote }) => {
    const existingReg = await tx.topicRegistration.findUnique({
        where: { studentId_semesterId: { studentId: request.studentId, semesterId: request.semesterId } },
        select: { id: true, status: true },
    });

    if (existingReg && !OPT_OUT_NON_BLOCKING_REG_STATUSES.includes(existingReg.status)) {
        const err = new Error('Sinh viên đã có đề tài được duyệt trong đợt này, không thể duyệt rút khỏi đợt.');
        err.statusCode = 409;
        err.code = 'TOPIC_ALREADY_APPROVED';
        throw err;
    }

    const updatedCount = await tx.semesterOptOutRequest.updateMany({
        where: { id: request.id, status: 'PENDING' },
        data: {
            status: 'APPROVED',
            reviewedById: reviewerId,
            reviewedAt: new Date(),
            reviewNote: reviewNote || null,
        },
    });

    if (!updatedCount.count) {
        const err = new Error('Yêu cầu không còn ở trạng thái chờ xử lý (có thể sinh viên đã rút hoặc đã được xử lý).');
        err.statusCode = 409;
        err.code = 'OPT_OUT_STATE_CONFLICT';
        throw err;
    }

    const updated = {
        ...request,
        status: 'APPROVED',
        reviewedById: reviewerId,
        reviewedAt: new Date(),
        reviewNote: reviewNote || null,
    };

    await tx.studentProjectEnrollment.updateMany({
        where: {
            studentId: request.studentId,
            semesterId: request.semesterId,
            status: 'ACTIVE',
        },
        data: { status: 'CANCELLED' },
    });

    await tx.studentAdvisorAssignment.updateMany({
        where: {
            studentId: request.studentId,
            semesterId: request.semesterId,
            status: { in: ['ASSIGNED', 'TOPIC_REGISTERED'] },
        },
        data: { status: 'CANCELLED' },
    });

    if (existingReg && existingReg.status === 'PENDING') {
        await tx.topicRegistration.update({
            where: { id: existingReg.id },
            data: {
                status: 'WITHDRAWN',
                rejectReason: 'Sinh viên được Viện duyệt không tham gia đợt BCTN.',
            },
        });
    }

    await tx.topic.updateMany({
        where: {
            proposedById: request.studentId,
            semesterId: request.semesterId,
            status: 'PENDING',
        },
        data: { status: 'CANCELLED' },
    });

    return updated;
};

/**
 * PATCH /api/semester-opt-outs/:id/review
 * Viện duyệt hoặc từ chối 1 yêu cầu không tham gia đợt & tự động cập nhật danh sách đợt.
 */
const reviewOptOutRequest = async (req, res, next) => {
    try {
        const requestId = parseInt(req.params.id, 10);
        const { action, reviewNote } = req.body;
        const cleanNote = typeof reviewNote === 'string' && reviewNote.trim() ? reviewNote.trim() : null;

        const existing = await prisma.semesterOptOutRequest.findUnique({
            where: { id: requestId },
            include: {
                semester: { select: { id: true, name: true } },
                student: { select: { id: true, fullName: true, code: true } },
            },
        });

        if (!existing) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu không tham gia đợt.' });
        }

        if (existing.status !== 'PENDING') {
            return res.status(400).json({
                success: false,
                message: `Yêu cầu đang ở trạng thái ${existing.status}, chỉ xử lý khi PENDING.`,
            });
        }

        let updated;
        if (action === 'APPROVE') {
            updated = await prisma.$transaction(
                (tx) => approveSingleOptOutTx(tx, {
                    request: existing,
                    reviewerId: req.user.id,
                    reviewNote: cleanNote,
                }),
                { isolationLevel: 'Serializable' },
            );
        } else {
            const rejectedResult = await prisma.semesterOptOutRequest.updateMany({
                where: { id: requestId, status: 'PENDING' },
                data: {
                    status: 'REJECTED',
                    reviewedById: req.user.id,
                    reviewedAt: new Date(),
                    reviewNote: cleanNote,
                },
            });
            if (!rejectedResult.count) {
                return res.status(409).json({
                    success: false,
                    message: 'Yêu cầu không còn ở trạng thái chờ xử lý.',
                });
            }
            updated = {
                ...existing,
                status: 'REJECTED',
                reviewedById: req.user.id,
                reviewedAt: new Date(),
                reviewNote: cleanNote,
            };
        }

        await safeNotify(
            {
                userId: existing.studentId,
                title: action === 'APPROVE'
                    ? 'Viện đã xác nhận không tham gia đợt BCTN'
                    : 'Thông báo không tham gia đợt BCTN bị từ chối',
                content: action === 'APPROVE'
                    ? `Viện đã duyệt yêu cầu không tham gia đợt ${existing.semester?.name || ''} và cập nhật lại danh sách sinh viên đợt.`
                    : `Yêu cầu không tham gia đợt ${existing.semester?.name || ''} chưa được chấp thuận. Lý do: ${cleanNote || 'Không có ghi chú.'}`,
                type: 'REGISTRATION',
                referenceUrl: '/student/topics',
            },
            `reviewOptOutRequest_${action}`,
        );

        await auditLog(
            req.user.id,
            action === 'APPROVE' ? 'APPROVE_SEMESTER_OPT_OUT' : 'REJECT_SEMESTER_OPT_OUT',
            'SemesterOptOutRequest',
            String(requestId),
            {
                semesterId: existing.semesterId,
                studentId: existing.studentId,
                reviewNote: cleanNote,
            },
            getRequestIp(req),
        );

        return res.json({
            success: true,
            message: action === 'APPROVE'
                ? 'Đã duyệt yêu cầu và cập nhật lại danh sách sinh viên đợt.'
                : 'Đã từ chối yêu cầu không tham gia đợt.',
            data: updated,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                code: error.code,
                message: error.message,
            });
        }
        next(error);
    }
};

/**
 * POST /api/semester-opt-outs/semester/:semesterId/bulk-approve
 * Viện duyệt hàng loạt các yêu cầu không tham gia đợt và cập nhật lại danh sách đợt.
 */
const bulkApproveOptOutRequests = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.semesterId, 10);
        const requestIds = Array.from(new Set(req.body.requestIds.map((id) => parseInt(id, 10))));
        const cleanNote = typeof req.body.reviewNote === 'string' && req.body.reviewNote.trim()
            ? req.body.reviewNote.trim()
            : null;

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
            select: { id: true, name: true },
        });
        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        const pendingRequests = await prisma.semesterOptOutRequest.findMany({
            where: {
                id: { in: requestIds },
                semesterId,
                status: 'PENDING',
            },
            include: {
                student: { select: { id: true, fullName: true, code: true } },
            },
        });

        if (pendingRequests.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Không có yêu cầu ở trạng thái chờ duyệt trong danh sách đã chọn.',
            });
        }

        const approved = [];
        const skipped = [];

        for (const item of pendingRequests) {
            try {
                await prisma.$transaction(
                    (tx) => approveSingleOptOutTx(tx, {
                        request: item,
                        reviewerId: req.user.id,
                        reviewNote: cleanNote,
                    }),
                    { isolationLevel: 'Serializable' },
                );
                approved.push(item);
            } catch (err) {
                skipped.push({
                    requestId: item.id,
                    studentCode: item.student?.code,
                    studentName: item.student?.fullName,
                    reason: err.message,
                });
            }
        }

        if (approved.length > 0) {
            await safeNotifyMany(
                approved.map((item) => ({
                    userId: item.studentId,
                    title: 'Viện đã xác nhận không tham gia đợt BCTN',
                    content: `Viện đã duyệt yêu cầu không tham gia đợt ${semester.name} và cập nhật lại danh sách sinh viên đợt.`,
                    type: 'REGISTRATION',
                    referenceUrl: '/student/topics',
                })),
                'bulkApproveOptOutRequests',
            );
        }

        await auditLog(
            req.user.id,
            'BULK_APPROVE_SEMESTER_OPT_OUT',
            'SemesterOptOutRequest',
            String(semesterId),
            {
                semesterId,
                approvedCount: approved.length,
                skippedCount: skipped.length,
                approvedIds: approved.map((a) => a.id),
            },
            getRequestIp(req),
        );

        return res.json({
            success: true,
            message: `Đã duyệt ${approved.length} yêu cầu và cập nhật lại danh sách sinh viên đợt${skipped.length > 0 ? ` (${skipped.length} trường hợp bỏ qua)` : ''}.`,
            data: {
                approvedCount: approved.length,
                skipped,
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * GET /api/semester-opt-outs/semester/:semesterId/export-excel
 * Xuất Excel danh sách SV không tham gia đợt hoặc danh sách SV còn lại sau cập nhật (chống Formula Injection).
 */
const exportOptOutAndRosterExcel = async (req, res, next) => {
    try {
        const semesterId = parseInt(req.params.semesterId, 10);
        const type = req.query.type === 'active_roster' ? 'active_roster' : 'opt_out';

        const semester = await prisma.semester.findUnique({
            where: { id: semesterId },
            select: { id: true, code: true, name: true },
        });
        if (!semester) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy đợt đồ án.' });
        }

        if (type === 'active_roster') {
            const enrollments = await prisma.studentProjectEnrollment.findMany({
                where: { semesterId, status: 'ACTIVE' },
                include: {
                    student: { select: STUDENT_SAFE_SELECT },
                    projectCatalog: { select: { code: true, name: true } },
                },
                orderBy: [{ student: { code: 'asc' } }],
            });

            const rows = enrollments.map((e, idx) => ({
                'STT': idx + 1,
                'MSSV': sanitizeExcelCell(e.student?.code || ''),
                'Họ và tên': sanitizeExcelCell(e.student?.fullName || ''),
                'Lớp': sanitizeExcelCell(e.student?.studentProfile?.className || ''),
                'Ngành': sanitizeExcelCell(e.student?.studentProfile?.major || ''),
                'Email': sanitizeExcelCell(e.student?.email || ''),
                'Môn đồ án': sanitizeExcelCell(e.projectCatalog?.name || ''),
                'Trạng thái': 'Đang tham gia đợt',
            }));

            const headers = ['STT', 'MSSV', 'Họ và tên', 'Lớp', 'Ngành', 'Email', 'Môn đồ án', 'Trạng thái'];
            const buffer = createExcelBuffer(
                'DS_SV_Cap_Nhat',
                rows,
                [{ wch: 6 }, { wch: 15 }, { wch: 26 }, { wch: 14 }, { wch: 24 }, { wch: 30 }, { wch: 28 }, { wch: 18 }],
                headers,
            );
            const safeCode = String(semester.code || semesterId).replace(/[^a-zA-Z0-9_-]/g, '_');
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="Danh_sach_SV_cap_nhat_${safeCode}.xlsx"`);
            return res.send(buffer);
        }

        const optOuts = await prisma.semesterOptOutRequest.findMany({
            where: { semesterId },
            include: {
                student: { select: STUDENT_SAFE_SELECT },
                reviewedBy: { select: { fullName: true, code: true } },
            },
            orderBy: [{ createdAt: 'desc' }],
        });

        const statusLabelMap = {
            PENDING: 'Chờ xử lý',
            APPROVED: 'Đã duyệt rút khỏi đợt',
            REJECTED: 'Từ chối',
            WITHDRAWN: 'SV đã rút thông báo',
        };

        const rows = optOuts.map((item, idx) => ({
            'STT': idx + 1,
            'MSSV': sanitizeExcelCell(item.student?.code || ''),
            'Họ và tên': sanitizeExcelCell(item.student?.fullName || ''),
            'Lớp': sanitizeExcelCell(item.student?.studentProfile?.className || ''),
            'Lý do không tham gia': sanitizeExcelCell(item.reason || ''),
            'Trạng thái': statusLabelMap[item.status] || item.status,
            'Ghi chú xử lý': sanitizeExcelCell(item.reviewNote || ''),
            'Người xử lý': sanitizeExcelCell(item.reviewedBy?.fullName || ''),
            'Ngày gửi': item.createdAt ? new Date(item.createdAt).toLocaleDateString('vi-VN') : '',
        }));

        const headers = ['STT', 'MSSV', 'Họ và tên', 'Lớp', 'Lý do không tham gia', 'Trạng thái', 'Ghi chú xử lý', 'Người xử lý', 'Ngày gửi'];
        const buffer = createExcelBuffer(
            'DS_Khong_Tham_Gia',
            rows,
            [{ wch: 6 }, { wch: 15 }, { wch: 26 }, { wch: 14 }, { wch: 40 }, { wch: 22 }, { wch: 28 }, { wch: 22 }, { wch: 14 }],
            headers,
        );
        const safeCode = String(semester.code || semesterId).replace(/[^a-zA-Z0-9_-]/g, '_');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Danh_sach_khong_tham_gia_${safeCode}.xlsx"`);
        return res.send(buffer);
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getMyOptOutRequests,
    createOptOutRequest,
    withdrawOptOutRequest,
    listSemesterOptOutRequests,
    reviewOptOutRequest,
    bulkApproveOptOutRequests,
    exportOptOutAndRosterExcel,
};


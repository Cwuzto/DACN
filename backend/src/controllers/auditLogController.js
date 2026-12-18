const prisma = require('../config/database');
const {
    ExcelJS,
    buildStyledSheet,
    sendWorkbookAsResponse,
} = require('../utils/excelExport');

const MAX_EXPORT_ROWS = 5000;

function parseDateBoundary(rawValue, isEndOfDay = false) {
    if (!rawValue) return null;
    const str = String(rawValue).trim();
    if (!str) return null;
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(str);
    const parsed = new Date(isDateOnly ? `${str}T${isEndOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function buildAuditLogWhere(query = {}) {
    const where = {};
    const {
        search,
        userId,
        action,
        entityType,
        dateFrom,
        dateTo,
    } = query;

    if (userId !== undefined && userId !== null && String(userId).trim() !== '') {
        const parsedUserId = Number.parseInt(userId, 10);
        if (Number.isInteger(parsedUserId) && parsedUserId > 0) {
            where.userId = parsedUserId;
        }
    }

    if (action && String(action).trim() !== '' && String(action).trim() !== 'ALL') {
        where.action = String(action).trim();
    }

    if (entityType && String(entityType).trim() !== '' && String(entityType).trim() !== 'ALL') {
        where.entityType = String(entityType).trim();
    }

    const fromDate = parseDateBoundary(dateFrom, false);
    const toDate = parseDateBoundary(dateTo, true);
    if (fromDate || toDate) {
        where.createdAt = {};
        if (fromDate) where.createdAt.gte = fromDate;
        if (toDate) where.createdAt.lte = toDate;
    }

    if (search && String(search).trim() !== '') {
        const keyword = String(search).trim();
        where.OR = [
            { action: { contains: keyword, mode: 'insensitive' } },
            { entityType: { contains: keyword, mode: 'insensitive' } },
            { entityId: { contains: keyword, mode: 'insensitive' } },
            { user: { fullName: { contains: keyword, mode: 'insensitive' } } },
            { user: { code: { contains: keyword, mode: 'insensitive' } } },
            { user: { email: { contains: keyword, mode: 'insensitive' } } },
        ];
    }

    return where;
}

const listAuditLogs = async (req, res, next) => {
    try {
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
        const skip = (page - 1) * limit;

        const where = buildAuditLogWhere(req.query);

        const [
            total,
            items,
            entityTypeGroups,
            actionGroups,
            distinctActorGroups,
            latestRecord,
        ] = await Promise.all([
            prisma.auditLog.count({ where }),
            prisma.auditLog.findMany({
                where,
                include: {
                    user: {
                        select: {
                            id: true,
                            code: true,
                            fullName: true,
                            email: true,
                            role: true,
                        },
                    },
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                skip,
                take: limit,
            }),
            prisma.auditLog.findMany({
                select: { entityType: true },
                distinct: ['entityType'],
                orderBy: { entityType: 'asc' },
            }),
            prisma.auditLog.findMany({
                select: { action: true },
                distinct: ['action'],
                orderBy: { action: 'asc' },
            }),
            prisma.auditLog.findMany({
                where,
                select: { userId: true },
                distinct: ['userId'],
            }),
            prisma.auditLog.findFirst({
                where,
                select: { createdAt: true },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            }),
        ]);

        const entityTypes = entityTypeGroups.map((g) => g.entityType).filter(Boolean).sort((a, b) => a.localeCompare(b));
        const actions = actionGroups.map((g) => g.action).filter(Boolean).sort((a, b) => a.localeCompare(b));

        return res.status(200).json({
            success: true,
            data: {
                items,
                total,
                page,
                limit,
                totalPages: Math.max(1, Math.ceil(total / limit)),
                facets: {
                    entityTypes,
                    actions,
                },
                summary: {
                    total,
                    distinctActors: distinctActorGroups.length,
                    entityTypeCount: entityTypes.length,
                    latestCreatedAt: latestRecord?.createdAt || null,
                },
            },
        });
    } catch (error) {
        return next(error);
    }
};

const exportAuditLogsExcel = async (req, res, next) => {
    try {
        const where = buildAuditLogWhere(req.query);
        const logs = await prisma.auditLog.findMany({
            where,
            include: {
                user: {
                    select: {
                        id: true,
                        code: true,
                        fullName: true,
                        email: true,
                        role: true,
                    },
                },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: MAX_EXPORT_ROWS,
        });

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'DACN System';
        workbook.created = new Date();

        const columns = [
            { header: 'STT', key: 'stt', width: 8 },
            { header: 'Thời gian', key: 'createdAt', width: 22 },
            { header: 'Mã người dùng', key: 'userCode', width: 16 },
            { header: 'Họ và tên', key: 'userName', width: 24 },
            { header: 'Vai trò', key: 'userRole', width: 14 },
            { header: 'Hành động', key: 'action', width: 32 },
            { header: 'Loại đối tượng', key: 'entityType', width: 22 },
            { header: 'Mã đối tượng', key: 'entityId', width: 16 },
            { header: 'Địa chỉ IP', key: 'ipAddress', width: 18 },
            { header: 'Chi tiết (JSON)', key: 'details', width: 52 },
        ];

        const rows = logs.map((item, idx) => ({
            stt: idx + 1,
            createdAt: item.createdAt
                ? new Date(item.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
                : '',
            userCode: item.user?.code || '',
            userName: item.user?.fullName || '',
            userRole: item.user?.role || '',
            action: item.action || '',
            entityType: item.entityType || '',
            entityId: item.entityId || '',
            ipAddress: item.ipAddress || '',
            details: item.details ? JSON.stringify(item.details) : '',
        }));

        buildStyledSheet(workbook, 'NhatKyHeThong', columns, rows);
        return sendWorkbookAsResponse(res, workbook, `NhatKyHeThong_${Date.now()}.xlsx`);
    } catch (error) {
        return next(error);
    }
};

module.exports = {
    listAuditLogs,
    exportAuditLogsExcel,
    buildAuditLogWhere,
};


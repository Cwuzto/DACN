const prisma = require('../config/database');
const { safeNotifyMany } = require('../services/notificationService');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { PERMISSIONS } = require('../constants/permissions');
const {
    sanitizePortalHtml,
    normalizeSafeHttpUrl,
    assertSafePortalUrl,
} = require('../services/portalContentSanitizer');
const { storedAssetService } = require('../services/storedAssetService');
const { STORED_DOCUMENT_TYPES } = require('../storage/assetPolicyCatalog');

const ANNOUNCEMENT_ASSET_TYPES = [
    STORED_DOCUMENT_TYPES.PORTAL_DOCUMENT,
    STORED_DOCUMENT_TYPES.PORTAL_IMAGE,
    STORED_DOCUMENT_TYPES.PORTAL_TEMPLATE,
];

const sanitizeAnnouncementRecord = (ann) => {
    if (!ann) return ann;
    return {
        ...ann,
        ...(typeof ann.content === 'string' ? { content: sanitizePortalHtml(ann.content) } : {}),
        ...(ann.fileUrl ? { fileUrl: normalizeSafeHttpUrl(ann.fileUrl, { allowRelative: true }) || null } : {}),
    };
};

const notifyUsersForPublicAnnouncement = async (announcement) => {
    if (!announcement?.id || !announcement?.isPublished) return 0;

    const users = await prisma.user.findMany({
        where: { isActive: true },
        select: { id: true },
    });
    const userIds = users.map((u) => u.id).filter(Boolean);
    if (!userIds.length) return 0;

    const shortContent = typeof announcement.content === 'string' && announcement.content.trim()
        ? announcement.content.trim().slice(0, 220)
        : 'Viện vừa công bố bản tin/quyết định học vụ mới trên Cổng thông tin.';

    await safeNotifyMany(
        userIds.map((userId) => ({
            userId,
            title: `[Bản tin Portal] ${announcement.title}`,
            content: shortContent,
            type: 'SYSTEM',
            referenceUrl: '/#announcements',
            dedupeKey: `announcement-notify:${announcement.id}:u:${userId}`,
        })),
        'notifyUsersForPublicAnnouncement',
    );
    return userIds.length;
};

/**
 * Lấy danh sách thông báo công khai (kèm phân trang, lọc theo category, tìm kiếm)
 */
const getAnnouncements = async (req, res, next) => {
    try {
        const { category, search, page = 1, limit = 10, all } = req.query;
        const pageNumber = Math.max(1, parseInt(page, 10) || 1);
        const pageSize = Math.max(1, Math.min(50, parseInt(limit, 10) || 10));
        const skip = (pageNumber - 1) * pageSize;

        const where = {};

        const canManageAnnouncements = hasAnyCapability(req.user, [
            PERMISSIONS.PUBLIC_ANNOUNCEMENT_MANAGE,
            PERMISSIONS.PORTAL_CONTENT_MANAGE,
        ]);

        // Nếu không có quyền quản lý thông báo yêu cầu lấy 'all', chỉ hiển thị các bài isPublished = true
        if (all !== 'true' || !canManageAnnouncements) {
            where.isPublished = true;
        }

        if (category && category !== 'ALL') {
            where.category = category;
        }

        if (search) {
            where.OR = [
                { title: { contains: search, mode: 'insensitive' } },
                { content: { contains: search, mode: 'insensitive' } },
            ];
        }

        const [total, announcements] = await Promise.all([
            prisma.publicAnnouncement.count({ where }),
            prisma.publicAnnouncement.findMany({
                where,
                skip,
                take: pageSize,
                orderBy: [
                    { isPinned: 'desc' },
                    { createdAt: 'desc' },
                ],
                include: {
                    author: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                            role: true,
                        },
                    },
                },
            }),
        ]);

        res.json({
            success: true,
            data: announcements.map(sanitizeAnnouncementRecord),
            pagination: {
                page: pageNumber,
                limit: pageSize,
                total,
                totalPages: Math.ceil(total / pageSize),
            },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Lấy chi tiết một thông báo
 */
const getAnnouncementById = async (req, res, next) => {
    try {
        const { id } = req.params;
        const announcementId = parseInt(id, 10);

        if (Number.isNaN(announcementId)) {
            return res.status(400).json({
                success: false,
                message: 'ID thông báo không hợp lệ.',
            });
        }

        const announcement = await prisma.publicAnnouncement.findUnique({
            where: { id: announcementId },
            include: {
                author: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                    },
                },
            },
        });

        if (!announcement) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy thông báo.',
            });
        }

        const canManageAnnouncements = hasAnyCapability(req.user, [
            PERMISSIONS.PUBLIC_ANNOUNCEMENT_MANAGE,
            PERMISSIONS.PORTAL_CONTENT_MANAGE,
        ]);

        if (!announcement.isPublished && !canManageAnnouncements) {
            return res.status(403).json({
                success: false,
                message: 'Thông báo này chưa được công khai.',
            });
        }

        res.json({
            success: true,
            data: sanitizeAnnouncementRecord(announcement),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Tạo thông báo mới (Admin)
 */
const createAnnouncement = async (req, res, next) => {
    try {
        const { title, content, category, fileUrl, fileName, fileAssetId, isPinned, isPublished, notifyUsers } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Tiêu đề thông báo là bắt buộc.',
            });
        }

        if (content !== undefined && content !== null && typeof content !== 'string') {
            return res.status(400).json({
                success: false,
                message: 'Nội dung thông báo không hợp lệ.',
            });
        }

        let sanitizedFileUrl = null;
        if (fileUrl !== undefined && fileUrl !== null) {
            try {
                const validated = assertSafePortalUrl(fileUrl, 'URL tệp đính kèm', {
                    allowRelative: true,
                    allowHash: false,
                });
                sanitizedFileUrl = validated || null;
            } catch (urlError) {
                return res.status(urlError.statusCode || 400).json({
                    success: false,
                    message: 'URL tệp đính kèm không hợp lệ.',
                });
            }
        }

        const sanitizedContent = typeof content === 'string'
            ? (sanitizePortalHtml(content) || null)
            : null;

        const published = typeof isPublished === 'boolean' ? isPublished : true;
        const normalizedFileAssetId = fileAssetId ? String(fileAssetId).trim() : null;

        if (normalizedFileAssetId) {
            if (!req.user?.id) {
                return res.status(403).json({
                    success: false,
                    message: 'Không xác định được người dùng thực hiện gắn tệp.',
                });
            }
            try {
                await storedAssetService.assertPortalAssetAccess({
                    assetId: normalizedFileAssetId,
                    actorId: req.user.id,
                    expectedDocumentTypes: ANNOUNCEMENT_ASSET_TYPES,
                });
            } catch (assetError) {
                if (assetError?.statusCode) {
                    return res.status(assetError.statusCode).json({
                        success: false,
                        code: assetError.code,
                        message: assetError.message,
                    });
                }
                throw assetError;
            }
        }

        if (normalizedFileAssetId && published) {
            await prisma.storedAsset.updateMany({
                where: {
                    id: normalizedFileAssetId,
                    documentType: { in: ANNOUNCEMENT_ASSET_TYPES },
                    status: { in: ['ACTIVE', 'STAGED'] },
                    bucket: { in: ['CONG_KHAI', 'TAM'] },
                },
                data: {
                    bucket: 'CONG_KHAI',
                    visibility: 'PUBLIC',
                    status: 'ACTIVE',
                },
            });
        }

        const newAnnouncement = await prisma.publicAnnouncement.create({
            data: {
                title: title.trim(),
                content: sanitizedContent,
                category: category || 'ANNOUNCEMENT',
                fileUrl: sanitizedFileUrl,
                fileName: fileName || null,
                fileAssetId: normalizedFileAssetId,
                isPinned: typeof isPinned === 'boolean' ? isPinned : false,
                isPublished: published,
                authorId: req.user?.id || null,
            },
            include: {
                author: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                    },
                },
            },
        });

        let notifiedCount = 0;
        if (published && notifyUsers === true) {
            notifiedCount = await notifyUsersForPublicAnnouncement(newAnnouncement);
        }

        res.status(201).json({
            success: true,
            message: 'Tạo thông báo thành công.',
            data: newAnnouncement,
            meta: { notifiedCount },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Cập nhật thông báo (Admin)
 */
const updateAnnouncement = async (req, res, next) => {
    try {
        const { id } = req.params;
        const announcementId = parseInt(id, 10);

        if (Number.isNaN(announcementId)) {
            return res.status(400).json({
                success: false,
                message: 'ID thông báo không hợp lệ.',
            });
        }

        const existing = await prisma.publicAnnouncement.findUnique({
            where: { id: announcementId },
        });

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy thông báo cần sửa.',
            });
        }

        const { title, content, category, fileUrl, fileName, fileAssetId, isPinned, isPublished, notifyUsers } = req.body;

        if (title !== undefined && (typeof title !== 'string' || !title.trim())) {
            return res.status(400).json({
                success: false,
                message: 'Tiêu đề thông báo không hợp lệ.',
            });
        }

        let sanitizedContent;
        if (content !== undefined) {
            if (content === null) {
                sanitizedContent = null;
            } else if (typeof content === 'string') {
                sanitizedContent = sanitizePortalHtml(content);
            } else {
                return res.status(400).json({
                    success: false,
                    message: 'Nội dung thông báo không hợp lệ.',
                });
            }
        }

        let sanitizedFileUrl;
        if (fileUrl !== undefined) {
            if (fileUrl === null) {
                sanitizedFileUrl = null;
            } else {
                try {
                    const validated = assertSafePortalUrl(fileUrl, 'URL tệp đính kèm', {
                        allowRelative: true,
                        allowHash: false,
                    });
                    sanitizedFileUrl = validated || null;
                } catch (urlError) {
                    return res.status(urlError.statusCode || 400).json({
                        success: false,
                        message: 'URL tệp đính kèm không hợp lệ.',
                    });
                }
            }
        }

        const willBePublished = typeof isPublished === 'boolean' ? isPublished : existing.isPublished;
        const targetAssetId = fileAssetId !== undefined
            ? (fileAssetId ? String(fileAssetId).trim() : null)
            : existing.fileAssetId;

        if (targetAssetId && (fileAssetId !== undefined || willBePublished)) {
            if (!req.user?.id) {
                return res.status(403).json({
                    success: false,
                    message: 'Không xác định được người dùng thực hiện gắn tệp.',
                });
            }
            try {
                await storedAssetService.assertPortalAssetAccess({
                    assetId: targetAssetId,
                    actorId: req.user.id,
                    expectedDocumentTypes: ANNOUNCEMENT_ASSET_TYPES,
                });
            } catch (assetError) {
                if (assetError?.statusCode) {
                    return res.status(assetError.statusCode).json({
                        success: false,
                        code: assetError.code,
                        message: assetError.message,
                    });
                }
                throw assetError;
            }
        }

        if (willBePublished && targetAssetId) {
            await prisma.storedAsset.updateMany({
                where: {
                    id: targetAssetId,
                    documentType: { in: ANNOUNCEMENT_ASSET_TYPES },
                    status: { in: ['ACTIVE', 'STAGED'] },
                    bucket: { in: ['CONG_KHAI', 'TAM'] },
                },
                data: {
                    bucket: 'CONG_KHAI',
                    visibility: 'PUBLIC',
                    status: 'ACTIVE',
                },
            });
        }

        const updated = await prisma.publicAnnouncement.update({
            where: { id: announcementId },
            data: {
                ...(title !== undefined && { title: title.trim() }),
                ...(content !== undefined && { content: sanitizedContent }),
                ...(category !== undefined && { category }),
                ...(fileUrl !== undefined && { fileUrl: sanitizedFileUrl }),
                ...(fileName !== undefined && { fileName }),
                ...(fileAssetId !== undefined && { fileAssetId: targetAssetId }),
                ...(typeof isPinned === 'boolean' && { isPinned }),
                ...(typeof isPublished === 'boolean' && { isPublished }),
                updatedAt: new Date(),
            },
            include: {
                author: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                    },
                },
            },
        });

        let notifiedCount = 0;
        if (updated.isPublished && notifyUsers === true) {
            notifiedCount = await notifyUsersForPublicAnnouncement(updated);
        }

        res.json({
            success: true,
            message: 'Cập nhật thông báo thành công.',
            data: updated,
            meta: { notifiedCount },
        });
    } catch (error) {
        next(error);
    }
};

/**
 * Xóa thông báo (Admin)
 */
const deleteAnnouncement = async (req, res, next) => {
    try {
        const { id } = req.params;
        const announcementId = parseInt(id, 10);

        if (Number.isNaN(announcementId)) {
            return res.status(400).json({
                success: false,
                message: 'ID thông báo không hợp lệ.',
            });
        }

        const existing = await prisma.publicAnnouncement.findUnique({
            where: { id: announcementId },
        });

        if (!existing) {
            return res.status(404).json({
                success: false,
                message: 'Không tìm thấy thông báo cần xóa.',
            });
        }

        await prisma.publicAnnouncement.delete({
            where: { id: announcementId },
        });

        res.json({
            success: true,
            message: 'Xóa thông báo thành công.',
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    getAnnouncements,
    getAnnouncementById,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
};

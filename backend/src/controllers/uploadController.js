const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const UploadService = require('../services/uploadService');
const prisma = require('../config/database');
const { inspectFile, FileInspectionError } = require('../storage/fileInspector');

const STUDENT_ALLOWED_FOLDERS = new Set(['submissions', 'avatars']);

const normalizeMime = (mime) => {
    const normalized = String(mime || '').toLowerCase().trim();
    if (normalized === 'image/jpg') return 'image/jpeg';
    if (normalized === 'application/x-zip-compressed') return 'application/zip';
    return normalized;
};

const normalizeFolderSegment = (value = 'unknown') => String(value)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'unknown';

const buildSubmissionFolder = async (req) => {
    const taskId = parseInt(req.body.taskId, 10);
    if (!Number.isInteger(taskId) || taskId <= 0) {
        return 'submissions/unmapped';
    }

    const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
            registration: {
                include: {
                    student: { select: { id: true, code: true } },
                    topic: {
                        include: {
                            semester: { select: { name: true } },
                            projectCatalog: { select: { name: true } },
                        },
                    },
                },
            },
        },
    });

    if (!task) {
        const error = new Error('Task khong ton tai.');
        error.statusCode = 404;
        throw error;
    }

    const { hasAnyCapability } = require('../auth/capabilityResolver');
    const { PERMISSIONS } = require('../constants/permissions');
    const hasOversight = hasAnyCapability(req.user, [PERMISSIONS.PROJECT_OVERSIGHT_MANAGE]);
    if (!hasOversight && task.registration?.studentId !== req.user.id) {
        const error = new Error('Ban khong co quyen upload file cho task nay.');
        error.statusCode = 403;
        throw error;
    }

    const semesterName = normalizeFolderSegment(task.registration?.topic?.semester?.name || `semester-${task.registration?.semesterId || 'na'}`);
    const projectName = normalizeFolderSegment(task.registration?.topic?.projectCatalog?.name || 'unknown-project');
    const studentCode = normalizeFolderSegment(task.registration?.student?.code || `student-${task.registration?.studentId || 'na'}`);
    const taskLabel = normalizeFolderSegment(`task-${taskId}`);

    return `submissions/${semesterName}/${projectName}/${studentCode}/${taskLabel}`;
};

const uploadFile = async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Vui long chon mot file de upload.',
            });
        }

        const requestedFolder = req.body.folder || 'general';
        const { hasAnyCapability } = require('../auth/capabilityResolver');
        const { PERMISSIONS } = require('../constants/permissions');
        const canUploadArbitraryFolder = hasAnyCapability(req.user, [
            PERMISSIONS.PORTAL_CONTENT_MANAGE,
            PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        ]);
        if (!canUploadArbitraryFolder && !STUDENT_ALLOWED_FOLDERS.has(requestedFolder)) {
            return res.status(403).json({
                success: false,
                message: 'Bạn không có quyền tải tệp vào thư mục này.',
            });
        }
        const folder = requestedFolder === 'submissions'
            ? await buildSubmissionFolder(req)
            : requestedFolder;

        let fileBuffer = req.file.buffer;
        if (!fileBuffer && req.file.path) {
            try {
                fileBuffer = await fs.promises.readFile(req.file.path);
            } catch (_err) {
                return res.status(400).json({
                    success: false,
                    message: 'Không thể đọc tệp đã tải lên từ đĩa.',
                });
            }
        }

        if (!fileBuffer || !Buffer.isBuffer(fileBuffer)) {
            return res.status(400).json({
                success: false,
                message: 'Nội dung tệp không hợp lệ hoặc không tìm thấy dữ liệu tệp.',
            });
        }

        let inspectionPath = req.file.path;
        let createdTempPath = null;
        if (!inspectionPath) {
            const ext = path.extname(req.file.originalname || '').toLowerCase();
            createdTempPath = path.join(os.tmpdir(), `legacy-upload-${Date.now()}-${crypto.randomUUID()}${ext}`);
            await fs.promises.writeFile(createdTempPath, fileBuffer);
            inspectionPath = createdTempPath;
        }

        let inspected;
        try {
            inspected = await inspectFile({
                path: inspectionPath,
                originalName: req.file.originalname,
                declaredMime: req.file.mimetype,
            });
        } catch (err) {
            if (err instanceof FileInspectionError || err.name === 'FileInspectionError') {
                const statusCode = err.code === 'ASSET_FORMAT_UNKNOWN' || err.code === 'ASSET_MIME_NOT_ALLOWED'
                    ? 415
                    : (err.statusCode || 400);
                return res.status(statusCode).json({
                    success: false,
                    code: err.code || 'ASSET_INSPECTION_FAILED',
                    message: err.message,
                });
            }
            throw err;
        } finally {
            if (createdTempPath) {
                await fs.promises.unlink(createdTempPath).catch(() => {});
            }
        }

        const normalizedDeclared = normalizeMime(req.file.mimetype);
        const normalizedDetected = normalizeMime(inspected.detectedMime);
        if (
            normalizedDeclared &&
            normalizedDeclared !== 'application/octet-stream' &&
            normalizedDetected &&
            normalizedDeclared !== normalizedDetected
        ) {
            return res.status(415).json({
                success: false,
                code: 'ASSET_MIME_MISMATCH',
                message: `Nội dung tệp (${normalizedDetected}) không khớp với định dạng khai báo (${normalizedDeclared}).`,
            });
        }

        const result = await UploadService.uploadBuffer(
            fileBuffer,
            folder,
            inspected.detectedMime || req.file.mimetype,
            req.file.originalname,
        );

        res.json({
            success: true,
            message: 'Tai file len thanh cong.',
            data: {
                url: result.secure_url,
                publicId: result.public_id,
                format: result.format,
                bytes: result.bytes,
                bucket: result.bucket,
                folder,
                originalName: req.file.originalname,
            },
        });
    } catch (error) {
        next(error);
    }
};

module.exports = {
    uploadFile,
};

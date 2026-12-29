const prisma = require('../config/database');
const { PERMISSIONS } = require('../constants/permissions');
const { hasAnyCapability } = require('../auth/capabilityResolver');
const { auditLog } = require('../services/auditLogService');
const { safeNotify, safeNotifyMany } = require('../services/notificationService');
const defenseDossierService = require('../services/defenseDossierService');
const archivalWorkflowService = require('../services/archivalWorkflowService');
const defenseAndArchivalSweepService = require('../services/defenseAndArchivalSweepService');
const archiveExportService = require('../services/archiveExportService');
const { WorkflowTransitionError } = require('../services/registrationTransitionService');
const { storedAssetService } = require('../services/storedAssetService');
const { STORAGE_BUCKETS } = require('../config/storageConfig');

const validateArchiveAssetUrls = async (urls, { registrationId, actorId }) => {
    for (const candidateUrl of urls) {
        if (!candidateUrl || typeof candidateUrl !== 'string') continue;
        const match = candidateUrl.trim().match(/^\/api\/assets\/([a-zA-Z0-9-]+)\/download(?:\?|$|#)/i);
        if (!match) continue;
        const asset = await storedAssetService.assertAssetAccess({
            assetId: match[1],
            actorId,
            expectedBucket: STORAGE_BUCKETS.ACADEMIC,
        });
        if (asset.registrationId != null && Number(asset.registrationId) !== Number(registrationId)) {
            const err = new Error('Tài sản số không thuộc hồ sơ đăng ký này.');
            err.statusCode = 403;
            err.code = 'ASSET_REGISTRATION_MISMATCH';
            throw err;
        }
    }
};
const { buildArchiveDeadlineSummary, computeDefenseTimeWindows } = require('../utils/defenseTimeWindowUtils');
const { isSafeAttachmentUrl } = require('../utils/urlValidator');

const parsePositiveInt = (value) => {
    const parsed = parseInt(value, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

const getLetterGrade = (score) => {
    if (score === null || score === undefined) return { letter: 'N/A', text: 'Chưa có điểm' };
    const num = Number(score);
    if (num >= 8.5) return { letter: 'A', text: 'Xuất sắc / Giỏi' };
    if (num >= 7.0) return { letter: 'B', text: 'Khá' };
    if (num >= 5.5) return { letter: 'C', text: 'Trung bình' };
    if (num >= 4.0) return { letter: 'D', text: 'Đạt' };
    return { letter: 'F', text: 'Không đạt' };
};

const hasPermission = (user, permissionCode) => (user.permissions || []).includes(permissionCode);

const hasInstituteArchiveScope = (user) => (
    hasPermission(user, PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW)
    || hasPermission(user, PERMISSIONS.ARCHIVE_WINDOW_MANAGE)
    || hasPermission(user, PERMISSIONS.ARCHIVE_EXPORT)
    || hasPermission(user, PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN)
    || hasPermission(user, PERMISSIONS.VIEW_PROJECT_OVERSIGHT)
    || (
        hasPermission(user, PERMISSIONS.FINAL_DOCUMENT_REVIEW)
        && hasPermission(user, PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH)
    )
);

const canAccessRegistrationArchive = (user, registration) => {
    const registrationStudentId = registration.studentId ?? registration.student?.id;
    const isOwner = Boolean(user?.id && registrationStudentId === user.id && (user.role === 'STUDENT' || hasPermission(user, PERMISSIONS.VIEW_MY_REGISTRATION)));
    const isMentor = registration.topic?.mentorId === user.id
        && hasPermission(user, PERMISSIONS.FINAL_DOCUMENT_REVIEW);
    return isOwner || isMentor || hasInstituteArchiveScope(user);
};

const isResultPublished = async (registration) => {
    if (Array.isArray(registration.resultPublicationItems) && registration.resultPublicationItems.length > 0) {
        return registration.resultPublicationItems.some((item) => {
            const pub = item.publication;
            if (!pub) return false;
            const validSemester = !registration.semesterId || !pub.semesterId || registration.semesterId === pub.semesterId;
            const validType = ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'].includes(pub.type);
            return validSemester && validType;
        });
    }

    if (prisma.resultPublicationItem?.findFirst) {
        try {
            const item = await prisma.resultPublicationItem.findFirst({
                where: {
                    registrationId: registration.id,
                    publication: {
                        type: { in: ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'] },
                    },
                },
                include: { publication: true },
            });
            if (item && item.publication) {
                const validSemester = !registration.semesterId || !item.publication.semesterId || registration.semesterId === item.publication.semesterId;
                const validType = ['INITIAL', 'SUPPLEMENTARY', 'CORRECTION'].includes(item.publication.type);
                return validSemester && validType;
            }
        } catch (_) {
            return false;
        }
    }

    return false;
};

// 1. Lay thong tin ho so luu chieu cua 1 de tai
const getArchiveByRegistration = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                student: { select: { id: true, fullName: true, code: true, email: true, department: true } },
                topic: {
                    include: {
                        mentor: { select: { id: true, fullName: true, code: true, email: true, academicTitle: true } },
                        semester: { select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true } },
                        projectCatalog: { select: { id: true, name: true } },
                    },
                },
                semester: { select: { id: true, name: true, startDate: true, endDate: true, defenseDate: true } },
                defenseResult: true,
                defenseCouncil: { select: { id: true, name: true, defenseDate: true, location: true } },
                council: { select: { id: true, name: true, defenseDate: true, location: true } },
                archive: {
                    include: {
                        reviewer: { select: { id: true, fullName: true, code: true, role: true } },
                        documentVersions: {
                            orderBy: { versionNumber: 'desc' },
                        },
                    },
                },
                resultPublicationItems: {
                    include: {
                        publication: { select: { id: true, semesterId: true, type: true, publishedAt: true } },
                    },
                    orderBy: { createdAt: 'desc' },
                },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        if (!canAccessRegistrationArchive(req.user, registration)) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập hồ sơ lưu chiểu này.' });
        }

        const registrationStudentId = registration.studentId ?? registration.student?.id;
        const isOwner = Boolean(req.user?.id && registrationStudentId === req.user.id && (req.user.role === 'STUDENT' || hasPermission(req.user, PERMISSIONS.VIEW_MY_REGISTRATION)));

        // C04, SEC-12: Mask defenseResult for student until result is officially promulgated
        const responseRegistration = { ...registration };
        if (isOwner) {
            const published = await isResultPublished(registration);
            if (!published) {
                responseRegistration.defenseResult = null;
            }
        }
        delete responseRegistration.resultPublicationItems;

        const archiveData = registration.archive;
        const phase = archiveData?.phase || (archiveData ? 'POST_DEFENSE' : null);
        const preDefenseDocuments = archiveData ? {
            reportFileUrl: archiveData.reportFileUrl || null,
            reportFileName: archiveData.reportFileName || null,
            slideFileUrl: archiveData.slideFileUrl || null,
            slideFileName: archiveData.slideFileName || null,
            sourceCodeUrl: archiveData.sourceCodeUrl || null,
            notes: archiveData.summary || null,
        } : null;
        const postDefenseDocuments = archiveData?.phase === 'POST_DEFENSE' ? {
            reportFileUrl: archiveData.reportFileUrl || null,
            reportFileName: archiveData.reportFileName || null,
            slideFileUrl: archiveData.slideFileUrl || null,
            slideFileName: archiveData.slideFileName || null,
            sourceCodeUrl: archiveData.sourceCodeUrl || null,
            demoVideoUrl: archiveData.demoVideoUrl || null,
            bm03FileUrl: archiveData.bm03FileUrl || null,
            bm04FileUrl: archiveData.bm04FileUrl || null,
            summary: archiveData.summary || null,
        } : null;

        const archiveSummary = buildArchiveDeadlineSummary(registration, archiveData);

        const dossierFiles = (archiveData?.documentVersions || []).map((dv) => ({
            id: dv.id,
            docType: dv.documentType,
            documentType: dv.documentType,
            fileName: dv.fileName,
            fileUrl: dv.fileUrl || dv.demoVideoExternalUrl,
            versionNumber: dv.versionNumber,
            version: dv.versionNumber,
            checksumSha256: dv.checksumSha256 || dv.checksum || null,
            assetId: dv.assetId || null,
            uploadedAt: dv.uploadedAt,
        }));

        res.json({
            success: true,
            data: {
                registration: responseRegistration,
                archive: archiveData ? {
                    ...archiveData,
                    softPreparationDeadlineAt: archiveData.softPreparationDeadlineAt || archiveSummary.timeWindows.softPreparationDeadlineAt,
                    defenseSnapshotAt: archiveData.defenseSnapshotAt || archiveSummary.timeWindows.defenseSnapshotAt,
                    windowClosesAt: archiveData.windowClosesAt || archiveSummary.timeWindows.windowClosesAt,
                    timeWindows: archiveSummary.timeWindows,
                    phase,
                    dossierFiles,
                    documents: dossierFiles,
                } : null,
                phase,
                preDefenseDocuments,
                postDefenseDocuments,
                timeWindows: archiveSummary.timeWindows,
                missingTypes: archiveSummary.missingTypes,
                submittedCount: archiveSummary.submittedCount,
                totalRequired: archiveSummary.totalRequired,
                isComplete: archiveSummary.isComplete,
                isSoftDeadlinePast: archiveSummary.isSoftDeadlinePast,
                isWindowClosed: archiveSummary.isWindowClosed,
            },
        });
    } catch (error) {
        next(error);
    }
};

// 2. Sinh vien nop hoac cap nhat ho so luu chieu
const submitArchive = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                topic: true,
                defenseResult: true,
                defenseCouncil: true,
                council: true,
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký.' });
        }

        const { role, id: userId } = req.user;
        const isOwner = role === 'STUDENT' && registration.studentId === userId;

        if (!isOwner) {
            return res.status(403).json({ success: false, message: 'Chỉ sinh viên sở hữu đề tài mới được nộp hồ sơ lưu chiểu.' });
        }

        // Điểm khóa không phải là kết quả chính thức; chỉ outcome đã duyệt đạt
        // (hoặc bản ghi legacy DEFENDED) mới được nộp lưu chiểu; hồ sơ đã COMPLETED bị khóa bất biến.
        if (registration.status === 'COMPLETED') {
            return res.status(409).json({
                success: false,
                code: 'ARCHIVE_ALREADY_COMPLETED',
                message: 'Hồ sơ đã hoàn tất và ký xác nhận, không thể chỉnh sửa hoặc nộp lại.',
            });
        }

        const hasPassedDefense = ['DEFENSE_PASSED', 'DEFENDED'].includes(registration.status);

        if (!hasPassedDefense) {
            return res.status(400).json({
                success: false,
                message: 'Đề tài chưa có kết quả bảo vệ ĐẠT đã được phê duyệt để nộp hồ sơ lưu chiểu.',
            });
        }

        const existingArchive = await prisma.projectArchive?.findUnique?.({
            where: { registrationId },
            select: { windowClosedAt: true, windowClosesAt: true },
        });
        if (existingArchive?.windowClosedAt) {
            return res.status(400).json({
                success: false,
                code: 'ARCHIVE_WINDOW_CLOSED',
                message: 'Cửa sổ nộp hồ sơ lưu chiểu (15 ngày) đã đóng.',
            });
        }
        const defenseDate = registration.defenseCouncil?.defenseDate || registration.council?.defenseDate || null;
        const windows = defenseDate ? computeDefenseTimeWindows(defenseDate) : null;
        const effectiveClosesAt = existingArchive?.windowClosesAt || windows?.windowClosesAt || null;
        if (effectiveClosesAt && new Date() >= new Date(effectiveClosesAt)) {
            return res.status(400).json({
                success: false,
                code: 'ARCHIVE_WINDOW_CLOSED',
                message: 'Đã quá hạn 15 ngày kể từ ngày bảo vệ, không thể nộp hồ sơ lưu chiểu.',
            });
        }

        const {
            reportFileUrl,
            reportFileName,
            reportWordFileUrl,
            reportWordFileName,
            reportPdfFileUrl,
            reportPdfFileName,
            slideFileUrl,
            slideFileName,
            sourceCodeUrl,
            demoVideoUrl,
            bm03FileUrl,
            bm04FileUrl,
            summary,
        } = req.body;

        const effectivePdfUrl = reportPdfFileUrl || reportFileUrl;
        const effectivePdfName = reportPdfFileName || reportFileName;

        if (!effectivePdfUrl && !reportWordFileUrl && !slideFileUrl && !sourceCodeUrl && !demoVideoUrl) {
            return res.status(400).json({
                success: false,
                message: 'Vui lòng cung cấp ít nhất một tài liệu lưu chiểu (Word, PDF, Slide hoặc link Video demo).',
            });
        }

        for (const candidateUrl of [effectivePdfUrl, reportWordFileUrl, slideFileUrl, sourceCodeUrl, bm03FileUrl, bm04FileUrl]) {
            if (candidateUrl && !isSafeAttachmentUrl(candidateUrl)) {
                return res.status(400).json({
                    success: false,
                    code: 'INVALID_ARCHIVE_URL',
                    message: 'Đường dẫn tài liệu lưu chiểu không hợp lệ.',
                });
            }
        }

        if (demoVideoUrl && !isSafeAttachmentUrl(demoVideoUrl)) {
            return res.status(400).json({
                success: false,
                code: 'INVALID_DEMO_VIDEO_URL',
                message: 'Link video demo không hợp lệ.',
            });
        }

        try {
            await validateArchiveAssetUrls(
                [effectivePdfUrl, reportWordFileUrl, slideFileUrl, sourceCodeUrl, demoVideoUrl, bm03FileUrl, bm04FileUrl],
                { registrationId, actorId: req.user.id },
            );
        } catch (err) {
            return res.status(err.statusCode || 403).json({
                success: false,
                code: err.code || 'ASSET_ACCESS_DENIED',
                message: err.message,
            });
        }

        const archive = await prisma.projectArchive.upsert({
            where: { registrationId },
            update: {
                phase: 'POST_DEFENSE',
                reportFileUrl: effectivePdfUrl || undefined,
                reportFileName: effectivePdfName || undefined,
                reportWordFileUrl: reportWordFileUrl || undefined,
                reportWordFileName: reportWordFileName || undefined,
                reportPdfFileUrl: effectivePdfUrl || undefined,
                reportPdfFileName: effectivePdfName || undefined,
                slideFileUrl: slideFileUrl || undefined,
                slideFileName: slideFileName || undefined,
                sourceCodeUrl: sourceCodeUrl || undefined,
                demoVideoUrl: demoVideoUrl || undefined,
                bm03FileUrl: bm03FileUrl || undefined,
                bm04FileUrl: bm04FileUrl || undefined,
                summary: summary !== undefined ? summary : undefined,
                status: 'SUBMITTED',
                submittedAt: new Date(),
                reviewerNotes: null,
            },
            create: {
                registrationId,
                phase: 'POST_DEFENSE',
                reportFileUrl: effectivePdfUrl,
                reportFileName: effectivePdfName,
                reportWordFileUrl,
                reportWordFileName,
                reportPdfFileUrl: effectivePdfUrl,
                reportPdfFileName: effectivePdfName,
                slideFileUrl,
                slideFileName,
                sourceCodeUrl,
                demoVideoUrl,
                bm03FileUrl,
                bm04FileUrl,
                summary,
                status: 'SUBMITTED',
                submittedAt: new Date(),
            },
            include: {
                reviewer: { select: { id: true, fullName: true, role: true } },
            },
        });

        // Tao thong bao cho GVHD
        if (registration.topic?.mentorId) {
            await safeNotify({
                userId: registration.topic.mentorId,
                type: 'SUBMISSION',
                title: 'Sinh viên đã nộp hồ sơ lưu chiểu',
                content: `Sinh viên đã nộp hồ sơ lưu chiểu cho đề tài "${registration.topic.title}". Vui lòng kiểm tra và nghiệm thu.`,
                referenceUrl: '/lecturer/progress',
            }, 'archive_submit_mentor');
        }

        res.json({
            success: true,
            message: 'Đã nộp hồ sơ lưu chiểu thành công! Hồ sơ đang chờ Giảng viên hướng dẫn nghiệm thu.',
            data: archive,
        });
    } catch (error) {
        next(error);
    }
};

// 3. GVHD hoac Admin nghiem thu ho so luu chieu
const reviewArchive = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const { decision, reviewerNotes } = req.body;
        if (!['APPROVED', 'REVISION_REQUIRED'].includes(decision)) {
            return res.status(400).json({ success: false, message: 'Quyết định nghiệm thu phải là APPROVED hoặc REVISION_REQUIRED.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                topic: true,
                archive: true,
                defenseResult: true,
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký.' });
        }

        if (!registration.archive) {
            return res.status(400).json({ success: false, message: 'Sinh viên chưa nộp hồ sơ lưu chiểu.' });
        }

        const { id: userId } = req.user;
        const isMentor = registration.topic?.mentorId === userId;
        const isInstituteReviewer = hasInstituteArchiveScope(req.user);

        if (!isMentor && !isInstituteReviewer) {
            return res.status(403).json({ success: false, message: 'Chỉ GVHD hoặc Admin mới có quyền nghiệm thu hồ sơ lưu chiểu.' });
        }

        const isApproved = decision === 'APPROVED';

        if (isApproved) {
            // C02: Nghiêm cấm nghiệm thu và chuyển sang COMPLETED khi hồ sơ không ở DEFENSE_PASSED
            if (registration.status !== 'DEFENSE_PASSED') {
                return res.status(403).json({
                    success: false,
                    code: 'CANNOT_COMPLETE_FAILED_DEFENSE',
                    message: 'Chỉ hồ sơ bảo vệ thành công (DEFENSE_PASSED) mới được nghiệm thu và hoàn thành đề tài.',
                });
            }

            // INV-06: Không chuyển đề tài bảo vệ không đạt (điểm < 5.0) sang COMPLETED
            const finalScore = registration.defenseResult?.finalScore;
            if (finalScore !== null && finalScore !== undefined && Number(finalScore) < 5.0) {
                return res.status(403).json({
                    success: false,
                    code: 'CANNOT_COMPLETE_FAILED_DEFENSE',
                    message: 'Đề tài có điểm bảo vệ dưới 5.0 (không đạt), không thể nghiệm thu hoàn tất đồ án.',
                });
            }
        }

        const updatedArchive = await prisma.$transaction(async (tx) => {
            const archive = await tx.projectArchive.update({
                where: { registrationId },
                data: {
                    status: isApproved ? 'MENTOR_APPROVED' : 'REVISION_REQUIRED',
                    reviewedBy: userId,
                    reviewedAt: new Date(),
                    reviewerNotes: reviewerNotes || null,
                    mentorReviewStatus: isApproved ? 'APPROVED' : 'REVISION_REQUIRED',
                    mentorReviewedById: userId,
                    mentorReviewedAt: new Date(),
                    mentorReviewNotes: reviewerNotes || null,
                },
                include: {
                    reviewer: { select: { id: true, fullName: true, code: true, role: true } },
                },
            });

            // TUYỆT ĐỐI KHÔNG gán trực tiếp status: 'COMPLETED'.
            // Khi GVHD nghiệm thu đạt, chuyển tiếp hồ sơ sang bước thẩm định lưu chiểu Thư ký & ký Giám đốc chương trình.
            // Hồ sơ bảo vệ tiếp tục giữ nguyên DEFENSE_PASSED cho đến khi có chữ ký Giám đốc chương trình.

            return archive;
        });

        // Gui thong bao cho sinh vien
        await safeNotify({
            userId: registration.studentId,
            type: 'APPROVAL',
            title: isApproved ? 'Hồ sơ lưu chiểu đã được GVHD nghiệm thu' : 'Yêu cầu chỉnh sửa hồ sơ lưu chiểu',
            content: isApproved
                ? `Chúc mừng! Hồ sơ lưu chiểu đề tài "${registration.topic.title}" đã được GVHD nghiệm thu chuyên môn và chuyển tiếp sang bước thẩm định lưu chiểu Thư ký & ký Giám đốc chương trình để hoàn tất (COMPLETED).`
                : `Hồ sơ lưu chiểu đề tài "${registration.topic.title}" cần chỉnh sửa: ${reviewerNotes || 'Vui lòng cập nhật lại tài liệu theo dặn dò của GVHD.'}`,
            referenceUrl: '/student/grades',
        }, 'archive_mentor_review_student');

        res.json({
            success: true,
            message: isApproved
                ? 'Đã nghiệm thu hồ sơ lưu chiểu thành công! Chuyển tiếp thẩm định Thư ký & ký Giám đốc chương trình để hoàn tất (COMPLETED).'
                : 'Đã gửi yêu cầu chỉnh sửa hồ sơ lưu chiểu cho sinh viên.',
            data: updatedArchive,
        });
    } catch (error) {
        next(error);
    }
};

// 4. Danh sach Kho luu chieu toan khoa (2-way reconciliation)
const getAllArchives = async (req, res, next) => {
    try {
        const {
            semesterId,
            councilId,
            status,
            search,
            includeUnsubmitted,
            page = 1,
            limit = 20,
        } = req.query;

        const data = await archivalWorkflowService.getReconciledArchives({
            user: req.user,
            semesterId,
            councilId,
            status,
            search,
            includeUnsubmitted,
            page,
            limit,
            paginate: true,
        });

        res.json({
            success: true,
            data,
        });
    } catch (error) {
        next(error);
    }
};

// 5. Trich xuat Giay Xac Nhan Hoan Thanh Do An (Clearance Certificate)
const getClearanceCertificate = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            include: {
                student: { select: { id: true, fullName: true, code: true, department: true, email: true } },
                topic: {
                    include: {
                        mentor: { select: { id: true, fullName: true, code: true, academicTitle: true } },
                        semester: { select: { id: true, name: true, startDate: true, endDate: true } },
                        projectCatalog: { select: { id: true, name: true } },
                    },
                },
                defenseResult: true,
                defenseCouncil: {
                    include: {
                        members: {
                            include: { lecturer: { select: { fullName: true, academicTitle: true } } },
                        },
                    },
                },
                archive: {
                    include: {
                        reviewer: { select: { fullName: true, code: true, academicTitle: true, role: true } },
                        certificateSignedBy: { select: { fullName: true, code: true, academicTitle: true, role: true } },
                    },
                },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy thông tin đăng ký.' });
        }

        if (!canAccessRegistrationArchive(req.user, registration)) {
            return res.status(403).json({ success: false, message: 'Bạn không có quyền truy cập giấy xác nhận này.' });
        }

        const archive = registration.archive;
        const isApproved = ['APPROVED', 'COMPLETED'].includes(archive?.status) || registration.status === 'COMPLETED';

        if (!isApproved) {
            return res.status(400).json({
                success: false,
                message: 'Đề tài chưa được nghiệm thu hồ sơ lưu chiểu chính thức để cấp Giấy xác nhận.',
            });
        }

        const { generateCertificateVerificationHash } = require('../services/archivalWorkflowService');
        const isMentor = registration.topic?.mentorId === req.user?.id
            && hasPermission(req.user, PERMISSIONS.FINAL_DOCUMENT_REVIEW);
        const canViewUnpublishedScore = hasInstituteArchiveScope(req.user) || isMentor;
        const resultPublished = canViewUnpublishedScore ? true : await isResultPublished(registration);
        const canExposeScore = canViewUnpublishedScore || resultPublished;
        const finalScore = canExposeScore ? (registration.defenseResult?.finalScore ?? null) : null;
        const gradeInfo = canExposeScore
            ? getLetterGrade(finalScore)
            : { letter: 'N/A', text: 'Chưa công bố' };
        const year = new Date().getFullYear();
        const certCode = archive?.certificateNumber || `TDMU-DA-CERT-${year}-${String(registration.id).padStart(5, '0')}`;
        const issueDate = archive?.certificateSignedAt || archive?.reviewedAt || new Date();
        const verificationHash = canExposeScore
            ? (archive?.certificatePayloadHash || generateCertificateVerificationHash({
                certificateNumber: certCode,
                studentCode: registration.student?.code,
                topicTitle: registration.topic?.title,
                finalScore: finalScore ?? '0',
                issueDate: new Date(issueDate).toISOString().split('T')[0],
            }))
            : null;

        res.json({
            success: true,
            data: {
                certificateNumber: certCode,
                verificationHash,
                issueDate,
                pdfUrl: archive?.certificatePdfUrl || null,
                certificatePdfUrl: archive?.certificatePdfUrl || null,
                certificatePdfAssetId: archive?.certificatePdfAssetId || null,
                instituteDirectorName: archive?.certificateSignedBy?.fullName || 'Giám đốc chương trình',
                instituteSignedAt: archive?.certificateSignedAt || null,
                student: {
                    fullName: registration.student?.fullName,
                    code: registration.student?.code,
                    department: registration.student?.department || 'Khoa Công Nghệ Thông Tin',
                },
                topic: {
                    title: registration.topic?.title,
                    courseName: registration.topic?.projectCatalog?.name || 'Khóa luận tốt nghiệp',
                    semester: registration.topic?.semester?.name,
                    academicYear: (registration.topic?.semester?.startDate && registration.topic?.semester?.endDate)
                        ? `${new Date(registration.topic.semester.startDate).getFullYear()} - ${new Date(registration.topic.semester.endDate).getFullYear()}`
                        : registration.topic?.semester?.name || `${year} - ${year + 1}`,
                },
                mentor: {
                    fullName: registration.topic?.mentor?.fullName,
                    academicTitle: registration.topic?.mentor?.academicTitle,
                },
                council: {
                    name: registration.defenseCouncil?.name,
                    defenseDate: registration.defenseCouncil?.defenseDate,
                },
                evaluation: {
                    finalScore,
                    letterGrade: gradeInfo.letter,
                    rankingText: gradeInfo.text,
                },
                archive: {
                    submittedAt: archive?.submittedAt,
                    reviewedAt: archive?.reviewedAt,
                    reviewerName: archive?.reviewer?.fullName,
                    reviewerTitle: archive?.reviewer?.academicTitle,
                    reportFileUrl: archive?.reportFileUrl,
                    demoVideoUrl: archive?.demoVideoUrl,
                    sourceCodeUrl: archive?.sourceCodeUrl,
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

// 6. Health Radar: Thong ke canh bao som tien do & luu chieu
const getHealthRadarStats = async (req, res, next) => {
    try {
        const { semesterId } = req.query;
        const parsedSemesterId = parsePositiveInt(semesterId);

        const whereBase = {};
        if (parsedSemesterId) whereBase.semesterId = parsedSemesterId;
        if (!hasInstituteArchiveScope(req.user)) whereBase.topic = { mentorId: req.user.id };

        const now = new Date();
        const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
        const twentyOneDaysAgo = new Date(now.getTime() - 21 * 24 * 60 * 60 * 1000);

        // 1. Sinh vien da bao ve dat (DEFENSE_PASSED / DEFENDED) nhung chua nop, thieu tai lieu, hoac qua han 15 ngay
        const defendedRegistrations = await prisma.topicRegistration.findMany({
            where: {
                ...whereBase,
                status: { in: ['DEFENSE_PASSED', 'DEFENDED'] },
            },
            include: {
                student: { select: { id: true, fullName: true, code: true } },
                topic: {
                    select: {
                        title: true,
                        mentor: { select: { fullName: true } },
                        semester: { select: { defenseDate: true } },
                    },
                },
                semester: { select: { defenseDate: true } },
                defenseCouncil: { select: { defenseDate: true } },
                council: { select: { defenseDate: true } },
                archive: {
                    include: {
                        documentVersions: { select: { documentType: true } },
                    },
                },
            },
        });

        let unsubmittedCount = 0;
        let incompleteCount = 0;
        let overdueCount = 0;

        const overdueArchiveStudents = [];
        for (const r of defendedRegistrations) {
            const docSummary = archivalWorkflowService.buildArchiveDocumentSummary(r.archive, r);
            const hasAnyDoc = docSummary.hasWord || docSummary.hasPdf || docSummary.hasSlide || docSummary.hasVideo;
            const isUnsubmitted = !r.archive || !hasAnyDoc;
            const isIncomplete = r.archive?.status === 'ARCHIVE_INCOMPLETE'
                || (!isUnsubmitted && docSummary.missingRequiredTypes.length > 0);
            const deadlineSummary = buildArchiveDeadlineSummary(r, r.archive, now);
            const isOverdue = Boolean(deadlineSummary.isWindowClosed && r.archive?.status !== 'COMPLETED');
            const defenseDate = r.defenseCouncil?.defenseDate || r.council?.defenseDate || r.updatedAt;
            const isOver14Days = new Date(defenseDate) < fourteenDaysAgo;

            if (isUnsubmitted) unsubmittedCount += 1;
            if (isIncomplete) incompleteCount += 1;
            if (isOverdue) overdueCount += 1;

            if (
                isUnsubmitted
                || isIncomplete
                || isOverdue
                || (r.archive?.status === 'REVISION_REQUIRED' && isOver14Days)
            ) {
                overdueArchiveStudents.push({
                    registrationId: r.id,
                    studentName: r.student?.fullName,
                    studentCode: r.student?.code,
                    topicTitle: r.topic?.title,
                    mentorName: r.topic?.mentor?.fullName,
                    archiveStatus: isUnsubmitted ? 'NOT_SUBMITTED' : (r.archive?.status || 'PARTIAL'),
                    missingRequiredTypes: docSummary.missingRequiredTypes,
                    isOverdue,
                });
            }
        }

        // 2. Ho so luu chieu dang cho nghiem thu
        const pendingArchiveReviewCount = await prisma.projectArchive.count({
            where: {
                status: 'SUBMITTED',
                registration: {
                    ...(parsedSemesterId ? { semesterId: parsedSemesterId } : {}),
                    ...(!hasInstituteArchiveScope(req.user) ? { topic: { mentorId: req.user.id } } : {}),
                },
            },
        });

        // 3. Sinh vien dang thuc hien (IN_PROGRESS) qua 21 ngay khong co buoi gap BM03
        const inProgressRegistrations = await prisma.topicRegistration.findMany({
            where: {
                ...whereBase,
                status: 'IN_PROGRESS',
            },
            include: {
                student: { select: { id: true, fullName: true, code: true } },
                topic: { select: { title: true, mentor: { select: { fullName: true } } } },
                meetingLogs: {
                    orderBy: { meetingDate: 'desc' },
                    take: 1,
                },
            },
        });

        const atRiskInactiveStudents = inProgressRegistrations.filter((r) => {
            const lastMeeting = r.meetingLogs?.[0];
            if (!lastMeeting) {
                // Chua bao gio gap GVHD va da dang ky qua 21 ngay
                return new Date(r.createdAt) < twentyOneDaysAgo;
            }
            return new Date(lastMeeting.meetingDate) < twentyOneDaysAgo;
        });

        res.json({
            success: true,
            data: {
                unsubmittedCount,
                incompleteCount,
                overdueCount,
                overdueArchiveCount: overdueArchiveStudents.length,
                pendingArchiveReviewCount,
                atRiskInactiveCount: atRiskInactiveStudents.length,
                overdueArchiveStudents,
                atRiskInactiveStudents: atRiskInactiveStudents.map((r) => ({
                    registrationId: r.id,
                    studentName: r.student?.fullName,
                    studentCode: r.student?.code,
                    topicTitle: r.topic?.title,
                    mentorName: r.topic?.mentor?.fullName,
                    lastMeetingDate: r.meetingLogs?.[0]?.meetingDate || null,
                })),
            },
        });
    } catch (error) {
        next(error);
    }
};

// Sinh vien nop ho so luu chieu so bo truoc bao ve (Pre-defense)
const PRE_DEFENSE_ARCHIVE_ALLOWED_STATUSES = [
    'BM03_PASSED',
    'BM04_REVIEW',
    'DEFENSE_READY',
    'DEFENSE_ELIGIBLE',
    'ELIGIBLE_BY_INSTITUTE',
];

const syncPreDefenseDocVersion = async ({ registrationId, archiveId, documentType, fileUrl, fileName, uploadedById }) => {
    if (!fileUrl || typeof prisma.defenseDocumentVersion?.findFirst !== 'function' || typeof prisma.defenseDocumentVersion?.create !== 'function') {
        return;
    }
    const latest = await prisma.defenseDocumentVersion.findFirst({
        where: { registrationId, documentType },
        orderBy: { versionNumber: 'desc' },
    });
    if (latest && latest.fileUrl === fileUrl) {
        return;
    }
    const nextVersion = (latest?.versionNumber || 0) + 1;
    await prisma.defenseDocumentVersion.create({
        data: {
            registrationId,
            archiveId,
            documentType,
            versionNumber: nextVersion,
            phase: 'PRE_DEFENSE',
            fileUrl,
            fileName: fileName || `${documentType}_v${nextVersion}`,
            demoVideoExternalUrl: documentType === 'DEMO_VIDEO' ? fileUrl : null,
            uploadedById,
        },
    });
};

const submitPreDefenseArchive = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId || req.body.registrationId);

        let registration;
        if (registrationId) {
            registration = await prisma.topicRegistration.findUnique({
                where: { id: registrationId },
                include: { topic: true },
            });
        } else {
            registration = await prisma.topicRegistration.findFirst({
                where: {
                    studentId: req.user.id,
                    status: { in: PRE_DEFENSE_ARCHIVE_ALLOWED_STATUSES },
                },
                include: { topic: true },
                orderBy: { id: 'desc' },
            });
        }

        if (!registration) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ đăng ký đề tài.' });
        }

        const { role, id: userId } = req.user;
        const isOwner = role === 'STUDENT' && registration.studentId === userId;

        if (!isOwner) {
            return res.status(403).json({ success: false, message: 'Chỉ sinh viên sở hữu đề tài mới được nộp hồ sơ lưu chiểu sơ bộ.' });
        }

        if (!PRE_DEFENSE_ARCHIVE_ALLOWED_STATUSES.includes(registration.status)) {
            return res.status(400).json({
                success: false,
                message: 'Chỉ hồ sơ ở giai đoạn trước bảo vệ (BM03_PASSED, BM04_REVIEW, DEFENSE_READY, DEFENSE_ELIGIBLE, ELIGIBLE_BY_INSTITUTE) mới được nộp báo cáo trước bảo vệ.',
            });
        }

        const {
            reportFileUrl,
            reportFileName,
            reportPdfFileUrl,
            reportPdfFileName,
            reportWordFileUrl,
            reportWordFileName,
            slideFileUrl,
            slideFileName,
            sourceCodeUrl,
            demoVideoUrl,
            notes,
            summary,
        } = req.body;

        const hasReportFile = Boolean(reportFileUrl || reportPdfFileUrl || reportWordFileUrl);
        if (!hasReportFile) {
            return res.status(400).json({
                success: false,
                message: 'Bắt buộc phải nộp ít nhất 1 tệp báo cáo (PDF hoặc Word) trước buổi bảo vệ. Slide, Video demo và Mã nguồn có thể bổ sung sau bảo vệ.',
            });
        }

        for (const candidateUrl of [reportFileUrl, reportPdfFileUrl, reportWordFileUrl, slideFileUrl, sourceCodeUrl, demoVideoUrl]) {
            if (candidateUrl && !isSafeAttachmentUrl(candidateUrl)) {
                return res.status(400).json({
                    success: false,
                    code: 'INVALID_ARCHIVE_URL',
                    message: 'Đường dẫn tài liệu lưu chiểu không hợp lệ.',
                });
            }
        }

        try {
            await validateArchiveAssetUrls(
                [reportFileUrl, reportPdfFileUrl, reportWordFileUrl, slideFileUrl, sourceCodeUrl, demoVideoUrl],
                { registrationId: registration.id, actorId: req.user.id },
            );
        } catch (err) {
            return res.status(err.statusCode || 403).json({
                success: false,
                code: err.code || 'ASSET_ACCESS_DENIED',
                message: err.message,
            });
        }

        const isLegacyWord = Boolean(reportFileUrl && /\.(doc|docx)(\?.*)?$/i.test(reportFileUrl));
        const resolvedPdfUrl = reportPdfFileUrl || (!isLegacyWord ? reportFileUrl : null) || null;
        const resolvedPdfName = reportPdfFileName || (!isLegacyWord ? reportFileName : null) || null;
        const resolvedWordUrl = reportWordFileUrl || (isLegacyWord ? reportFileUrl : null) || null;
        const resolvedWordName = reportWordFileName || (isLegacyWord ? reportFileName : null) || null;
        const effectiveReportUrl = reportFileUrl || reportPdfFileUrl || reportWordFileUrl;
        const effectiveReportName = reportFileName || reportPdfFileName || reportWordFileName || null;

        const notesContent = notes !== undefined ? notes : summary;

        const archive = await prisma.projectArchive.upsert({
            where: { registrationId: registration.id },
            update: {
                phase: 'PRE_DEFENSE',
                status: 'SUBMITTED',
                reportFileUrl: effectiveReportUrl || undefined,
                reportFileName: effectiveReportName || undefined,
                reportPdfFileUrl: resolvedPdfUrl || undefined,
                reportPdfFileName: resolvedPdfName || undefined,
                reportWordFileUrl: resolvedWordUrl || undefined,
                reportWordFileName: resolvedWordName || undefined,
                slideFileUrl: slideFileUrl || undefined,
                slideFileName: slideFileName || undefined,
                sourceCodeUrl: sourceCodeUrl || undefined,
                demoVideoUrl: demoVideoUrl || undefined,
                summary: notesContent !== undefined ? notesContent : undefined,
                submittedAt: new Date(),
                reviewerNotes: null,
            },
            create: {
                registrationId: registration.id,
                phase: 'PRE_DEFENSE',
                status: 'SUBMITTED',
                reportFileUrl: effectiveReportUrl || null,
                reportFileName: effectiveReportName || null,
                reportPdfFileUrl: resolvedPdfUrl,
                reportPdfFileName: resolvedPdfName,
                reportWordFileUrl: resolvedWordUrl,
                reportWordFileName: resolvedWordName,
                slideFileUrl: slideFileUrl || null,
                slideFileName: slideFileName || null,
                sourceCodeUrl: sourceCodeUrl || null,
                demoVideoUrl: demoVideoUrl || null,
                summary: notesContent || null,
                submittedAt: new Date(),
            },
            include: {
                reviewer: { select: { id: true, fullName: true, role: true } },
            },
        });

        // Đồng bộ DefenseDocumentVersion để Hội đồng (getDefenseDossier) luôn thấy tệp báo cáo mới nhất
        if (resolvedPdfUrl) {
            await syncPreDefenseDocVersion({
                registrationId: registration.id,
                archiveId: archive.id,
                documentType: 'REPORT_PDF',
                fileUrl: resolvedPdfUrl,
                fileName: resolvedPdfName || 'Bao_cao.pdf',
                uploadedById: userId,
            });
        }
        if (resolvedWordUrl) {
            await syncPreDefenseDocVersion({
                registrationId: registration.id,
                archiveId: archive.id,
                documentType: 'REPORT_WORD',
                fileUrl: resolvedWordUrl,
                fileName: resolvedWordName || 'Bao_cao.docx',
                uploadedById: userId,
            });
        }
        if (slideFileUrl) {
            await syncPreDefenseDocVersion({
                registrationId: registration.id,
                archiveId: archive.id,
                documentType: 'SLIDE_PPTX',
                fileUrl: slideFileUrl,
                fileName: slideFileName || 'Slide.pptx',
                uploadedById: userId,
            });
        }
        if (demoVideoUrl) {
            await syncPreDefenseDocVersion({
                registrationId: registration.id,
                archiveId: archive.id,
                documentType: 'DEMO_VIDEO',
                fileUrl: demoVideoUrl,
                fileName: 'Video_demo',
                uploadedById: userId,
            });
        }

        // Thong bao an toan cho GVHD
        if (registration.topic?.mentorId) {
            await safeNotify({
                userId: registration.topic.mentorId,
                type: 'SUBMISSION',
                title: 'Sinh viên đã nộp hồ sơ lưu chiểu sơ bộ (Pre-defense)',
                content: `Sinh viên đã nộp tài liệu lưu chiểu sơ bộ cho đề tài "${registration.topic.title}". Vui lòng kiểm tra và thẩm định BM04.`,
                referenceUrl: '/lecturer/progress',
            }, 'archive_pre_defense_submit');
        }

        await auditLog(
            userId,
            'SUBMIT_PRE_DEFENSE_ARCHIVE',
            'PROJECT_ARCHIVE',
            archive.id,
            {
                registrationId: registration.id,
                phase: 'PRE_DEFENSE',
                hasReport: !!archive.reportFileUrl,
                hasSlide: !!archive.slideFileUrl,
                hasSourceCode: !!archive.sourceCodeUrl,
            },
            req.ip
        );

        res.json({
            success: true,
            message: 'Đã nộp hồ sơ lưu chiểu sơ bộ (Pre-defense) thành công! Hồ sơ đã sẵn sàng để Giảng viên hướng dẫn thẩm định BM04.',
            data: archive,
        });
    } catch (error) {
        next(error);
    }
};

// 7. Tải lên 1 trong 4 loại tài liệu theo phiên bản (Multi-version upload)
const uploadDocumentVersion = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, code: 'INVALID_REGISTRATION_ID', message: 'registrationId không hợp lệ.' });
        }

        const registration = await prisma.topicRegistration.findUnique({
            where: { id: registrationId },
            select: {
                id: true,
                studentId: true,
                status: true,
                topic: { select: { mentorId: true } },
            },
        });

        if (!registration) {
            return res.status(404).json({ success: false, code: 'REGISTRATION_NOT_FOUND', message: 'Không tìm thấy hồ sơ đăng ký.' });
        }

        const actorId = req.user.id;
        const isOwner = req.user.role === 'STUDENT' && registration.studentId === actorId;
        const isMentor = registration.topic?.mentorId === actorId;
        const hasAdminOrReviewScope = hasInstituteArchiveScope(req.user)
            || hasAnyCapability(req.user, [
                PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            ]);

        if (req.user.role === 'STUDENT' && !isOwner) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_DOSSIER_ACCESS',
                message: 'Bạn không có quyền tải lên tài liệu cho hồ sơ đăng ký này.',
            });
        }

        if (!isOwner && !isMentor && !hasAdminOrReviewScope) {
            return res.status(403).json({
                success: false,
                code: 'FORBIDDEN_DOSSIER_ACCESS',
                message: 'Bạn không có quyền tải lên tài liệu cho hồ sơ đăng ký này.',
            });
        }

        const ineligibleStatuses = [
            'DEFENSE_FAILED',
            'NOT_ELIGIBLE_FOR_DEFENSE',
            'AUTO_TERMINATED',
            'COMPLETED',
            'ARCHIVE_REJECTED',
            'ARCHIVE_INCOMPLETE',
        ];
        if (ineligibleStatuses.includes(registration.status)) {
            return res.status(400).json({
                success: false,
                code: 'REGISTRATION_NOT_ELIGIBLE',
                message: `Hồ sơ ở trạng thái ${registration.status}, không đủ điều kiện nộp tài liệu lưu chiểu.`,
            });
        }

        const {
            documentType,
            assetId,
            demoVideoExternalUrl,
            fileUrl,
            fileName,
            fileSizeBytes,
            checksum,
        } = req.body;

        let finalFileUrl = fileUrl;
        let finalFileName = fileName;
        let finalSizeBytes = fileSizeBytes;
        let finalChecksum = checksum;
        let boundAssetId = assetId || null;

        if (documentType === 'DEMO_VIDEO') {
            if (assetId) {
                return res.status(400).json({
                    success: false,
                    code: 'DIRECT_VIDEO_UPLOAD_NOT_ALLOWED',
                    message: 'Hệ thống không cho phép tải trực tiếp tệp video. Vui lòng cung cấp link video demo qua demoVideoExternalUrl dạng link HTTPS.',
                });
            }
            if (fileUrl && !demoVideoExternalUrl) {
                return res.status(400).json({
                    success: false,
                    code: 'DIRECT_VIDEO_UPLOAD_NOT_ALLOWED',
                    message: 'Hệ thống không cho phép tải trực tiếp tệp video. Vui lòng cung cấp link video demo qua demoVideoExternalUrl dạng link HTTPS.',
                });
            }
            if (!demoVideoExternalUrl || typeof demoVideoExternalUrl !== 'string' || !demoVideoExternalUrl.trim() || !isSafeAttachmentUrl(demoVideoExternalUrl)) {
                return res.status(400).json({
                    success: false,
                    code: 'INVALID_DEMO_VIDEO_URL',
                    message: 'Link video demo không hợp lệ.',
                });
            }
            finalFileUrl = demoVideoExternalUrl;
            finalFileName = fileName || 'Video Demo Sản phẩm';
        } else if (!assetId && !fileUrl) {
            return res.status(400).json({
                success: false,
                code: 'FILE_REQUIRED',
                message: 'Vui lòng cung cấp assetId hoặc fileUrl của tài liệu.',
            });
        } else if (!assetId && fileUrl) {
            const trimmedUrl = String(fileUrl).trim();
            let isSafeFileUrl = trimmedUrl.startsWith('/api/assets/') || trimmedUrl.startsWith('/uploads/');
            if (!isSafeFileUrl) {
                try {
                    const parsed = new URL(trimmedUrl);
                    isSafeFileUrl = parsed.protocol === 'https:';
                } catch (_) {
                    isSafeFileUrl = false;
                }
            }
            if (!isSafeFileUrl) {
                return res.status(400).json({
                    success: false,
                    code: 'INVALID_FILE_URL',
                    message: 'Đường dẫn tệp không hợp lệ (chỉ chấp nhận URL HTTPS hoặc tài sản hệ thống).',
                });
            }
            try {
                await validateArchiveAssetUrls([trimmedUrl], { registrationId, actorId });
            } catch (err) {
                return res.status(err.statusCode || 403).json({
                    success: false,
                    code: err.code || 'ASSET_ACCESS_DENIED',
                    message: err.message,
                });
            }
            finalFileUrl = trimmedUrl;
        } else if (assetId) {
            let asset;
            try {
                asset = await storedAssetService.assertAssetAccess({
                    assetId,
                    actorId,
                    expectedDocumentTypes: [documentType],
                    expectedBucket: STORAGE_BUCKETS.ACADEMIC,
                });
            } catch (err) {
                return res.status(err.statusCode || 403).json({
                    success: false,
                    code: err.code || 'ASSET_ACCESS_DENIED',
                    message: err.message,
                });
            }
            finalFileUrl = `/api/assets/${asset.id}/download`;
            finalFileName = fileName || asset.originalName;
            finalSizeBytes = Number(asset.sizeBytes);
            finalChecksum = asset.sha256;
            boundAssetId = asset.id;
        } else if (fileUrl && !isSafeAttachmentUrl(fileUrl)) {
            return res.status(400).json({
                success: false,
                code: 'INVALID_ARCHIVE_URL',
                message: 'Đường dẫn tài liệu lưu chiểu không hợp lệ.',
            });
        }

        const result = await defenseDossierService.uploadDefenseDocumentVersion({
            registrationId,
            documentType,
            fileUrl: finalFileUrl,
            fileName: finalFileName,
            fileSizeBytes: finalSizeBytes,
            checksum: finalChecksum,
            assetId: boundAssetId,
            demoVideoExternalUrl: demoVideoExternalUrl || null,
            actorId,
            now: new Date(),
        });

        await auditLog(
            actorId,
            'UPLOAD_DEFENSE_DOCUMENT_VERSION',
            'DEFENSE_DOCUMENT_VERSION',
            result.version.id,
            {
                registrationId,
                documentType,
                versionNumber: result.version.versionNumber,
                isLatePreDefense: result.version.isLatePreDefense,
            },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Tải lên phiên bản tài liệu thành công.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'UPLOAD_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 8. Lấy hồ sơ 6 tài liệu bảo vệ & lưu chiểu
const getDefenseDossier = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.query.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, code: 'INVALID_REGISTRATION_ID', message: 'registrationId không hợp lệ.' });
        }

        const hasAdminOrAcademicScope = hasInstituteArchiveScope(req.user)
            || hasAnyCapability(req.user, [
                PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
                PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
            ]);

        if (!hasAdminOrAcademicScope) {
            const registration = await prisma.topicRegistration.findUnique({
                where: { id: registrationId },
                select: {
                    id: true,
                    studentId: true,
                    topic: { select: { mentorId: true } },
                    defenseCouncil: {
                        select: {
                            members: {
                                where: { isActive: true },
                                select: { lecturerId: true },
                            },
                        },
                    },
                    council: {
                        select: {
                            members: {
                                where: { isActive: true },
                                select: { lecturerId: true },
                            },
                        },
                    },
                },
            });

            if (!registration) {
                return res.status(404).json({ success: false, code: 'REGISTRATION_NOT_FOUND', message: 'Không tìm thấy hồ sơ đăng ký.' });
            }

            const userId = req.user?.id;
            const isStudentOwner = req.user?.role === 'STUDENT' && registration.studentId === userId;
            const isMentor = registration.topic?.mentorId === userId;
            const isCouncilMember = [
                ...(registration.defenseCouncil?.members || []),
                ...(registration.council?.members || []),
            ].some((m) => m.lecturerId === userId);

            if (!isStudentOwner && !isMentor && !isCouncilMember) {
                return res.status(403).json({
                    success: false,
                    code: 'FORBIDDEN_DOSSIER_ACCESS',
                    message: 'Bạn không có quyền truy cập hồ sơ tài liệu bảo vệ & lưu chiểu của đề tài này.',
                });
            }
        }

        const now = req.query.now ? new Date(req.query.now) : new Date();
        const dossier = await defenseDossierService.getDefenseDossier(registrationId, { now });

        res.json({
            success: true,
            data: dossier,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'DOSSIER_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 9. Chụp snapshot bất biến lúc 00:00 ngày bảo vệ
const captureDefenseZeroHourSnapshot = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, code: 'INVALID_REGISTRATION_ID', message: 'registrationId không hợp lệ.' });
        }

        const snapshot = await defenseDossierService.captureDefenseZeroHourSnapshot(registrationId, { capturedAt: undefined });

        await auditLog(
            req.user.id,
            'CAPTURE_DEFENSE_ZERO_HOUR_SNAPSHOT',
            'DEFENSE_DOCUMENT_SNAPSHOT',
            snapshot.id,
            { registrationId, snapshotType: snapshot.snapshotType },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Đã lưu snapshot bất biến lúc 00:00 ngày bảo vệ.',
            data: snapshot,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'SNAPSHOT_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 10. Đóng cửa sổ nộp lưu chiểu lúc 00:00 ngày thứ 15
const closeArchiveWindow = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, code: 'INVALID_REGISTRATION_ID', message: 'registrationId không hợp lệ.' });
        }

        const result = await defenseDossierService.closeArchiveWindowAtDay15(registrationId, { closedAt: undefined });

        await auditLog(
            req.user.id,
            'CLOSE_ARCHIVE_WINDOW_DAY_15',
            'DEFENSE_DOCUMENT_SNAPSHOT',
            result.snapshot?.id,
            { registrationId, transitionedStatus: result.transitionedStatus },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Đã đóng cửa sổ lưu chiểu lúc 00:00 ngày thứ 15 sau bảo vệ.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'CLOSE_WINDOW_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 10.5. Mở lại / Gia hạn cửa sổ nộp lưu chiểu (GIAM_DOC_CHUONG_TRINH / THU_KY)
const reopenArchiveWindow = async (req, res, next) => {
    try {
        const registrationId = parsePositiveInt(req.params.registrationId) || parsePositiveInt(req.body.registrationId);
        if (!registrationId) {
            return res.status(400).json({ success: false, code: 'INVALID_REGISTRATION_ID', message: 'registrationId không hợp lệ.' });
        }

        const { newClosesAt, reason } = req.body || {};
        const result = await archivalWorkflowService.reopenArchiveWindow({
            registrationId,
            actorId: req.user.id,
            newClosesAt,
            reason,
        });

        await auditLog(
            req.user.id,
            'ARCHIVE_WINDOW_REOPENED',
            'PROJECT_ARCHIVE',
            result.archive.id,
            {
                registrationId,
                previousClosesAt: result.previousClosesAt,
                newClosesAt: result.archive.windowClosesAt,
                reason: result.archive.windowReopenReason,
                windowReopenedCount: result.archive.windowReopenedCount,
            },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Đã gia hạn và mở lại cửa sổ nộp hồ sơ lưu chiểu thành công.',
            data: result.archive,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'REOPEN_WINDOW_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 11. GVHD duyệt chuyên môn/nội dung lưu chiểu (Tầng 1)
const mentorReviewArchive = async (req, res, next) => {
    try {
        const explicitArchiveId = parsePositiveInt(req.params.id) || parsePositiveInt(req.params.archiveId) || parsePositiveInt(req.body.archiveId);
        const explicitRegistrationId = parsePositiveInt(req.params.registrationId) || (!explicitArchiveId ? parsePositiveInt(req.body.registrationId) : null);
        const archiveId = explicitArchiveId || explicitRegistrationId;
        if (!archiveId) {
            return res.status(400).json({ success: false, code: 'INVALID_ARCHIVE_ID', message: 'archiveId không hợp lệ.' });
        }

        const { status, notes, versionFeedbacks, idempotencyKey } = req.body;
        const result = await archivalWorkflowService.reviewArchiveByMentor({
            archiveId,
            lookupByRegistrationId: Boolean(explicitRegistrationId && !explicitArchiveId),
            mentorId: req.user.id,
            status,
            notes,
            versionFeedbacks,
            idempotencyKey,
        });

        await auditLog(
            req.user.id,
            'ARCHIVE_MENTOR_REVIEW',
            'PROJECT_ARCHIVE',
            result.id,
            { status, mentorReviewStatus: result.mentorReviewStatus, archiveStatus: result.status },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Đánh giá chuyên môn lưu chiểu thành công.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'REVIEW_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 12. Thư ký duyệt thủ tục/thành phần hồ sơ lưu chiểu (Tầng 2)
const academicAffairsReviewArchive = async (req, res, next) => {
    try {
        const explicitArchiveId = parsePositiveInt(req.params.id) || parsePositiveInt(req.params.archiveId) || parsePositiveInt(req.body.archiveId);
        const explicitRegistrationId = parsePositiveInt(req.params.registrationId) || (!explicitArchiveId ? parsePositiveInt(req.body.registrationId) : null);
        const archiveId = explicitArchiveId || explicitRegistrationId;
        if (!archiveId) {
            return res.status(400).json({ success: false, code: 'INVALID_ARCHIVE_ID', message: 'archiveId không hợp lệ.' });
        }

        const { status, notes, versionFeedbacks, idempotencyKey } = req.body;
        const result = await archivalWorkflowService.reviewArchiveByAcademicAffairs({
            archiveId,
            lookupByRegistrationId: Boolean(explicitRegistrationId && !explicitArchiveId),
            reviewerId: req.user.id,
            status,
            notes,
            versionFeedbacks,
            idempotencyKey,
        });

        await auditLog(
            req.user.id,
            'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW',
            'PROJECT_ARCHIVE',
            result.id,
            { status, academicAffairsReviewStatus: result.academicAffairsReviewStatus, archiveStatus: result.status },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Đánh giá thủ tục lưu chiểu thành công.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'REVIEW_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 13. Giám đốc chương trình ký Giấy xác nhận hoàn thành đồ án
const signClearanceCertificate = async (req, res, next) => {
    try {
        const explicitArchiveId = parsePositiveInt(req.params.id) || parsePositiveInt(req.params.archiveId) || parsePositiveInt(req.body.archiveId);
        const explicitRegistrationId = parsePositiveInt(req.params.registrationId) || (!explicitArchiveId ? parsePositiveInt(req.body.registrationId) : null);
        const archiveId = explicitArchiveId || explicitRegistrationId;
        if (!archiveId) {
            return res.status(400).json({ success: false, code: 'INVALID_ARCHIVE_ID', message: 'archiveId không hợp lệ.' });
        }

        const { expectedPayloadHash, idempotencyKey } = req.body || {};
        const result = await archivalWorkflowService.signClearanceCertificateByInstituteDirector({
            archiveId,
            lookupByRegistrationId: Boolean(explicitRegistrationId && !explicitArchiveId),
            directorUser: req.user,
            expectedPayloadHash,
            idempotencyKey,
        });

        await auditLog(
            req.user.id,
            'SIGN_CLEARANCE_CERTIFICATE',
            'PROJECT_ARCHIVE',
            result.archive.id,
            {
                certificateNumber: result.archive.certificateNumber,
                registrationId: result.registration.id,
                signatureEventId: result.signatureEvent?.id,
            },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Giám đốc chương trình ký số Giấy xác nhận hoàn thành đồ án thành công.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'SIGN_CERTIFICATE_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 14. Trigger sweep job an toan
const runSweepJob = async (req, res, next) => {
    try {
        const now = req.body.now ? new Date(req.body.now) : new Date();
        const result = await defenseAndArchivalSweepService.runDefenseAndArchivalSweep({ now });

        await auditLog(
            req.user.id,
            'RUN_DEFENSE_AND_ARCHIVAL_SWEEP',
            'SYSTEM_JOB',
            'defense-archival-sweep',
            result,
            req.ip,
        );

        res.json({
            success: true,
            message: 'Chạy quét tự động lịch bảo vệ và lưu chiểu thành công.',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

// 15. Xuất Excel danh mục lưu chiểu
const exportArchivesExcel = async (req, res, next) => {
    try {
        const result = await archiveExportService.exportManifestExcel({
            user: req.user,
            query: req.query,
        });

        await auditLog(
            req.user.id,
            'ARCHIVE_EXPORT_EXCEL',
            'PROJECT_ARCHIVE',
            result.semesterCode,
            {
                semesterId: req.query.semesterId || null,
                councilId: req.query.councilId || null,
                status: req.query.status || 'ALL',
                totalRows: result.totalRows,
            },
            req.ip,
        );

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
        return res.send(result.buffer);
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'EXPORT_EXCEL_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 16. Xuất gói ZIP hồ sơ lưu chiểu 2 chế độ (Streaming <= 25 / Async Job > 25)
const exportArchivesZip = async (req, res, next) => {
    try {
        const prepared = await archiveExportService.prepareOrQueueZipExport({
            user: req.user,
            body: req.body,
        });

        if (prepared.mode === 'ASYNC') {
            await auditLog(
                req.user.id,
                'ARCHIVE_EXPORT_ZIP_ASYNC',
                'ARCHIVE_EXPORT_JOB',
                prepared.jobId,
                {
                    scope: req.body?.scope,
                    semesterId: req.body?.semesterId || null,
                    councilId: req.body?.councilId || null,
                    totalItems: prepared.totalItems,
                },
                req.ip,
            );

            return res.status(202).json({
                success: true,
                mode: 'ASYNC',
                jobId: prepared.jobId,
                status: prepared.status,
                totalItems: prepared.totalItems,
                data: {
                    mode: 'ASYNC',
                    jobId: prepared.jobId,
                    status: prepared.status,
                    totalItems: prepared.totalItems,
                },
            });
        }

        await auditLog(
            req.user.id,
            'ARCHIVE_EXPORT_ZIP_SYNC',
            'PROJECT_ARCHIVE',
            prepared.semesterCode,
            {
                scope: req.body?.scope,
                totalItems: prepared.totalItems,
                documentTypes: prepared.documentTypes,
            },
            req.ip,
        );

        res.status(200);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${prepared.fileName}"`);

        await archiveExportService.writeArchiveZipToStream({
            rows: prepared.rows,
            semesterCode: prepared.semesterCode,
            documentTypes: prepared.documentTypes,
            includeManifestExcel: prepared.includeManifestExcel,
            outputStream: res,
        });
    } catch (error) {
        if (res.headersSent) {
            return;
        }
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'EXPORT_ZIP_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 17. Danh sách tác vụ xuất gói ZIP lưu chiểu
const getExportJobs = async (req, res, next) => {
    try {
        const jobs = await archiveExportService.listExportJobs({
            user: req.user,
            query: req.query,
        });
        res.json({
            success: true,
            data: jobs,
        });
    } catch (error) {
        next(error);
    }
};

// 18. Chi tiết & link tải tác vụ xuất gói ZIP lưu chiểu
const getExportJobById = async (req, res, next) => {
    try {
        const job = await archiveExportService.getExportJobStatus({
            jobId: req.params.jobId,
            user: req.user,
        });
        if (job?.status === 'COMPLETED' && job?.downloadUrl) {
            await auditLog(
                req.user.id,
                'ARCHIVE_EXPORT_ZIP_DOWNLOAD',
                'ArchiveExportJob',
                job.id,
                { scope: job.scope, totalItems: job.totalItems },
                req.ip,
            );
        }
        res.json({
            success: true,
            data: job,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'EXPORT_JOB_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

// 19. Hủy / xóa tác vụ xuất gói ZIP lưu chiểu
const deleteExportJobById = async (req, res, next) => {
    try {
        const result = await archiveExportService.deleteExportJob({
            jobId: req.params.jobId,
            user: req.user,
        });

        await auditLog(
            req.user.id,
            'ARCHIVE_EXPORT_JOB_DELETED',
            'ARCHIVE_EXPORT_JOB',
            req.params.jobId,
            { status: result.status },
            req.ip,
        );

        res.json({
            success: true,
            message: 'Đã xóa gói xuất lưu chiểu.',
            data: result,
        });
    } catch (error) {
        if (error instanceof WorkflowTransitionError || error.code || error.status) {
            return res.status(error.status || 400).json({
                success: false,
                code: error.code || 'EXPORT_JOB_DELETE_ERROR',
                message: error.message,
            });
        }
        next(error);
    }
};

module.exports = {
    getArchiveByRegistration,
    getRegistrationArchive: getArchiveByRegistration,
    submitArchive,
    submitPreDefenseArchive,
    reviewArchive,
    getAllArchives,
    getClearanceCertificate,
    getHealthRadarStats,
    uploadDocumentVersion,
    getDefenseDossier,
    captureDefenseZeroHourSnapshot,
    closeArchiveWindow,
    reopenArchiveWindow,
    mentorReviewArchive,
    academicAffairsReviewArchive,
    signClearanceCertificate,
    runSweepJob,
    exportArchivesExcel,
    exportArchivesZip,
    getExportJobs,
    getExportJobById,
    deleteExportJobById,
    retryExportJobById: async (req, res, next) => {
        try {
            const job = await archiveExportService.retryArchiveExportJob({
                jobId: req.params.jobId,
                user: req.user,
            });
            await auditLog(
                req.user.id,
                'ARCHIVE_EXPORT_JOB_RETRIED',
                'ArchiveExportJob',
                req.params.jobId,
                { status: job.status },
                req.ip,
            );
            res.json({
                success: true,
                message: 'Đã đưa tác vụ xuất gói ZIP vào hàng đợi chạy lại.',
                data: job,
            });
        } catch (error) {
            if (error instanceof WorkflowTransitionError || error.code || error.status) {
                return res.status(error.status || 400).json({
                    success: false,
                    code: error.code || 'EXPORT_JOB_RETRY_ERROR',
                    message: error.message,
                });
            }
            next(error);
        }
    },
    bulkRemindArchives: async (req, res, next) => {
        try {
            const { semesterId, councilId, registrationIds, customMessage } = req.body || {};
            const result = await archivalWorkflowService.getReconciledArchives({
                semesterId: semesterId ? parseInt(semesterId, 10) : undefined,
                councilId: councilId ? parseInt(councilId, 10) : undefined,
                includeUnsubmitted: true,
                paginate: false,
                user: req.user,
            });

            const incompleteStatuses = new Set([
                'NOT_SUBMITTED',
                'PARTIAL',
                'REVISION_REQUIRED',
                'ARCHIVE_INCOMPLETE',
                'ARCHIVE_REJECTED',
            ]);
            const selectedIdSet = Array.isArray(registrationIds) && registrationIds.length > 0
                ? new Set(registrationIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))
                : null;

            const targets = (result.items || []).filter((row) => {
                if (selectedIdSet) return selectedIdSet.has(row.registrationId);
                return incompleteStatuses.has(row.submissionState) || incompleteStatuses.has(row.archive?.status);
            });

            const uniqueNotifications = [];
            const seenStudentIds = new Set();
            const trimmedCustom = typeof customMessage === 'string' ? customMessage.trim() : '';

            for (const row of targets) {
                const sId = row.student?.id;
                if (!sId || seenStudentIds.has(sId)) continue;
                seenStudentIds.add(sId);
                uniqueNotifications.push({
                    userId: sId,
                    title: 'Nhắc nộp hồ sơ lưu chiểu khóa luận/đồ án',
                    content: trimmedCustom
                        || `Hồ sơ lưu chiểu đề tài "${row.topic?.title || ''}" hiện chưa hoàn tất. Vui lòng kiểm tra và nộp bổ sung đúng hạn quy định.`,
                    type: 'SYSTEM',
                    referenceUrl: '/student/submissions',
                });
            }

            if (uniqueNotifications.length > 0) {
                await safeNotifyMany(uniqueNotifications, 'bulkRemindArchives');
            }

            await auditLog(
                req.user.id,
                'ARCHIVE_BULK_REMIND',
                'ProjectArchive',
                semesterId || councilId || 0,
                { remindedCount: uniqueNotifications.length, targetStudentIds: [...seenStudentIds] },
                req.ip,
            );

            res.json({
                success: true,
                message: `Đã gửi thông báo nhắc nộp lưu chiểu tới ${uniqueNotifications.length} sinh viên.`,
                data: {
                    remindedCount: uniqueNotifications.length,
                    targetStudentIds: [...seenStudentIds],
                },
            });
        } catch (error) {
            if (error instanceof WorkflowTransitionError || error.code || error.status) {
                return res.status(error.status || 400).json({
                    success: false,
                    code: error.code || 'ARCHIVE_BULK_REMIND_ERROR',
                    message: error.message,
                });
            }
            next(error);
        }
    },
};

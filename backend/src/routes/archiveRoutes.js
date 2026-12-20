const express = require('express');
const { body, param, query } = require('express-validator');
const router = express.Router();
const archiveController = require('../controllers/archiveController');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');

router.use(authenticate);

// 1. Danh sach Kho luu chieu toan khoa (Doi soat 2 chieu)
router.get(
    '/',
    authorizePermission(
        PERMISSIONS.FINAL_DOCUMENT_REVIEW,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.ARCHIVE_WINDOW_MANAGE,
        PERMISSIONS.ARCHIVE_EXPORT,
        PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
    ),
    [
        query('semesterId').optional().isInt({ min: 1 }),
        query('councilId').optional().isInt({ min: 1 }),
        query('includeUnsubmitted').optional().isBoolean(),
        query('status').optional().isIn([
            'ALL',
            'NOT_SUBMITTED',
            'PARTIAL',
            'SUBMITTED',
            'APPROVED',
            'REVISION_REQUIRED',
            'MENTOR_APPROVED',
            'ACADEMIC_AFFAIRS_APPROVED',
            'PENDING_INSTITUTE_SIGNATURE',
            'COMPLETED',
            'ARCHIVE_INCOMPLETE',
            'ARCHIVE_REJECTED',
        ]),
        query('search').optional().isString(),
        query('page').optional().isInt({ min: 1 }),
        query('limit').optional().isInt({ min: 1, max: 100 }),
        validateRequest,
    ],
    archiveController.getAllArchives,
);

// 2. Health Radar canh bao som tien do & luu chieu
router.get(
    '/health-radar',
    authorizePermission(
        PERMISSIONS.FINAL_DOCUMENT_REVIEW,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.ARCHIVE_WINDOW_MANAGE,
        PERMISSIONS.ARCHIVE_EXPORT,
        PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
    ),
    [
        query('semesterId').optional().isInt({ min: 1 }),
        validateRequest,
    ],
    archiveController.getHealthRadarStats,
);

// 2.5. Xuat danh muc luu chieu Excel & tai chung ZIP 2 che do (dat truoc cac route /:id/...)
router.get(
    '/export-excel',
    authorizePermission(PERMISSIONS.ARCHIVE_EXPORT),
    [
        query('semesterId').optional().isInt({ min: 1 }),
        query('councilId').optional().isInt({ min: 1 }),
        query('includeUnsubmitted').optional().isBoolean(),
        query('status').optional().isIn([
            'ALL',
            'NOT_SUBMITTED',
            'PARTIAL',
            'SUBMITTED',
            'APPROVED',
            'REVISION_REQUIRED',
            'MENTOR_APPROVED',
            'ACADEMIC_AFFAIRS_APPROVED',
            'PENDING_INSTITUTE_SIGNATURE',
            'COMPLETED',
            'ARCHIVE_INCOMPLETE',
            'ARCHIVE_REJECTED',
        ]),
        query('search').optional().isString(),
        validateRequest,
    ],
    archiveController.exportArchivesExcel,
);

router.post(
    '/export-zip',
    authorizePermission(PERMISSIONS.ARCHIVE_EXPORT),
    [
        body('scope').isIn(['SINGLE', 'SELECTED', 'COUNCIL', 'SEMESTER']).withMessage('scope không hợp lệ.'),
        body('semesterId').optional({ nullable: true }).isInt({ min: 1 }),
        body('councilId').optional({ nullable: true }).isInt({ min: 1 }),
        body('registrationIds').optional({ nullable: true }).isArray(),
        body('registrationIds.*').optional().isInt({ min: 1 }),
        body('documentTypes').optional().isArray({ min: 1 }),
        body('documentTypes.*').optional().isIn([
            'REPORT_PDF',
            'REPORT_WORD',
            'SLIDE_PPTX',
            'BM03',
            'BM04',
            'CLEARANCE_CERTIFICATE',
        ]),
        body('includeManifestExcel').optional().isBoolean(),
        body('status').optional().isString(),
        body('search').optional().isString(),
        body('includeUnsubmitted').optional().isBoolean(),
        validateRequest,
    ],
    archiveController.exportArchivesZip,
);

router.get(
    '/export-jobs',
    authorizePermission(PERMISSIONS.ARCHIVE_EXPORT),
    [
        query('status').optional().isIn(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'EXPIRED']),
        query('limit').optional().isInt({ min: 1, max: 100 }),
        query('mine').optional().isBoolean(),
        validateRequest,
    ],
    archiveController.getExportJobs,
);

router.get(
    '/export-jobs/:jobId',
    authorizePermission(PERMISSIONS.ARCHIVE_EXPORT),
    [
        param('jobId').isString().trim().notEmpty().withMessage('jobId không hợp lệ.'),
        validateRequest,
    ],
    archiveController.getExportJobById,
);

router.delete(
    '/export-jobs/:jobId',
    authorizePermission(PERMISSIONS.ARCHIVE_EXPORT),
    [
        param('jobId').isString().trim().notEmpty().withMessage('jobId không hợp lệ.'),
        validateRequest,
    ],
    archiveController.deleteExportJobById,
);

router.post(
    '/export-jobs/:jobId/retry',
    authorizePermission(PERMISSIONS.ARCHIVE_EXPORT),
    [
        param('jobId').isString().trim().notEmpty().withMessage('jobId không hợp lệ.'),
        validateRequest,
    ],
    archiveController.retryExportJobById,
);

router.post(
    '/bulk-remind',
    authorizePermission(
        PERMISSIONS.ARCHIVE_WINDOW_MANAGE,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN,
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
    ),
    [
        body('semesterId').optional({ nullable: true }).isInt({ min: 1 }),
        body('councilId').optional({ nullable: true }).isInt({ min: 1 }),
        body('registrationIds').optional({ nullable: true }).isArray(),
        body('registrationIds.*').optional().isInt({ min: 1 }),
        body('customMessage').optional({ nullable: true }).isString().isLength({ max: 500 }),
        validateRequest,
    ],
    archiveController.bulkRemindArchives,
);

// 3. Lay ho so luu chieu cua 1 registration
router.get(
    '/registrations/:registrationId',
    authorizePermission(
        PERMISSIONS.VIEW_MY_ARCHIVE,
        PERMISSIONS.FINAL_DOCUMENT_REVIEW,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
    ),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
    archiveController.getArchiveByRegistration,
);

const preDefenseGuards = [
    authorizePermission(PERMISSIONS.SUBMIT_PRE_DEFENSE_ARCHIVE),
    [
        (req, res, next) => {
            if (req.params.registrationId && !req.body.registrationId) {
                req.body.registrationId = parseInt(req.params.registrationId, 10);
            }
            next();
        },
        body('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('reportFileUrl').optional({ nullable: true }).isString(),
        body('reportFileName').optional({ nullable: true }).isString(),
        body('slideFileUrl').optional({ nullable: true }).isString(),
        body('slideFileName').optional({ nullable: true }).isString(),
        body('sourceCodeUrl').optional({ nullable: true }).isString(),
        body('demoVideoUrl').optional({ nullable: true }).isString(),
        body('notes').optional({ nullable: true }).isString(),
        body('summary').optional({ nullable: true }).isString(),
        validateRequest,
    ],
];

// 3.5. Sinh vien nop ho so luu chieu so bo truoc bao ve (Pre-defense)
router.post(
    '/pre-defense',
    preDefenseGuards,
    archiveController.submitPreDefenseArchive,
);

router.post(
    '/registrations/:registrationId/pre-defense',
    [
        authorizePermission(PERMISSIONS.SUBMIT_PRE_DEFENSE_ARCHIVE),
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('reportFileUrl').optional({ nullable: true }).isString(),
        body('reportFileName').optional({ nullable: true }).isString(),
        body('slideFileUrl').optional({ nullable: true }).isString(),
        body('slideFileName').optional({ nullable: true }).isString(),
        body('sourceCodeUrl').optional({ nullable: true }).isString(),
        body('demoVideoUrl').optional({ nullable: true }).isString(),
        body('notes').optional({ nullable: true }).isString(),
        body('summary').optional({ nullable: true }).isString(),
        validateRequest,
    ],
    archiveController.submitPreDefenseArchive,
);

const finalArchiveGuards = [
    authorizePermission(PERMISSIONS.SUBMIT_FINAL_ARCHIVE),
    [
        (req, res, next) => {
            if (!req.body.registrationId && req.params.registrationId) {
                req.body.registrationId = parseInt(req.params.registrationId, 10);
            }
            next();
        },
        body('reportFileUrl').optional({ nullable: true }).isString(),
        body('reportFileName').optional({ nullable: true }).isString(),
        body('reportWordFileUrl').optional({ nullable: true }).isString(),
        body('reportWordFileName').optional({ nullable: true }).isString(),
        body('reportPdfFileUrl').optional({ nullable: true }).isString(),
        body('reportPdfFileName').optional({ nullable: true }).isString(),
        body('slideFileUrl').optional({ nullable: true }).isString(),
        body('slideFileName').optional({ nullable: true }).isString(),
        body('sourceCodeUrl').optional({ nullable: true }).isString(),
        body('demoVideoUrl').optional({ nullable: true }).isString(),
        body('bm03FileUrl').optional({ nullable: true }).isString(),
        body('bm04FileUrl').optional({ nullable: true }).isString(),
        body('summary').optional({ nullable: true }).isString(),
        validateRequest,
    ],
];

// 4. Sinh vien nop hoac cap nhat ho so luu chieu
router.post(
    '/registrations/:registrationId',
    finalArchiveGuards,
    archiveController.submitArchive,
);

router.post(
    '/final',
    finalArchiveGuards,
    archiveController.submitArchive,
);

// 5. GVHD / Admin nghiem thu ho so luu chieu
router.post(
    '/registrations/:registrationId/review',
    authorizePermission(PERMISSIONS.FINAL_DOCUMENT_REVIEW),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('decision').isIn(['APPROVED', 'REVISION_REQUIRED']).withMessage('decision phải là APPROVED hoặc REVISION_REQUIRED.'),
        body('reviewerNotes').optional({ nullable: true }).isString(),
        validateRequest,
    ],
    archiveController.reviewArchive,
);

// 6. Trich xuat Giay Xac Nhan Hoan Thanh Do An (Clearance Certificate)
router.get(
    '/registrations/:registrationId/clearance-certificate',
    authorizePermission(
        PERMISSIONS.VIEW_CLEARANCE_CERTIFICATES,
        PERMISSIONS.VIEW_MY_ARCHIVE,
        PERMISSIONS.FINAL_DOCUMENT_REVIEW,
    ),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
    archiveController.getClearanceCertificate,
);

// 7. Upload phien ban tai lieu bao ve / luu chieu (1 trong 4 loai)
const fileUploadGuards = [
    authorizePermission(
        PERMISSIONS.VIEW_MY_ARCHIVE,
        PERMISSIONS.SUBMIT_PRE_DEFENSE_ARCHIVE,
        PERMISSIONS.SUBMIT_FINAL_ARCHIVE,
        PERMISSIONS.FINAL_DOCUMENT_REVIEW,
    ),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('documentType').isString().notEmpty().withMessage('documentType không được để trống.'),
        body('assetId').optional({ nullable: true }).isString(),
        body('fileUrl').optional({ nullable: true }).isString(),
        body('demoVideoExternalUrl').optional({ nullable: true }),
        body('fileName').optional({ nullable: true }).isString(),
        body('fileSizeBytes').optional({ nullable: true }).isInt(),
        body('checksum').optional({ nullable: true }).isString(),
        validateRequest,
    ],
];

router.post(
    ['/registration/:registrationId/files', '/registrations/:registrationId/files'],
    fileUploadGuards,
    archiveController.uploadDocumentVersion,
);

// 8. Lay ho so 6 tai lieu bao ve & cua so thoi gian
const dossierGuards = [
    authorizePermission(
        PERMISSIONS.VIEW_MY_ARCHIVE,
        PERMISSIONS.FINAL_DOCUMENT_REVIEW,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        PERMISSIONS.VIEW_DEFENSE_GRADING,
        PERMISSIONS.DEFENSE_SCORE_SUBMIT,
        PERMISSIONS.DEFENSE_SCORE_VIEW,
    ),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
];

router.get(
    ['/registration/:registrationId/dossier', '/registrations/:registrationId/dossier'],
    dossierGuards,
    archiveController.getDefenseDossier,
);

// 9. Chup snapshot bat bien 00:00 ngay bao ve
const zeroHourSnapshotGuards = [
    authorizePermission(
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
    ),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
];

router.post(
    ['/registration/:registrationId/snapshots/defense-zero-hour', '/registrations/:registrationId/snapshots/defense-zero-hour'],
    zeroHourSnapshotGuards,
    archiveController.captureDefenseZeroHourSnapshot,
);

// 10. Dong cong nop luu chieu ngay thu 15
const closeWindowGuards = [
    authorizePermission(
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
    ),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
];

router.post(
    ['/registration/:registrationId/close-window', '/registrations/:registrationId/close-window'],
    closeWindowGuards,
    archiveController.closeArchiveWindow,
);

// 10.5. Mo lai / gia han cua so nop luu chieu sau ngay 15 (GIAM_DOC_CHUONG_TRINH / THU_KY)
const reopenWindowGuards = [
    authorizePermission(PERMISSIONS.ARCHIVE_WINDOW_MANAGE),
    [
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('newClosesAt').isISO8601().withMessage('newClosesAt phải là ngày giờ ISO8601 hợp lệ.'),
        body('reason')
            .isString()
            .trim()
            .isLength({ min: 10, max: 1000 })
            .withMessage('Lý do gia hạn phải từ 10 đến 1000 ký tự.'),
        validateRequest,
    ],
];

router.post(
    ['/registration/:registrationId/reopen-window', '/registrations/:registrationId/reopen-window'],
    reopenWindowGuards,
    archiveController.reopenArchiveWindow,
);

// 11. GVHD duyệt chuyên môn/nội dung lưu chiểu (Tầng 1)
const mentorReviewGuards = [
    authorizePermission(PERMISSIONS.ARCHIVE_MENTOR_REVIEW),
    [
        param('id').optional().isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('status').isIn(['APPROVED', 'REVISION_REQUIRED', 'REJECTED']).withMessage('status phải là APPROVED, REVISION_REQUIRED hoặc REJECTED.'),
        body('notes').optional({ nullable: true }).isString(),
        body('versionFeedbacks').optional().isArray(),
        validateRequest,
    ],
];

router.post(
    ['/:id/mentor-review', '/registrations/:registrationId/mentor-review'],
    mentorReviewGuards,
    archiveController.mentorReviewArchive,
);

// 12. Thư ký duyệt thủ tục/thành phần hồ sơ lưu chiểu (Tầng 2)
const academicAffairsReviewGuards = [
    authorizePermission(PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW),
    [
        param('id').optional().isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('status').isIn(['APPROVED', 'REVISION_REQUIRED', 'REJECTED']).withMessage('status phải là APPROVED, REVISION_REQUIRED hoặc REJECTED.'),
        body('notes').optional({ nullable: true }).isString(),
        body('versionFeedbacks').optional().isArray(),
        validateRequest,
    ],
];

router.post(
    ['/:id/academic-affairs-review', '/registrations/:registrationId/academic-affairs-review'],
    academicAffairsReviewGuards,
    archiveController.academicAffairsReviewArchive,
);

// 13. Giám đốc chương trình ký Giấy xác nhận hoàn thành đồ án
const signCertificateGuards = [
    authorizePermission(PERMISSIONS.CLEARANCE_CERTIFICATE_SIGN),
    [
        param('id').optional().isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('expectedPayloadHash').optional({ nullable: true }).isString(),
        validateRequest,
    ],
];

router.post(
    ['/:id/sign-certificate', '/registrations/:registrationId/sign-certificate'],
    signCertificateGuards,
    archiveController.signClearanceCertificate,
);

// 14. Trigger sweep job an toan
const sweepGuards = [
    authorizePermission(PERMISSIONS.DEFENSE_COUNCIL_MANAGE),
    [
        body('now').optional({ nullable: true }).isISO8601(),
        validateRequest,
    ],
];

router.post(
    '/sweep',
    sweepGuards,
    archiveController.runSweepJob,
);

module.exports = router;

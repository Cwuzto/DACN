const express = require('express');
const { body, param, query } = require('express-validator');
const registrationController = require('../controllers/registrationController');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');

const router = express.Router();

router.use(authenticate);

router.get(
    ['/my', '/my-registration'],
    [
        authorizePermission(PERMISSIONS.VIEW_MY_REGISTRATION),
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.getMyRegistration,
);

router.get(
    '/my-project-enrollments',
    [
        authorizePermission(PERMISSIONS.VIEW_MY_REGISTRATION, PERMISSIONS.VIEW_PROJECT_ENROLLMENTS),
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.getMyProjectEnrollments,
);

router.get(
    '/',
    [
        authorizePermission(
            PERMISSIONS.VIEW_MENTORED_STUDENTS,
            PERMISSIONS.VIEW_MENTOR_STUDENTS,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.VIEW_COUNCIL_ASSIGNMENTS,
            PERMISSIONS.BM03_REVIEW,
            PERMISSIONS.OUTLINE_REVIEW,
            PERMISSIONS.REPORT_VIEW,
            PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
            PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
            PERMISSIONS.VIEW_BM02_REVIEWS,
            PERMISSIONS.BM02_REVIEW,
            PERMISSIONS.VIEW_PROJECT_PERIODS,
            PERMISSIONS.SEMESTER_MANAGE,
            PERMISSIONS.VIEW_ASSIGNMENT_DECISIONS,
        ),
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('status')
            .optional()
            .custom((val) => {
                const validStatuses = [
                    'REGISTERED', 'PENDING', 'APPROVED', 'REJECTED',
                    'BM01_SUBMITTED', 'BM01_NEEDS_REVISION', 'BM01_PASSED',
                    'BM02_SUBMITTED', 'BM02_NEEDS_REVISION', 'BM02_RESUBMITTED', 'BM02_EXCEPTION_REVIEW',
                    'DECISION_ISSUED', 'IN_PROGRESS', 'IN_PROGRESS_BM03',
                    'BM03_SIGNATURE_PENDING', 'CHECKPOINT_SIGNATURE_APPEAL_OPEN',
                    'CHECKPOINT_SIGNATURE_APPEAL_SUBMITTED', 'CHECKPOINT_SIGNATURE_APPEAL_REVIEW',
                    'SIGNATURE_APPEAL_RESOLVED', 'BM03_PASSED', 'BM04_REVIEW',
                    'DEFENSE_READY', 'AWAITING_SCORES', 'AWAITING_FINAL_APPROVAL',
                    'DEFENSE_PASSED', 'DEFENSE_FAILED', 'SUBMITTED', 'DEFENDED',
                    'COMPLETED', 'DROPPED', 'WITHDRAWN',
                    'TERMINATED_FAILED_PROGRESS', 'TERMINATED_BM01', 'TERMINATED_BM02', 'TERMINATED_BM04',
                ];
                const parts = String(val).split(',').map((s) => s.trim());
                if (!parts.every((p) => validStatuses.includes(p))) {
                    throw new Error('status không hợp lệ.');
                }
                return true;
            }),
        query('unassignedCouncilOnly')
            .optional()
            .isIn(['true', 'false'])
            .withMessage('unassignedCouncilOnly chỉ nhận true/false.'),
        query('councilType')
            .optional()
            .isIn(['OUTLINE_REVIEW', 'DEFENSE_COUNCIL'])
            .withMessage('councilType không hợp lệ.'),
        query('stalePendingOnly')
            .optional()
            .isIn(['true', 'false'])
            .withMessage('stalePendingOnly chỉ nhận true/false.'),
        query('asCouncilChairman')
            .optional()
            .isIn(['true', 'false'])
            .withMessage('asCouncilChairman chỉ nhận true/false.'),
        validateRequest,
    ],
    registrationController.getAllRegistrations,
);

router.post(
    ['/', '/register'],
    [
        authorizePermission(PERMISSIONS.REGISTER_TOPIC),
        body('topicId').isInt({ min: 1 }).withMessage('topicId phải là số nguyên dương.'),
        body('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.registerTopic,
);

const handleRegistrationGuards = [
    authorizePermission(PERMISSIONS.MENTOR_REQUEST_REVIEW),
    param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
    (req, res, next) => {
        if (!req.body.action && req.body.status) {
            req.body.action = req.body.status === 'APPROVED' ? 'APPROVE' : req.body.status === 'REJECTED' ? 'REJECT' : req.body.status;
        }
        next();
    },
    body('action').isIn(['APPROVE', 'REJECT']).withMessage('action phải là APPROVE hoặc REJECT.'),
    body('rejectReason')
        .custom((val, { req }) => {
            if (req.body?.action === 'REJECT') {
                if (!val || typeof val !== 'string' || !val.trim()) {
                    throw new Error('Vui lòng nhập lý do từ chối.');
                }
            }
            return true;
        }),
    validateRequest,
];

router.patch(
    ['/:id/approve', '/:id/status'],
    handleRegistrationGuards,
    registrationController.handleRegistration,
);

router.patch(
    '/:id/drop',
    [
        authorizePermission(PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reason').isString().trim().notEmpty().withMessage('reason bắt buộc và không được rỗng.'),
        validateRequest,
    ],
    registrationController.dropRegistration,
);

router.post(
    '/:id/withdraw',
    [
        authorizePermission(PERMISSIONS.REGISTRATION_CANCEL, PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reason').isString().trim().notEmpty().withMessage('reason bắt buộc và không được rỗng.'),
        validateRequest,
    ],
    registrationController.withdrawRegistration,
);

router.patch(
    '/:id/force-decision',
    [
        authorizePermission(PERMISSIONS.MENTOR_ASSIGN),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('action').isIn(['FORCE_APPROVE', 'FORCE_REJECT']).withMessage('action không hợp lệ.'),
        body('rejectReason').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    registrationController.forceDecisionRegistration,
);

const outlineReviewGuards = [
    authorizePermission(PERMISSIONS.OUTLINE_APPROVE, PERMISSIONS.OUTLINE_REVIEW),
    param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
    body().custom((body) => {
        const val = body.status || body.decision;
        if (!val || !['PASSED', 'REVISION_REQUIRED', 'NEEDS_REVISION', 'FAIL', 'FAILED', 'REJECT', 'APPROVE'].includes(val)) {
            throw new Error('Trạng thái hoặc quyết định xét duyệt đề cương không hợp lệ.');
        }
        return true;
    }),
    body('feedback').optional({ nullable: true }).isString(),
    body('reviewComment').optional({ nullable: true }).isString(),
    validateRequest,
];

router.patch(
    '/:id/outline-review',
    outlineReviewGuards,
    registrationController.updateOutlineReview,
);

router.put(
    '/:id/outline-review',
    outlineReviewGuards,
    registrationController.updateOutlineReview,
);

// Nộp BM02 (Đơn đăng ký đề tài chính thức)
router.post(
    '/bm02-submit',
    [
        authorizePermission(PERMISSIONS.SUBMIT_BM02),
        body('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.submitBM02,
);

router.post(
    ['/bm02/:id/review', '/:id/bm02-reviews'],
    [
        authorizePermission(PERMISSIONS.BM02_REVIEW),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('action').isIn(['APPROVE', 'RETURN_FOR_REVISION', 'EXCEPTION_REVIEW']).withMessage('action không hợp lệ.'),
        body('issues').optional({ nullable: true }).isArray().withMessage('issues phải là một mảng.'),
        validateRequest,
    ],
    registrationController.reviewCurrentBM02,
);

const titleAdjustmentGuards = [
    authorizePermission(PERMISSIONS.RENAME_TOPIC),
    (req, res, next) => {
        if (!req.body.registrationId && req.params.id) {
            req.body.registrationId = parseInt(req.params.id, 10);
        }
        next();
    },
    body('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
    body('newTitle').isString().trim().notEmpty().withMessage('newTitle không được để trống.'),
    body('reason').isString().trim().notEmpty().withMessage('reason không được để trống.'),
    validateRequest,
];

// Điều chỉnh tên đề tài (trong hạn 7 ngày sau Quyết định)
router.post(
    '/adjust-title',
    titleAdjustmentGuards,
    registrationController.requestTitleAdjustment,
);

router.patch(
    '/:id/title-adjustment',
    titleAdjustmentGuards,
    registrationController.requestTitleAdjustment,
);

router.put(
    '/adjust-title/:id/review',
    [
        authorizePermission(PERMISSIONS.TOPIC_UPDATE_OWN),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('action').isIn(['APPROVE', 'REJECT']).withMessage('action phải là APPROVE hoặc REJECT.'),
        validateRequest,
    ],
    registrationController.reviewTitleAdjustment,
);

router.get(
    '/adjust-title/my',
    authorizePermission(PERMISSIONS.VIEW_MY_REGISTRATION, PERMISSIONS.RENAME_TOPIC),
    registrationController.getMyTitleAdjustments,
);

router.get(
    '/adjust-title/pending',
    authorizePermission(PERMISSIONS.TOPIC_UPDATE_OWN),
    registrationController.getPendingTitleAdjustments,
);

router.post(
    '/:id/transfer-mentor',
    [
        authorizePermission(PERMISSIONS.MENTOR_ASSIGNMENT_ADJUST),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('newMentorId').isInt({ min: 1 }).withMessage('newMentorId phải là số nguyên dương.'),
        body('reason').isString().trim().notEmpty().withMessage('reason không được để trống.'),
        validateRequest,
    ],
    registrationController.transferTopicMentor,
);

router.get(
    '/:id/mentor-transfers',
    [
        authenticate,
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.getMentorTransferHistory,
);

const cancelRegistrationGuards = [
    authorizePermission(PERMISSIONS.REGISTRATION_CANCEL),
    param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
    validateRequest,
];

router.delete(
    '/:id',
    cancelRegistrationGuards,
    registrationController.cancelRegistration,
);

router.post(
    '/:id/cancel',
    cancelRegistrationGuards,
    registrationController.cancelRegistration,
);

router.get(
    '/:id',
    [
        authorizePermission(
            PERMISSIONS.VIEW_MY_REGISTRATION,
            PERMISSIONS.VIEW_MENTOR_STUDENTS,
            PERMISSIONS.VIEW_MENTORED_STUDENTS,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.BM02_REVIEW,
            PERMISSIONS.VIEW_BM02_REVIEWS,
            PERMISSIONS.BM03_REVIEW,
            PERMISSIONS.OUTLINE_REVIEW,
            PERMISSIONS.SEMESTER_MANAGE,
            PERMISSIONS.VIEW_PROJECT_PERIODS,
        ),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.getRegistrationById,
);

router.get(
    '/:id/history',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.getRegistrationHistory,
);

router.get(
    '/:id/allowed-actions',
    [
        authorizePermission(
            PERMISSIONS.VIEW_MY_REGISTRATION,
            PERMISSIONS.VIEW_MENTOR_STUDENTS,
            PERMISSIONS.VIEW_MENTORED_STUDENTS,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.BM03_REVIEW,
            PERMISSIONS.OUTLINE_REVIEW,
        ),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    registrationController.getAllowedActions,
);

module.exports = router;

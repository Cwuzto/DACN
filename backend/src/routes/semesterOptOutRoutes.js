const express = require('express');
const { body, param, query } = require('express-validator');
const {
    getMyOptOutRequests,
    createOptOutRequest,
    withdrawOptOutRequest,
    listSemesterOptOutRequests,
    reviewOptOutRequest,
    bulkApproveOptOutRequests,
    exportOptOutAndRosterExcel,
} = require('../controllers/semesterOptOutController');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');

const router = express.Router();

router.use(authenticate);

router.get(
    '/me',
    [
        authorizePermission(PERMISSIONS.VIEW_MY_REGISTRATION),
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    getMyOptOutRequests,
);

router.post(
    '/',
    [
        authorizePermission(PERMISSIONS.REGISTER_TOPIC, PERMISSIONS.VIEW_MY_REGISTRATION),
        body('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('reason')
            .isString()
            .trim()
            .isLength({ min: 10, max: 1000 })
            .withMessage('Lý do không tham gia đợt phải từ 10 đến 1000 ký tự.'),
        validateRequest,
    ],
    createOptOutRequest,
);

router.patch(
    '/:id/withdraw',
    [
        authorizePermission(PERMISSIONS.REGISTER_TOPIC, PERMISSIONS.VIEW_MY_REGISTRATION),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    withdrawOptOutRequest,
);

router.get(
    '/semester/:semesterId',
    [
        authorizePermission(
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_ENROLLMENTS,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
            PERMISSIONS.MENTOR_ASSIGN,
        ),
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('status')
            .optional()
            .isIn(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'])
            .withMessage('status không hợp lệ.'),
        validateRequest,
    ],
    listSemesterOptOutRequests,
);

router.patch(
    '/:id/review',
    [
        authorizePermission(
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
            PERMISSIONS.MENTOR_ASSIGN,
        ),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('action').isIn(['APPROVE', 'REJECT']).withMessage('action phải là APPROVE hoặc REJECT.'),
        body('reviewNote')
            .optional({ nullable: true })
            .isString()
            .isLength({ max: 1000 })
            .withMessage('Ghi chú tối đa 1000 ký tự.')
            .custom((val, { req }) => {
                if (req.body?.action === 'REJECT' && (!val || !String(val).trim())) {
                    throw new Error('Vui lòng nhập lý do từ chối.');
                }
                return true;
            }),
        validateRequest,
    ],
    reviewOptOutRequest,
);

router.post(
    '/semester/:semesterId/bulk-approve',
    [
        authorizePermission(
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
            PERMISSIONS.MENTOR_ASSIGN,
        ),
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('requestIds')
            .isArray({ min: 1, max: 500 })
            .withMessage('requestIds phải là mảng từ 1 đến 500 phần tử.'),
        body('requestIds.*').isInt({ min: 1 }).withMessage('requestId không hợp lệ.'),
        body('reviewNote')
            .optional({ nullable: true })
            .isString()
            .isLength({ max: 1000 })
            .withMessage('Ghi chú tối đa 1000 ký tự.'),
        validateRequest,
    ],
    bulkApproveOptOutRequests,
);

router.get(
    '/semester/:semesterId/export-excel',
    [
        authorizePermission(
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_ENROLLMENTS,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
            PERMISSIONS.MENTOR_ASSIGN,
        ),
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('type')
            .optional()
            .isIn(['opt_out', 'active_roster'])
            .withMessage('type chỉ nhận opt_out hoặc active_roster.'),
        validateRequest,
    ],
    exportOptOutAndRosterExcel,
);

module.exports = router;


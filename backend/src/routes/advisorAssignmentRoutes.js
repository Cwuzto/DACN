const express = require('express');
const { body, param, query } = require('express-validator');
const {
    getMyAdvisorAssignment,
    getSemesterAdvisorDashboard,
    suggestBalancedAssignments,
    assignAdvisorsToStudents,
    cancelAdvisorAssignment,
} = require('../controllers/advisorAssignmentController');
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
    getMyAdvisorAssignment,
);

router.get(
    '/semester/:semesterId',
    [
        authorizePermission(
            PERMISSIONS.MENTOR_ASSIGN,
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.VIEW_PROJECT_ENROLLMENTS,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
        ),
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    getSemesterAdvisorDashboard,
);

router.post(
    '/semester/:semesterId/suggest',
    [
        authorizePermission(
            PERMISSIONS.MENTOR_ASSIGN,
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
        ),
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('studentIds').optional().isArray({ max: 500 }).withMessage('studentIds tối đa 500 phần tử.'),
        body('studentIds.*').optional().isInt({ min: 1 }).withMessage('studentId không hợp lệ.'),
        body('includeAlreadyAssigned').optional().isBoolean().withMessage('includeAlreadyAssigned phải là boolean.'),
        validateRequest,
    ],
    suggestBalancedAssignments,
);

router.post(
    '/semester/:semesterId/assign',
    [
        authorizePermission(
            PERMISSIONS.MENTOR_ASSIGN,
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
        ),
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('assignments')
            .isArray({ min: 1, max: 500 })
            .withMessage('assignments phải là mảng từ 1 đến 500 phần tử.'),
        body('assignments.*.studentId').isInt({ min: 1 }).withMessage('studentId không hợp lệ.'),
        body('assignments.*.mentorId').isInt({ min: 1 }).withMessage('mentorId không hợp lệ.'),
        body('assignments.*.projectCatalogId')
            .optional({ nullable: true })
            .isInt({ min: 1 })
            .withMessage('projectCatalogId không hợp lệ.'),
        body('assignments.*.note')
            .optional({ nullable: true })
            .isString()
            .isLength({ max: 1000 })
            .withMessage('Ghi chú tối đa 1000 ký tự.'),
        body('customDeadline')
            .optional({ nullable: true })
            .isISO8601()
            .withMessage('customDeadline phải đúng định dạng thời gian ISO8601.'),
        validateRequest,
    ],
    assignAdvisorsToStudents,
);

router.delete(
    '/:id',
    [
        authorizePermission(
            PERMISSIONS.MENTOR_ASSIGN,
            PERMISSIONS.ENROLLMENT_MANAGE,
            PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
        ),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    cancelAdvisorAssignment,
);

module.exports = router;


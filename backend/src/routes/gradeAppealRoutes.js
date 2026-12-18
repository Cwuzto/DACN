const express = require('express');
const { body, param, query } = require('express-validator');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const gradeAppealController = require('../controllers/gradeAppealController');

const router = express.Router();

router.use(authenticate);

router.get(
    '/',
    [
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        query('status').optional().isString().trim(),
        query('search').optional().isString().trim(),
        validateRequest,
    ],
    gradeAppealController.listGradeAppeals,
);

router.post(
    '/',
    [
        body('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('reason').isString().trim().isLength({ min: 15 }).withMessage('reason phải có ít nhất 15 ký tự.'),
        body('evidenceUrl').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    gradeAppealController.createGradeAppeal,
);

router.post(
    '/:id/academic-review',
    [
        authorizePermission(PERMISSIONS.DEFENSE_ABSENCE_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('note').isString().trim().isLength({ min: 5 }).withMessage('note phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    gradeAppealController.recordAcademicReview,
);

router.post(
    '/:id/decision',
    [
        authorizePermission(PERMISSIONS.GRADE_APPEAL_DECIDE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('decision').isIn(['APPROVE_REGRADE', 'REJECT']).withMessage('decision chỉ nhận APPROVE_REGRADE hoặc REJECT.'),
        body('finalDecisionNote').isString().trim().isLength({ min: 5 }).withMessage('finalDecisionNote phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    gradeAppealController.decideGradeAppeal,
);

router.post(
    '/:id/resolve',
    [
        authorizePermission(PERMISSIONS.GRADE_APPEAL_DECIDE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('updatedScoreSnapshot').optional({ nullable: true }).isFloat({ min: 0, max: 10 }).withMessage('updatedScoreSnapshot phải từ 0 đến 10.'),
        body('finalDecisionNote').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    gradeAppealController.resolveGradeAppeal,
);

module.exports = router;


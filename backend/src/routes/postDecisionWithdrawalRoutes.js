const express = require('express');
const { body, param, query } = require('express-validator');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const postDecisionWithdrawalController = require('../controllers/postDecisionWithdrawalController');
const { REQUEST_TYPES } = require('../services/postDecisionWithdrawalService');

const router = express.Router();

router.use(authenticate);

router.get(
    '/',
    [
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        query('status').optional().isString().trim(),
        query('requestType').optional().isString().trim(),
        query('search').optional().isString().trim(),
        validateRequest,
    ],
    postDecisionWithdrawalController.listWithdrawalRequests,
);

router.get(
    '/:id',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    postDecisionWithdrawalController.getWithdrawalRequestById,
);

router.post(
    '/',
    [
        body('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('requestType').optional().isIn(REQUEST_TYPES).withMessage('requestType không hợp lệ.'),
        body('reason').isString().trim().isLength({ min: 15 }).withMessage('reason phải có ít nhất 15 ký tự.'),
        body('evidenceUrl').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    postDecisionWithdrawalController.createWithdrawalRequest,
);

router.post(
    '/:id/cancel',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    postDecisionWithdrawalController.cancelWithdrawalRequest,
);

router.post(
    '/:id/advisor-review',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('advisorComment').isString().trim().isLength({ min: 5 }).withMessage('advisorComment phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    postDecisionWithdrawalController.advisorReviewWithdrawal,
);

router.post(
    '/:id/academic-affairs-note',
    [
        authorizePermission(PERMISSIONS.DEADLINE_EXTENSION_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('note').isString().trim().isLength({ min: 5 }).withMessage('note phải có ít nhất 5 ký tự.'),
        body('escalateToInstitute').optional().isBoolean(),
        validateRequest,
    ],
    postDecisionWithdrawalController.recordAcademicAffairsNote,
);

router.post(
    '/:id/decision',
    [
        authorizePermission(PERMISSIONS.POST_DECISION_WITHDRAWAL_APPROVE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('decision').isIn(['APPROVE', 'REJECT']).withMessage('decision chỉ nhận APPROVE hoặc REJECT.'),
        body('decisionNumber').optional({ nullable: true }).isString().trim(),
        body('reviewNote').isString().trim().isLength({ min: 5 }).withMessage('reviewNote phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    postDecisionWithdrawalController.decideWithdrawalRequest,
);

module.exports = router;

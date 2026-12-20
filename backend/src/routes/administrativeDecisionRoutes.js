const express = require('express');
const { body, param, query } = require('express-validator');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const administrativeDecisionController = require('../controllers/administrativeDecisionController');
const { DECISION_TYPES, ALLOWED_SIGNER_TITLES } = require('../services/administrativeDecisionService');

const router = express.Router();

router.use(authenticate);

router.get(
    '/next-number',
    [
        authorizePermission(
            PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.VIEW_ALL_TOPICS,
            PERMISSIONS.REPORT_VIEW,
        ),
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('decisionType').optional().isString().trim(),
        query('signedDate').optional().isISO8601().withMessage('signedDate không hợp lệ.'),
        validateRequest,
    ],
    administrativeDecisionController.getNextDecisionNumber,
);

router.get(
    '/',
    [
        authorizePermission(
            PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.VIEW_ALL_TOPICS,
            PERMISSIONS.REPORT_VIEW,
        ),
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('councilId').optional().isInt({ min: 1 }).withMessage('councilId phải là số nguyên dương.'),
        query('decisionType').optional().isString().trim(),
        query('status').optional().isString().trim(),
        query('search').optional().isString().trim(),
        validateRequest,
    ],
    administrativeDecisionController.listDecisions,
);

router.get(
    '/:id/export-excel',
    [
        authorizePermission(
            PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.VIEW_ALL_TOPICS,
            PERMISSIONS.REPORT_VIEW,
        ),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    administrativeDecisionController.exportDecisionExcel,
);

router.get(
    '/:id',
    [
        authorizePermission(
            PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
            PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
            PERMISSIONS.VIEW_ALL_TOPICS,
            PERMISSIONS.REPORT_VIEW,
        ),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    administrativeDecisionController.getDecisionById,
);

router.post(
    '/',
    [
        authorizePermission(PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE),
        body('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('councilId').optional({ nullable: true }).isInt({ min: 1 }).withMessage('councilId phải là số nguyên dương.'),
        body('decisionType').isIn(DECISION_TYPES).withMessage('decisionType không hợp lệ.'),
        body('decisionNumber').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 150 }).withMessage('decisionNumber tối đa 150 ký tự.'),
        body('title').isString().trim().isLength({ min: 10 }).withMessage('title phải có ít nhất 10 ký tự.'),
        body('signedDate').optional({ nullable: true }).isISO8601().withMessage('signedDate không hợp lệ.'),
        body('signerName').optional({ nullable: true }).isString().trim().isLength({ max: 150 }).withMessage('signerName tối đa 150 ký tự.'),
        body('signerTitle').optional({ nullable: true, checkFalsy: true }).isString().trim().isLength({ max: 150 }).isIn(ALLOWED_SIGNER_TITLES).withMessage('signerTitle không hợp lệ.'),
        body('preambleText').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    administrativeDecisionController.issueDecision,
);

router.post(
    '/:id/revoke',
    [
        authorizePermission(PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('revokeReason').isString().trim().isLength({ min: 5 }).withMessage('revokeReason phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    administrativeDecisionController.revokeDecision,
);

router.post(
    '/:id/signed-pdf',
    [
        authorizePermission(PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('assetId').isString().trim().notEmpty().withMessage('assetId là bắt buộc.'),
        validateRequest,
    ],
    administrativeDecisionController.attachSignedPdf,
);

module.exports = router;


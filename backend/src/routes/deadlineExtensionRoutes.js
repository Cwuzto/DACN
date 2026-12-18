const express = require('express');
const { body, param, query } = require('express-validator');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const deadlineExtensionController = require('../controllers/deadlineExtensionController');
const { MILESTONE_TYPES } = require('../services/deadlineExtensionService');

const router = express.Router();

router.use(authenticate);

router.get(
    '/',
    [
        query('semesterId').optional().isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        query('registrationId').optional().isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        query('status').optional().isString().trim(),
        query('milestoneType').optional().isString().trim(),
        query('search').optional().isString().trim(),
        validateRequest,
    ],
    deadlineExtensionController.listDeadlineExtensions,
);

router.post(
    '/',
    [
        body('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('milestoneType').isIn(MILESTONE_TYPES).withMessage('milestoneType không hợp lệ.'),
        body('requestedDeadline').isISO8601().withMessage('requestedDeadline phải đúng định dạng ISO8601.'),
        body('reason').isString().trim().isLength({ min: 10 }).withMessage('reason phải có ít nhất 10 ký tự.'),
        body('evidenceUrl').optional({ nullable: true }).isString().trim(),
        body('directApprove').optional().isBoolean(),
        body('reviewNote').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    deadlineExtensionController.createDeadlineExtension,
);

router.post(
    '/:id/approve',
    [
        authorizePermission(PERMISSIONS.DEADLINE_EXTENSION_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('approvedDeadline').optional({ nullable: true }).isISO8601().withMessage('approvedDeadline phải đúng định dạng ISO8601.'),
        body('reviewNote').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    deadlineExtensionController.approveDeadlineExtension,
);

router.post(
    '/:id/reject',
    [
        authorizePermission(PERMISSIONS.DEADLINE_EXTENSION_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reviewNote').isString().trim().isLength({ min: 5 }).withMessage('reviewNote phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    deadlineExtensionController.rejectDeadlineExtension,
);

router.post(
    '/:id/revoke',
    [
        authorizePermission(PERMISSIONS.DEADLINE_EXTENSION_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reviewNote').isString().trim().isLength({ min: 5 }).withMessage('reviewNote phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    deadlineExtensionController.revokeDeadlineExtension,
);

module.exports = router;


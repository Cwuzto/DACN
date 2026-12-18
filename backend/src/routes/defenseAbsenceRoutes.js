const express = require('express');
const { body, param, query } = require('express-validator');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const defenseAbsenceController = require('../controllers/defenseAbsenceController');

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
    defenseAbsenceController.listAbsenceRequests,
);

router.post(
    '/',
    [
        body('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('reason').isString().trim().isLength({ min: 15 }).withMessage('reason phải có ít nhất 15 ký tự.'),
        body('evidenceUrl').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    defenseAbsenceController.createAbsenceRequest,
);

router.post(
    '/:id/approve-excused',
    [
        authorizePermission(PERMISSIONS.DEFENSE_ABSENCE_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reviewNote').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    defenseAbsenceController.approveExcusedAbsence,
);

router.post(
    '/:id/reject',
    [
        authorizePermission(PERMISSIONS.DEFENSE_ABSENCE_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reviewNote').isString().trim().isLength({ min: 5 }).withMessage('reviewNote phải có ít nhất 5 ký tự.'),
        validateRequest,
    ],
    defenseAbsenceController.rejectAbsenceRequest,
);

router.post(
    '/:id/assign-supplementary',
    [
        authorizePermission(PERMISSIONS.DEFENSE_ABSENCE_MANAGE),
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('supplementaryCouncilId').isInt({ min: 1 }).withMessage('supplementaryCouncilId phải là số nguyên dương.'),
        body('reviewNote').optional({ nullable: true }).isString().trim(),
        validateRequest,
    ],
    defenseAbsenceController.assignSupplementaryCouncil,
);

module.exports = router;


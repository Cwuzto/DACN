const express = require('express');
const { query } = require('express-validator');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const auditLogController = require('../controllers/auditLogController');

const router = express.Router();

router.use(authenticate);
router.use(authorizePermission(PERMISSIONS.AUDIT_LOG_VIEW));

const filterQueryValidators = [
    query('search').optional().isString().trim(),
    query('userId').optional().isInt({ min: 1 }).withMessage('userId phải là số nguyên dương.'),
    query('action').optional().isString().trim(),
    query('entityType').optional().isString().trim(),
    query('dateFrom').optional().isISO8601().withMessage('dateFrom không đúng định dạng ngày.'),
    query('dateTo').optional().isISO8601().withMessage('dateTo không đúng định dạng ngày.'),
];

router.get(
    '/',
    [
        ...filterQueryValidators,
        query('page').optional().isInt({ min: 1 }).withMessage('page phải là số nguyên dương.'),
        query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit phải từ 1 đến 100.'),
        validateRequest,
    ],
    auditLogController.listAuditLogs,
);

router.get(
    '/export-excel',
    [
        ...filterQueryValidators,
        validateRequest,
    ],
    auditLogController.exportAuditLogsExcel,
);

module.exports = router;


const router = require('express').Router();
const { body, param, query } = require('express-validator');
const notificationController = require('../controllers/notificationController');
const { authenticate, authenticateToken, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');

router.use(authenticate);

router.get(
    '/my',
    [
        query('unreadOnly')
            .optional()
            .isIn(['true', 'false'])
            .withMessage('unreadOnly chỉ nhận true/false.'),
        validateRequest,
    ],
    notificationController.getMyNotifications
);

router.patch(
    '/:id/read',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    notificationController.markNotificationRead
);
router.patch('/read-all', notificationController.markAllNotificationsRead);
router.delete(
    '/:id',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    notificationController.deleteMyNotification
);

router.post(
    '/lecturer-broadcast',
    authenticateToken,
    notificationController.sendLecturerBroadcast
);

router.get('/history', authorizePermission(PERMISSIONS.VIEW_NOTIFICATIONS, PERMISSIONS.NOTIFICATION_MANAGE), notificationController.getNotificationHistory);
router.get('/templates', authorizePermission(PERMISSIONS.VIEW_NOTIFICATIONS, PERMISSIONS.NOTIFICATION_MANAGE), notificationController.getNotificationTemplates);
router.put(
    '/templates/:key',
    [
        authorizePermission(PERMISSIONS.NOTIFICATION_MANAGE),
        param('key').isString().trim().notEmpty().withMessage('key bắt buộc phải là chuỗi.'),
        body('name').optional().isString().trim().notEmpty().withMessage('name phải là chuỗi.'),
        body('title').optional().isString().trim().notEmpty().withMessage('title phải là chuỗi.'),
        body('content').optional().isString().trim().notEmpty().withMessage('content phải là chuỗi.'),
        body('autoTrigger').optional().isString().trim().notEmpty().withMessage('autoTrigger phải là chuỗi.'),
        body('isActive').optional().isBoolean().withMessage('isActive phai la boolean.'),
        validateRequest,
    ],
    notificationController.updateNotificationTemplate
);
router.post(
    '/preview-audience',
    [
        authorizePermission(PERMISSIONS.VIEW_NOTIFICATIONS, PERMISSIONS.NOTIFICATION_MANAGE),
        body('targetAudience')
            .optional()
            .isIn([
                'ALL_USERS',
                'ALL_STUDENTS',
                'ALL_LECTURERS',
                'ALL_ADMINS',
                'SPECIFIC_COUNCIL',
                'SEMESTER_STUDENTS',
                'SEMESTER_LECTURERS',
                'SEMESTER_ALL',
                'DEPARTMENT_LECTURERS',
                'MAJOR_STUDENTS',
                'SPECIFIC_USERS',
            ])
            .withMessage('targetAudience không hợp lệ.'),
        body('audience')
            .optional()
            .isIn([
                'ALL_USERS',
                'ALL_STUDENTS',
                'ALL_LECTURERS',
                'ALL_ADMINS',
                'SPECIFIC_COUNCIL',
                'SEMESTER_STUDENTS',
                'SEMESTER_LECTURERS',
                'SEMESTER_ALL',
                'DEPARTMENT_LECTURERS',
                'MAJOR_STUDENTS',
                'SPECIFIC_USERS',
            ])
            .withMessage('audience không hợp lệ.'),
        body('councilId').optional({ nullable: true }).isInt({ min: 1 }).withMessage('councilId phải là số nguyên dương.'),
        body('semesterId').optional({ nullable: true }).isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('department').optional({ nullable: true }).isString().trim(),
        body('major').optional({ nullable: true }).isString().trim(),
        body('targetUserIds').optional({ nullable: true }).isArray().withMessage('targetUserIds phải là mảng.'),
        validateRequest,
    ],
    notificationController.previewBroadcastAudience
);
router.post(
    '/broadcast',
    [
        authorizePermission(PERMISSIONS.NOTIFICATION_MANAGE),
        body('title').isString().trim().notEmpty().withMessage('title bắt buộc phải là chuỗi.'),
        body('content').isString().trim().notEmpty().withMessage('content bắt buộc phải là chuỗi.'),
        body('targetAudience')
            .optional()
            .isIn([
                'ALL_USERS',
                'ALL_STUDENTS',
                'ALL_LECTURERS',
                'ALL_ADMINS',
                'SPECIFIC_COUNCIL',
                'SEMESTER_STUDENTS',
                'SEMESTER_LECTURERS',
                'SEMESTER_ALL',
                'DEPARTMENT_LECTURERS',
                'MAJOR_STUDENTS',
                'SPECIFIC_USERS',
            ])
            .withMessage('targetAudience không hợp lệ.'),
        body('audience')
            .optional()
            .isIn([
                'ALL_USERS',
                'ALL_STUDENTS',
                'ALL_LECTURERS',
                'ALL_ADMINS',
                'SPECIFIC_COUNCIL',
                'SEMESTER_STUDENTS',
                'SEMESTER_LECTURERS',
                'SEMESTER_ALL',
                'DEPARTMENT_LECTURERS',
                'MAJOR_STUDENTS',
                'SPECIFIC_USERS',
            ])
            .withMessage('audience không hợp lệ.'),
        body('type')
            .optional()
            .isIn([
                'SYSTEM',
                'TASK_REMINDER',
                'APPROVAL',
                'REGISTRATION',
                'SUBMISSION',
                'DEFENSE',
                'DEFENSE_SCHEDULE_PUBLISHED',
                'DEFENSE_SCHEDULE_ADJUSTED',
            ])
            .withMessage('type thông báo không hợp lệ.'),
        body('councilId')
            .optional({ nullable: true })
            .isInt({ min: 1 })
            .withMessage('councilId phải là số nguyên dương.'),
        body('semesterId')
            .optional({ nullable: true })
            .isInt({ min: 1 })
            .withMessage('semesterId phải là số nguyên dương.'),
        body('department')
            .optional({ nullable: true })
            .isString()
            .trim(),
        body('major')
            .optional({ nullable: true })
            .isString()
            .trim(),
        body('targetUserIds')
            .optional({ nullable: true })
            .isArray()
            .withMessage('targetUserIds phải là mảng.'),
        body('referenceUrl')
            .optional({ nullable: true })
            .isString()
            .trim(),
        validateRequest,
    ],
    notificationController.sendBroadcastNotification
);

module.exports = router;

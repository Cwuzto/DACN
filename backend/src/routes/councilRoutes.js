const express = require('express');
const { body, param } = require('express-validator');
const prisma = require('../config/database');
const {
    authenticate,
    authorizePermission,
    authorizeResolvedPermissions,
    requireCouncilRole,
    requireCouncilRoleOrPermission,
} = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { validateRequest } = require('../middlewares/validate');
const councilController = require('../controllers/councilController');
const councilMinutesController = require('../controllers/councilMinutesController');

const router = express.Router();

router.use(authenticate);

const COUNCIL_PERMISSIONS = [
    PERMISSIONS.OUTLINE_COUNCIL_MANAGE,
    PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
    PERMISSIONS.OUTLINE_REVIEW,
    PERMISSIONS.VIEW_DEFENSE_GRADING,
];

const permissionForCouncilType = (councilType) => (
    councilType === 'OUTLINE_REVIEW'
        ? PERMISSIONS.OUTLINE_COUNCIL_MANAGE
        : PERMISSIONS.DEFENSE_COUNCIL_MANAGE
);

const resolveCouncilPermissions = async (req) => {
    const councilId = parseInt(req.params.id, 10);
    const council = await prisma.council.findUnique({
        where: { id: councilId },
        select: {
            id: true,
            councilType: true,
            members: {
                where: { isActive: true },
                select: { lecturerId: true },
            },
        },
    });
    if (!council) {
        const error = new Error('Không tìm thấy hội đồng.');
        error.statusCode = 404;
        throw error;
    }
    req.authorizationCouncil = council;

    if (req.method === 'GET') {
        const isMember = council.members?.some((m) => m.lecturerId === req.user?.id);
        if (isMember) {
            return council.councilType === 'OUTLINE_REVIEW'
                ? [PERMISSIONS.OUTLINE_REVIEW]
                : [PERMISSIONS.VIEW_DEFENSE_GRADING];
        }
    }

    const required = [permissionForCouncilType(council.councilType)];
    if (req.body?.councilType && req.body.councilType !== council.councilType) {
        required.push(permissionForCouncilType(req.body.councilType));
    }
    return [...new Set(required)];
};

const authorizeCouncilById = authorizeResolvedPermissions(
    COUNCIL_PERMISSIONS,
    resolveCouncilPermissions,
);

const authorizeCouncilLogsView = async (req, res, next) => {
    try {
        const councilId = parseInt(req.params.id, 10);
        if (Number.isInteger(councilId) && councilId > 0 && req.user?.id) {
            const activeMembership = await prisma.councilMember.findFirst({
                where: {
                    councilId,
                    lecturerId: req.user.id,
                    isActive: true,
                },
                select: { id: true },
            });
            if (activeMembership) {
                return next();
            }
        }
        return authorizeCouncilById(req, res, next);
    } catch (error) {
        return next(error);
    }
};

const authorizeCouncilCreate = authorizeResolvedPermissions(
    COUNCIL_PERMISSIONS,
    async (req) => permissionForCouncilType(req.body?.councilType || 'DEFENSE_COUNCIL'),
);

router.get(
    '/',
    authorizePermission(
        PERMISSIONS.VIEW_COUNCIL_ASSIGNMENTS,
        PERMISSIONS.NOTIFICATION_MANAGE,
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        PERMISSIONS.OUTLINE_REVIEW,
        PERMISSIONS.VIEW_DEFENSE_GRADING,
        ...COUNCIL_PERMISSIONS,
    ),
    councilController.getAllCouncils
);
router.post(
    '/',
    [
        body('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('name').isString().trim().notEmpty().withMessage('name bắt buộc phải là chuỗi.'),
        body('councilType')
            .optional()
            .isIn(['OUTLINE_REVIEW', 'DEFENSE_COUNCIL'])
            .withMessage('councilType phải là OUTLINE_REVIEW hoặc DEFENSE_COUNCIL.'),
        body('location').optional({ nullable: true }).isString().withMessage('location phải là chuỗi.'),
        body('defenseDate')
            .optional({ nullable: true })
            .isISO8601()
            .withMessage('defenseDate không đúng định dạng ISO8601.'),
        body('members').optional().isArray().withMessage('members phải là mảng.'),
        body('members.*.lecturerId')
            .optional()
            .isInt({ min: 1 })
            .withMessage('lecturerId phải là số nguyên dương.'),
        body('members.*.roleInCouncil')
            .optional()
            .isIn(['CHAIRMAN', 'SECRETARY', 'REVIEWER', 'MEMBER'])
            .withMessage('roleInCouncil không hợp lệ.'),
        body('allowFourthScoringMember')
            .optional()
            .isBoolean()
            .withMessage('allowFourthScoringMember phải là boolean.'),
        validateRequest,
    ],
    authorizeCouncilCreate,
    councilController.createCouncil
);

router.post(
    '/defense-assignment/preview',
    [
        body('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('date').optional({ nullable: true }).isISO8601().withMessage('date không đúng định dạng ISO8601.'),
        body('rooms').optional().isArray().withMessage('rooms phải là một mảng.'),
        body('targetSize').optional().isInt({ min: 1, max: 30 }).withMessage('targetSize phải từ 1 đến 30.'),
        validateRequest,
    ],
    authorizePermission(
        PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
        PERMISSIONS.VIEW_DEFENSE_ASSIGNMENTS
    ),
    councilController.getDefenseAssignmentPreview
);

router.post(
    '/defense-assignment/confirm',
    [
        body('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        body('fingerprint').isString().trim().notEmpty().withMessage('fingerprint bắt buộc phải có.'),
        body('councils').isArray({ min: 1 }).withMessage('councils phải là một mảng không rỗng.'),
        validateRequest,
    ],
    authorizePermission(PERMISSIONS.DEFENSE_COUNCIL_MANAGE),
    councilController.confirmDefenseAssignmentPlan
);

router.get('/:id', [param('id').isInt({ min: 1 }), validateRequest], authorizeCouncilById, councilController.getCouncilById);
router.get('/:id/logs', [param('id').isInt({ min: 1 }), validateRequest], authorizeCouncilLogsView, councilController.getCouncilAuditLogs);
router.put(
    '/:id',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('name').optional().isString().trim().notEmpty().withMessage('name phải là chuỗi không rỗng.'),
        body('councilType')
            .optional()
            .isIn(['OUTLINE_REVIEW', 'DEFENSE_COUNCIL'])
            .withMessage('councilType phải là OUTLINE_REVIEW hoặc DEFENSE_COUNCIL.'),
        body('location').optional({ nullable: true }).isString().withMessage('location phải là chuỗi.'),
        body('defenseDate')
            .optional({ nullable: true })
            .isISO8601()
            .withMessage('defenseDate không đúng định dạng ISO8601.'),
        body('members').optional().isArray().withMessage('members phải là mảng.'),
        body('members.*.lecturerId')
            .optional()
            .isInt({ min: 1 })
            .withMessage('lecturerId phải là số nguyên dương.'),
        body('members.*.roleInCouncil')
            .optional()
            .isIn(['CHAIRMAN', 'SECRETARY', 'REVIEWER', 'MEMBER'])
            .withMessage('roleInCouncil không hợp lệ.'),
        body('allowFourthScoringMember')
            .optional()
            .isBoolean()
            .withMessage('allowFourthScoringMember phải là boolean.'),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.updateCouncil
);
router.delete('/:id', [param('id').isInt({ min: 1 }), validateRequest], authorizeCouncilById, councilController.deleteCouncil);

router.post(
    '/auto-assign',
    [
        body('semesterId')
            .optional()
            .isInt({ min: 1 })
            .withMessage('semesterId phai la so nguyen duong.'),
        validateRequest,
    ],
    authorizePermission(PERMISSIONS.DEFENSE_COUNCIL_MANAGE),
    councilController.autoAssignRegistrationsToCouncils
);

router.post(
    '/auto-assign-outline/preview',
    [
        body('semesterId')
            .isInt({ min: 1 })
            .withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    authorizePermission(PERMISSIONS.OUTLINE_COUNCIL_MANAGE),
    councilController.previewAutoAssignOutlineCouncils
);

router.post(
    '/auto-assign-outline',
    [
        body('semesterId')
            .isInt({ min: 1 })
            .withMessage('semesterId phải là số nguyên dương.'),
        body('proposedCouncils')
            .optional()
            .isArray()
            .withMessage('proposedCouncils phải là một mảng.'),
        validateRequest,
    ],
    authorizePermission(PERMISSIONS.OUTLINE_COUNCIL_MANAGE),
    councilController.autoAssignOutlineCouncils
);

router.post(
    '/:id/results/reopen',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('reason')
            .isString()
            .trim()
            .notEmpty()
            .withMessage('reason bắt buộc phải là chuỗi không rỗng.'),
        validateRequest,
    ],
    authorizePermission(PERMISSIONS.OUTLINE_COUNCIL_MANAGE),
    councilController.reopenCouncilResults
);

router.put(
    '/:id/schedule',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('defenseDate')
            .isISO8601()
            .withMessage('defenseDate không đúng định dạng ISO8601.'),
        body('meetingMode')
            .optional()
            .isIn(['OFFLINE', 'ONLINE', 'HYBRID', 'IN_PERSON', 'MICROSOFT_TEAMS'])
            .withMessage('meetingMode không hợp lệ.'),
        validateRequest,
    ],
    requireCouncilRole('CHAIRMAN', 'SECRETARY'),
    councilController.publishCouncilSchedule
);

router.put(
    '/:id/results/:registrationId',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('initialOutcome')
            .isIn(['PASS', 'REVISION_REQUIRED', 'FAIL', 'ABSENT'])
            .withMessage('initialOutcome không hợp lệ.'),
        body('attendanceStatus')
            .isIn(['PRESENT', 'ABSENT', 'EXCUSED'])
            .withMessage('attendanceStatus không hợp lệ.'),
        validateRequest,
    ],
    requireCouncilRole('SECRETARY', 'CHAIRMAN'),
    councilController.saveDraftResults
);

router.post(
    '/:id/results/secretary-complete',
    [param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'), validateRequest],
    requireCouncilRole('SECRETARY', 'CHAIRMAN'),
    councilController.completeSecretaryReview
);

router.post(
    '/:id/results/return',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('returnReason')
            .isString()
            .trim()
            .notEmpty()
            .withMessage('returnReason bắt buộc phải là chuỗi không rỗng.'),
        validateRequest,
    ],
    requireCouncilRole('CHAIRMAN'),
    councilController.returnResultsToSecretary
);

router.post(
    '/:id/results/publish',
    [param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'), validateRequest],
    requireCouncilRole('CHAIRMAN'),
    councilController.publishCouncilResults
);

router.put(
    '/:id/revision-deadline',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('revisionDeadline')
            .isISO8601()
            .withMessage('revisionDeadline không đúng định dạng ISO8601.'),
        validateRequest,
    ],
    requireCouncilRole('CHAIRMAN'),
    councilController.setRevisionDeadline
);

router.post(
    '/:id/resubmissions/:registrationId/review',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('decision')
            .isIn(['APPROVE', 'REJECT'])
            .withMessage('decision phải là APPROVE hoặc REJECT.'),
        validateRequest,
    ],
    requireCouncilRole('CHAIRMAN'),
    councilController.reviewResubmission
);

router.post(
    '/:id/finalize-resubmissions',
    [param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'), validateRequest],
    requireCouncilRoleOrPermission(['CHAIRMAN'], [PERMISSIONS.OUTLINE_COUNCIL_MANAGE]),
    councilController.finalizeResubmissions
);

router.post(
    '/:id/assign',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('registrationIds')
            .isArray({ min: 1 })
            .withMessage('registrationIds phải là mảng có ít nhất 1 phần tử.'),
        body('registrationIds.*')
            .isInt({ min: 1 })
            .withMessage('Mỗi registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.assignRegistrationsToCouncil
);
router.post(
    '/:id/remove-registration',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('registrationId')
            .isInt({ min: 1 })
            .withMessage('registrationId phải là số nguyên dương.'),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.removeRegistrationFromCouncil
);

router.get(
    '/semesters/:semesterId/eligible-defense-list',
    [
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    councilController.getDefenseEligibleList
);

router.post(
    '/semesters/:semesterId/publish-eligible-defense-list',
    [
        param('semesterId').isInt({ min: 1 }).withMessage('semesterId phải là số nguyên dương.'),
        validateRequest,
    ],
    authorizePermission(PERMISSIONS.DEFENSE_COUNCIL_MANAGE),
    councilController.publishDefenseEligibleList
);

router.post(
    '/:id/confirm-assignment',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.confirmSingleDefenseCouncilAssignment
);

router.post(
    '/:id/confirm-and-publish-schedule',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('orderedRegistrationIds').optional().isArray().withMessage('orderedRegistrationIds phải là mảng.'),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.confirmAndPublishDefenseSchedule
);

router.patch(
    '/:id/registrations/:registrationId/schedule',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('newShift').isIn(['MORNING', 'AFTERNOON']).withMessage('newShift phải là MORNING hoặc AFTERNOON.'),
        body('newOrderInShift').isInt({ min: 1 }).withMessage('newOrderInShift phải là số nguyên dương.'),
        body('reason').isString().trim().notEmpty().withMessage('reason bắt buộc và không được để trống.'),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.adjustStudentDefenseSchedule
);

router.get(
    '/:id/schedule-adjustments',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        validateRequest,
    ],
    councilController.getScheduleAdjustments
);

router.post(
    '/:id/members/replace',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('oldMemberId').isInt({ min: 1 }).withMessage('oldMemberId phải là số nguyên dương.'),
        body('newLecturerId').isInt({ min: 1 }).withMessage('newLecturerId phải là số nguyên dương.'),
        body('reason').isString().trim().notEmpty().withMessage('reason bắt buộc và không được để trống.'),
        body('confirmLockedSheetOverride').optional().isBoolean(),
        validateRequest,
    ],
    authorizeCouncilById,
    councilController.replaceDefenseCouncilMember
);

router.get(
    '/:id/minutes',
    [param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'), validateRequest],
    councilMinutesController.getCouncilMinutes,
);

router.put(
    '/:id/minutes',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        body('summaryText').isString().trim().isLength({ min: 10, max: 10000 }).withMessage('summaryText phải từ 10 đến 10.000 ký tự.'),
        body('conclusionsText').optional({ values: 'falsy' }).isString().trim().isLength({ max: 5000 }).withMessage('conclusionsText tối đa 5.000 ký tự.'),
        body('location').optional({ values: 'falsy' }).isString().trim().isLength({ max: 255 }).withMessage('location tối đa 255 ký tự.'),
        body('postDefenseRevisions').optional().isArray({ max: 100 }).withMessage('postDefenseRevisions tối đa 100 mục.'),
        body('postDefenseRevisions.*.registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('postDefenseRevisions.*.requirement').isString().trim().isLength({ min: 1, max: 2000 }).withMessage('Nội dung yêu cầu chỉnh sửa phải từ 1 đến 2.000 ký tự.'),
        validateRequest,
    ],
    councilMinutesController.upsertCouncilMinutes,
);

router.post(
    '/:id/minutes/approve',
    [param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'), validateRequest],
    councilMinutesController.approveCouncilMinutes,
);

router.post(
    '/:id/minutes/revisions/:registrationId/confirm',
    [
        param('id').isInt({ min: 1 }).withMessage('id phải là số nguyên dương.'),
        param('registrationId').isInt({ min: 1 }).withMessage('registrationId phải là số nguyên dương.'),
        body('note').optional({ values: 'falsy' }).isString().trim().isLength({ max: 1000 }).withMessage('note tối đa 1.000 ký tự.'),
        validateRequest,
    ],
    councilMinutesController.confirmPostDefenseRevision,
);

module.exports = router;

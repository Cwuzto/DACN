const router = require('express').Router();

// Import các route modules
const authRoutes = require('./authRoutes');
const topicRoutes = require('./topicRoutes');
const semesterRoutes = require('./semesterRoutes');
const uploadRoutes = require('./uploadRoutes');
const portalUploadRoutes = require('./portalUploadRoutes');
const portalContentRoutes = require('./portalContentRoutes');
const registrationRoutes = require('./registrationRoutes');
const taskRoutes = require('./taskRoutes');
const userRoutes = require('./userRoutes');
const councilRoutes = require('./councilRoutes');
const dashboardRoutes = require('./dashboardRoutes');
const evaluationRoutes = require('./evaluationRoutes');
const notificationRoutes = require('./notificationRoutes');
const projectEnrollmentRoutes = require('./projectEnrollmentRoutes');
const permissionRoutes = require('./permissionRoutes');
const announcementRoutes = require('./announcementRoutes');
const meetingLogRoutes = require('./meetingLogRoutes');
const archiveRoutes = require('./archiveRoutes');
const rubricRoutes = require('./rubricRoutes');
const manualReviewRoutes = require('./manualReviewRoutes');
const delegationRoutes = require('./delegationRoutes');
const lecturerAssignmentRoutes = require('./lecturerAssignmentRoutes');
const outlineRoutes = require('./outlineRoutes');
const reportRoutes = require('./reportRoutes');
const storedAssetRoutes = require('./storedAssetRoutes');
const instituteOperationsRoutes = require('./instituteOperationsRoutes');
const masterDataRoutes = require('./masterDataRoutes');
const advisorAssignmentRoutes = require('./advisorAssignmentRoutes');
const semesterOptOutRoutes = require('./semesterOptOutRoutes');
const auditLogRoutes = require('./auditLogRoutes');
const deadlineExtensionRoutes = require('./deadlineExtensionRoutes');
const postDecisionWithdrawalRoutes = require('./postDecisionWithdrawalRoutes');
const defenseAbsenceRoutes = require('./defenseAbsenceRoutes');
const gradeAppealRoutes = require('./gradeAppealRoutes');
const administrativeDecisionRoutes = require('./administrativeDecisionRoutes');

// Đăng ký routes
router.use('/assets', storedAssetRoutes);
router.use('/auth', authRoutes);
router.use('/topics', topicRoutes);
router.use('/semesters', semesterRoutes);
router.use('/upload', uploadRoutes);
router.use('/portal/uploads', portalUploadRoutes);
router.use('/portal', portalContentRoutes);
router.use('/registrations', registrationRoutes);
router.use('/tasks', taskRoutes);
router.use('/users', userRoutes);
router.use('/councils', councilRoutes);
router.use('/outline', outlineRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/evaluations', evaluationRoutes);
router.use('/notifications', notificationRoutes);
router.use('/project-enrollments', projectEnrollmentRoutes);
router.use('/permissions', permissionRoutes);
router.use('/announcements', announcementRoutes);
router.use('/archives', archiveRoutes);
router.use('/rubrics', rubricRoutes);
router.use('/manual-review-cases', manualReviewRoutes);
router.use('/delegations', delegationRoutes);
router.use('/lecturer-assignments', lecturerAssignmentRoutes);
router.use('/reports', reportRoutes);
router.use('/institute', instituteOperationsRoutes);
router.use('/master-data', masterDataRoutes);
router.use('/advisor-assignments', advisorAssignmentRoutes);
router.use('/semester-opt-outs', semesterOptOutRoutes);
router.use('/audit-logs', auditLogRoutes);
router.use('/deadline-extensions', deadlineExtensionRoutes);
router.use('/post-decision-withdrawals', postDecisionWithdrawalRoutes);
router.use('/defense-absences', defenseAbsenceRoutes);
router.use('/grade-appeals', gradeAppealRoutes);
router.use('/administrative-decisions', administrativeDecisionRoutes);

// Health check (public, đặt trước router.use('/', meetingLogRoutes) vốn yêu cầu authenticate)
router.get('/health', (req, res) => {
    res.json({
        success: true,
        message: 'DACN API is running!',
        timestamp: new Date().toISOString(),
    });
});

router.use('/', meetingLogRoutes);

module.exports = router;

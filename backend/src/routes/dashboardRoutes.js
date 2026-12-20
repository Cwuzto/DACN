const express = require('express');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const dashboardController = require('../controllers/dashboardController');

const router = express.Router();

// Yêu cầu xác thực chung cho tất cả route
router.use(authenticate);

router.get(
    '/lecturer',
    authorizePermission(
        PERMISSIONS.VIEW_MY_TOPICS,
        PERMISSIONS.VIEW_MENTOR_STUDENTS,
        PERMISSIONS.VIEW_MENTORED_STUDENTS,
    ),
    dashboardController.getLecturerDashboard,
);

// API dành riêng cho Sinh viên
router.get(
    '/student',
    authorizePermission(
        PERMISSIONS.VIEW_MY_REGISTRATION,
        PERMISSIONS.VIEW_MY_SUBMISSIONS,
        PERMISSIONS.VIEW_MY_GRADES,
    ),
    dashboardController.getStudentDashboard,
);

// Hàng đợi vận hành tức thì dành cho Thư ký
router.get(
    '/secretary-queue',
    authorizePermission(
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
    ),
    dashboardController.getSecretaryQueue,
);

// Handoff chốt danh sách từ Giám đốc chương trình -> Thư ký
router.post(
    '/department-handoff',
    authorizePermission(
        PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
        PERMISSIONS.BM02_DEPARTMENT_SIGN,
    ),
    dashboardController.postDepartmentHandoff,
);

// Radar rủi ro & cân bằng tải GVHD cho Giám đốc chương trình
router.get(
    '/program-director-radar',
    authorizePermission(
        PERMISSIONS.PERMISSION_ASSIGN_ACADEMIC,
        PERMISSIONS.BM02_DEPARTMENT_SIGN,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.REPORT_VIEW,
    ),
    dashboardController.getProgramDirectorRadar,
);

// Nhắc nộp hàng loạt các mốc trước lưu chiểu
router.get(
    '/milestone-reminders/preview',
    authorizePermission(
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
    ),
    dashboardController.getMilestoneRemindersPreview,
);

router.post(
    '/milestone-reminders/send',
    authorizePermission(
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
        PERMISSIONS.ADMINISTRATIVE_DECISION_ISSUE,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
    ),
    dashboardController.postMilestoneBulkReminder,
);

router.use(authorizePermission(PERMISSIONS.REPORT_VIEW));

router.get(['/stats', '/summary'], dashboardController.getGeneralStats);
router.get('/admin-actions', dashboardController.getAdminDashboardActions);
router.get('/semester-overview', dashboardController.getSemesterOverview);
router.get('/semesters', dashboardController.getSemesterStats);
router.get('/scores', dashboardController.getScoreDistribution);
router.get('/activities', dashboardController.getRecentActivities);

module.exports = router;

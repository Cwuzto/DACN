import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import dayjs from 'dayjs';
import 'dayjs/locale/vi';

dayjs.locale('vi');

// Academic Pine Teal Theme — Standardized from Lecturer Workspace Prototype
const academicPineTheme = {
    token: {
        colorPrimary: '#0F766E', // Deep Pine Teal
        colorPrimaryHover: '#115E59',
        colorPrimaryActive: '#0D5D57',
        colorPrimaryBg: '#F0FDFA',
        colorSuccess: '#16A34A',
        colorWarning: '#D97706',
        colorError: '#DC2626',
        colorInfo: '#0F766E',
        colorBgLayout: '#F1F5F9',
        colorBgContainer: '#FFFFFF',
        colorBorder: '#CBD5E1',
        colorBorderSecondary: '#E2E8F0',
        colorText: '#0F172A',
        colorTextSecondary: '#334155', // Slate-700 (9.5:1 high contrast)
        colorTextTertiary: '#475569',  // Slate-600 (7.0:1 WCAG AAA for descriptions/subtexts)
        colorTextQuaternary: '#64748B', // Slate-500 (4.6:1 WCAG AA for disabled/faint elements)
        colorTextDescription: '#475569', // Slate-600 for card/item descriptions
        colorTextPlaceholder: '#64748B', // Slate-500 for legible placeholders
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        fontSize: 14,
        borderRadius: 8,
        borderRadiusLG: 10,
        borderRadiusSM: 6,
        controlHeight: 36,
    },
    components: {
        Layout: {
            headerBg: '#FFFFFF',
            headerHeight: 56,
            siderBg: '#FFFFFF',
            bodyBg: '#F1F5F9',
        },
        Card: {
            paddingLG: 20,
            borderRadiusLG: 10,
            boxShadowTertiary: '0 1px 3px 0 rgba(15, 23, 42, 0.08), 0 1px 2px -1px rgba(15, 23, 42, 0.08)',
        },
        Table: {
            headerBg: '#F1F5F9',
            headerColor: '#0F172A',
            rowHoverBg: '#F8FAFC',
            borderColor: '#CBD5E1',
            cellPaddingBlock: 12,
            cellPaddingInline: 14,
        },
        Button: {
            fontWeight: 600,
            borderRadius: 6,
            controlHeight: 36,
        },
        Menu: {
            itemBorderRadius: 6,
            itemSelectedBg: '#F0FDFA',
            itemSelectedColor: '#0F766E',
            itemHoverBg: '#F1F5F9',
        },
        Tag: {
            borderRadiusSM: 4,
        },
        Modal: {
            borderRadiusLG: 12,
            headerBg: '#FFFFFF',
        },
        Drawer: {
            headerPadding: '16px 20px',
            bodyPadding: '20px',
        },
    },
};

// Layouts
import AppLayout from './components/layout/AppLayout';
import ProtectedRoute from './components/common/ProtectedRoute';
import PublicOnlyRoute from './components/common/PublicOnlyRoute';
import RoleDashboardRedirect from './components/common/RoleDashboardRedirect';
import RouteFallbackHandler from './components/common/RouteFallbackHandler';
import RouteContentBoundary from './components/common/RouteContentBoundary';
import ContentSkeleton from './components/common/ContentSkeleton';
import AppQueryProvider from './providers/AppQueryProvider';

const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'));
const HomePage = lazy(() => import('./pages/common/HomePage'));

// Admin pages
const DashboardPage = lazy(() => import('./pages/admin/DashboardPage'));
const UserManagementPage = lazy(() => import('./pages/admin/UserManagementPage'));
const ProjectPeriodPage = lazy(() => import('./pages/admin/ProjectPeriodPage'));
const ProjectPeriodDetailPage = lazy(() => import('./pages/admin/ProjectPeriodDetailPage'));
const AdminTopicManagementPage = lazy(() => import('./pages/admin/TopicManagementPage'));
const CouncilAssignmentPage = lazy(() => import('./pages/admin/CouncilAssignmentPage'));
const CouncilDetailPage = lazy(() => import('./pages/admin/CouncilDetailPage'));
const ProjectOversightPage = lazy(() => import('./pages/admin/ProjectOversightPage'));
const AcademicReportsPage = lazy(() => import('./pages/admin/AcademicReportsPage'));
const GradingDefensePage = lazy(() => import('./pages/admin/GradingDefensePage'));
const NotificationCenterPage = lazy(() => import('./pages/admin/NotificationCenterPage'));
const ProjectEnrollmentPage = lazy(() => import('./pages/admin/ProjectEnrollmentPage'));
const PermissionGroupPage = lazy(() => import('./pages/admin/PermissionGroupPage'));
const RubricManagementPage = lazy(() => import('./pages/admin/RubricManagementPage'));
const PortalContentManagementPage = lazy(() => import('./pages/admin/PortalContentManagementPage'));
const MasterDataPage = lazy(() => import('./pages/admin/MasterDataPage'));
const AuditLogPage = lazy(() => import('./pages/admin/AuditLogPage'));
const ENABLE_DEV_DATE_ADJUSTER = Boolean(import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEV_TOOLS === 'true');
const DevDateAdjusterPage = ENABLE_DEV_DATE_ADJUSTER
    ? lazy(() => import('./pages/admin/DevDateAdjusterPage'))
    : null;

// Lecturer pages
const LecturerDashboardPage = lazy(() => import('./pages/lecturer/LecturerDashboardPage'));
const LecturerStudentsPage = lazy(() => import('./pages/lecturer/LecturerStudentsPage'));
const LecturerStudentGuidancePage = lazy(() => import('./pages/lecturer/LecturerStudentGuidancePage'));
const LecturerTopicManagementPage = lazy(() => import('./pages/lecturer/TopicManagementPage'));
const TopicApprovalPage = lazy(() => import('./pages/lecturer/TopicApprovalPage'));
const OutlineReviewPage = lazy(() => import('./pages/lecturer/OutlineReviewPage'));
const TitleAdjustmentPage = lazy(() => import('./pages/lecturer/TitleAdjustmentPage'));
const ProgressTrackingPage = lazy(() => import('./pages/lecturer/ProgressTrackingPage'));
const GradingPage = lazy(() => import('./pages/lecturer/GradingPage'));
const LecturerGradingSheetPage = lazy(() => import('./pages/lecturer/LecturerGradingSheetPage'));
const InstituteOperationsPage = lazy(() => import('./pages/lecturer/InstituteOperationsPage'));

// Student pages
const StudentDashboardPage = lazy(() => import('./pages/student/StudentDashboardPage'));
const TopicListPage = lazy(() => import('./pages/student/TopicListPage'));
const StudentWorkHubPage = lazy(() => import('./pages/student/StudentWorkHubPage'));
const GradeViewPage = lazy(() => import('./pages/student/GradeViewPage'));

// Common pages
const NotificationsPage = lazy(() => import('./pages/common/NotificationsPage'));
const ProfilePage = lazy(() => import('./pages/common/ProfilePage'));

function StandaloneRouteContent() {
    const location = useLocation();
    return (
        <RouteContentBoundary>
            <Suspense key={location.pathname} fallback={<ContentSkeleton />}>
                <Outlet />
            </Suspense>
        </RouteContentBoundary>
    );
}

function App() {
    return (
        <ConfigProvider locale={viVN} theme={academicPineTheme}>
            <AppQueryProvider>
                <BrowserRouter>
                    <Routes>
                        <Route element={<StandaloneRouteContent />}>
                            <Route element={<PublicOnlyRoute />}>
                                <Route path="/login" element={<Navigate to="/?login=true" replace />} />
                                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                            </Route>
                        </Route>

                        {/* Authenticated Workspace Routes — Unified under AppLayout and Capability Guards */}
                        <Route element={<ProtectedRoute />}>
                            {/* Admin & Academic Governance Routes */}
                            <Route path="/admin" element={<AppLayout />}>
                                <Route index element={<Navigate to="dashboard" replace />} />
                                <Route element={<ProtectedRoute featureKey="admin-dashboard" allowedRoles={['ADMIN']} />}>
                                    <Route path="dashboard" element={<DashboardPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="users" requiredAnyPermissions={['VIEW_USERS', 'USER_MANAGE', 'PERMISSION_GROUP_MANAGE', 'PERMISSION_ASSIGN_ACADEMIC']} />}>
                                    <Route path="users" element={<UserManagementPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="project-periods" requiredAnyPermissions={['VIEW_PROJECT_PERIODS', 'SEMESTER_MANAGE']} />}>
                                    <Route path="project-periods" element={<ProjectPeriodPage />} />
                                    <Route path="project-periods/:semesterId" element={<ProjectPeriodDetailPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="all-topics" requiredAnyPermissions={['VIEW_ALL_TOPICS', 'TOPIC_REVIEW']} />}>
                                    <Route path="topics" element={<AdminTopicManagementPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="project-oversight" requiredAnyPermissions={['VIEW_PROJECT_OVERSIGHT', 'PROJECT_OVERSIGHT_MANAGE', 'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW', 'ARCHIVE_WINDOW_MANAGE', 'ARCHIVE_EXPORT', 'MANUAL_REVIEW_VIEW', 'MANUAL_REVIEW_RESOLVE']} />}>
                                    <Route path="oversight" element={<ProjectOversightPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="academic-reports" requiredAnyPermissions={['REPORT_VIEW']} />}>
                                    <Route path="reports" element={<AcademicReportsPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="defense-lock" requiredAnyPermissions={['VIEW_DEFENSE_LOCK_LEDGER', 'VIEW_RESULT_LOCKS', 'RESULT_LOCK', 'VIEW_DEFENSE_RESULT_APPROVALS', 'VIEW_DEFENSE_RESULTS_APPROVAL', 'DEFENSE_RESULT_APPROVE', 'VIEW_RESULT_PUBLICATIONS', 'RESULT_PUBLICATION_PUBLISH']} />}>
                                    <Route path="grading" element={<GradingDefensePage />} />
                                </Route>
                                <Route element={<ProtectedRoute requiredAnyPermissions={['VIEW_PROJECT_OVERSIGHT', 'DEFENSE_SCORE_VIEW', 'VIEW_DEFENSE_LOCK_LEDGER', 'VIEW_RESULT_LOCKS', 'VIEW_RESULT_PUBLICATIONS', 'VIEW_ALL_TOPICS']} />}>
                                    <Route path="students/:registrationId" element={<LecturerStudentGuidancePage mode="admin" />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="rubric-config" requiredAnyPermissions={['VIEW_RUBRIC_CONFIG', 'RUBRIC_MANAGE']} />}>
                                    <Route path="rubric-management" element={<RubricManagementPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="outline-councils" requiredAnyPermissions={['OUTLINE_COUNCIL_MANAGE', 'VIEW_COUNCIL_ASSIGNMENTS']} />}>
                                    <Route path="councils" element={<Navigate to="/admin/outline-councils" replace />} />
                                    <Route path="outline-councils" element={<CouncilAssignmentPage forcedCouncilType="OUTLINE_REVIEW" />} />
                                    <Route path="outline-councils/:id" element={<CouncilDetailPage forcedCouncilType="OUTLINE_REVIEW" />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="defense-councils" requiredAnyPermissions={['DEFENSE_COUNCIL_MANAGE', 'VIEW_COUNCIL_ASSIGNMENTS', 'VIEW_DEFENSE_ASSIGNMENTS']} />}>
                                    <Route path="defense-councils" element={<CouncilAssignmentPage forcedCouncilType="DEFENSE_COUNCIL" />} />
                                    <Route path="defense-councils/:id" element={<CouncilDetailPage forcedCouncilType="DEFENSE_COUNCIL" />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="project-enrollments" requiredAnyPermissions={['VIEW_PROJECT_ENROLLMENTS', 'ENROLLMENT_MANAGE', 'PROJECT_CATALOG_MANAGE', 'PERMISSION_ASSIGN_ACADEMIC', 'MENTOR_ASSIGN']} />}>
                                    <Route path="project-enrollments" element={<ProjectEnrollmentPage />} />
                                    <Route path="project-rounds/:roundId/coordination" element={<ProjectEnrollmentPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="announcements" requiredAnyPermissions={['VIEW_ANNOUNCEMENTS', 'PUBLIC_ANNOUNCEMENT_MANAGE']} />}>
                                    <Route path="announcements" element={<Navigate to="/admin/portal?tab=ANNOUNCEMENTS" replace />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="portal-content" requiredAnyPermissions={['VIEW_PORTAL_CONTENT', 'PORTAL_CONTENT_MANAGE', 'VIEW_ANNOUNCEMENTS', 'PUBLIC_ANNOUNCEMENT_MANAGE']} />}>
                                    <Route path="portal" element={<PortalContentManagementPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="permissions" requiredAnyPermissions={['VIEW_PERMISSIONS', 'PERMISSION_GROUP_MANAGE']} />}>
                                    <Route path="permissions" element={<PermissionGroupPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="notifications" requiredAnyPermissions={['VIEW_NOTIFICATIONS', 'NOTIFICATION_MANAGE']} />}>
                                    <Route path="notifications" element={<NotificationCenterPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="master-data" requiredAnyPermissions={['PROJECT_CATALOG_MANAGE', 'SEMESTER_MANAGE', 'VIEW_PROJECT_CATALOGS']} />}>
                                    <Route path="master-data" element={<MasterDataPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="audit-logs" requiredAnyPermissions={['AUDIT_LOG_VIEW']} />}>
                                    <Route path="audit-logs" element={<AuditLogPage />} />
                                </Route>
                                {ENABLE_DEV_DATE_ADJUSTER && DevDateAdjusterPage && (
                                    <Route element={<ProtectedRoute featureKey="dev-date-adjuster" requiredAnyPermissions={['SEMESTER_MANAGE']} />}>
                                        <Route path="dev-date-adjuster" element={<DevDateAdjusterPage />} />
                                    </Route>
                                )}
                                <Route path="my-notifications" element={<NotificationsPage />} />
                                <Route path="profile" element={<ProfilePage />} />
                            </Route>

                            {/* Lecturer Routes & Scoring Sheet */}
                            <Route element={<ProtectedRoute featureKey="lecturer-grading-sheet" requiredAnyPermissions={['VIEW_DEFENSE_GRADING', 'DEFENSE_SCORE_VIEW', 'DEFENSE_SCORE_SUBMIT']} />}>
                                <Route element={<StandaloneRouteContent />}>
                                    <Route path="/lecturer/grading/sheet/:registrationId" element={<LecturerGradingSheetPage />} />
                                </Route>
                            </Route>
                            <Route path="/lecturer" element={<AppLayout />}>
                                <Route index element={<Navigate to="dashboard" replace />} />
                                <Route element={<ProtectedRoute featureKey="lecturer-dashboard" allowedRoles={['LECTURER']} />}>
                                    <Route path="dashboard" element={<LecturerDashboardPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="progress-checkpoints" requiredAnyPermissions={['VIEW_CHECKPOINTS', 'VIEW_BM04_EVALUATIONS', 'BM03_REVIEW']} />}>
                                    <Route path="progress" element={<ProgressTrackingPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="my-topics" requiredAnyPermissions={['VIEW_MY_TOPICS', 'TOPIC_CREATE', 'TOPIC_UPDATE_OWN']} />}>
                                    <Route path="topics" element={<LecturerTopicManagementPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="lecturer-students" requiredAnyPermissions={['VIEW_MENTORED_STUDENTS', 'VIEW_MENTOR_STUDENTS']} />}>
                                    <Route path="students" element={<LecturerStudentsPage />} />
                                    <Route path="students/:registrationId" element={<LecturerStudentGuidancePage />} />
                                </Route>
                                <Route element={<ProtectedRoute requiredAnyPermissions={['VIEW_MENTORED_STUDENTS', 'VIEW_MENTOR_STUDENTS', 'MENTOR_REQUEST_REVIEW', 'VIEW_OUTLINE_REVIEWS', 'OUTLINE_REVIEW']} />}>
                                    <Route path="approvals" element={<TopicApprovalPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="outline-reviews" requiredAnyPermissions={['VIEW_OUTLINE_REVIEWS', 'OUTLINE_REVIEW', 'OUTLINE_APPROVE']} />}>
                                    <Route path="outline-evaluations" element={<OutlineReviewPage />} />
                                </Route>
                                <Route element={<ProtectedRoute requiredAnyPermissions={['BM02A_ADVISOR_SIGN', 'BM02A_FINAL_APPROVE', 'TITLE_ADJUSTMENT_APPENDIX_ISSUE', 'DECISION_AMENDMENT_SIGN']} />}>
                                    <Route path="title-adjustments" element={<TitleAdjustmentPage />} />
                                </Route>
                                <Route element={<ProtectedRoute featureKey="defense-grading" requiredAnyPermissions={['VIEW_DEFENSE_GRADING', 'DEFENSE_SCORE_VIEW']} />}>
                                    <Route path="grading" element={<GradingPage />} />
                                </Route>
                                <Route
                                    element={(
                                        <ProtectedRoute
                                            featureKey="lecturer-institute"
                                            requiredAnyPermissions={[
                                                'INSTITUTE_OPERATIONS_VIEW',
                                                'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW',
                                                'ARCHIVE_WINDOW_MANAGE',
                                                'MANUAL_REVIEW_RESOLVE',
                                                'VIEW_BM02_REVIEWS',
                                                'BM02_REVIEW',
                                                'BM03_STOP_REVIEW',
                                                'BM04_REVIEW',
                                                'BM04_REJECTION_REVIEW',
                                                'SIGNATURE_APPEAL_REVIEW',
                                                'VIEW_TOPIC_ASSIGNMENT_DECISIONS',
                                                'VIEW_ASSIGNMENT_DECISIONS',
                                                'PROJECT_ASSIGNMENT_PUBLISH',
                                                'TOPIC_ASSIGNMENT_DECISION_ISSUE',
                                                'BM02A_FINAL_APPROVE',
                                                'TITLE_ADJUSTMENT_APPENDIX_ISSUE',
                                                'VIEW_CLEARANCE_CERTIFICATES',
                                                'CLEARANCE_CERTIFICATE_SIGN',
                                                'VIEW_DEFENSE_RESULTS_APPROVAL',
                                                'VIEW_DEFENSE_RESULT_APPROVALS',
                                                'DEFENSE_RESULT_APPROVE',
                                                'RESULT_PUBLICATION_PUBLISH',
                                                'VIEW_ACADEMIC_DELEGATIONS',
                                                'ACADEMIC_DELEGATION_MANAGE',
                                            ]}
                                        />
                                    )}
                                >
                                    <Route path="institute" element={<InstituteOperationsPage />} />
                                </Route>
                                <Route path="notifications" element={<NotificationsPage />} />
                                <Route path="profile" element={<ProfilePage />} />
                            </Route>

                            {/* Student Routes */}
                            <Route element={<ProtectedRoute allowedRoles={['STUDENT']} />}>
                                <Route path="/student" element={<AppLayout />}>
                                    <Route index element={<Navigate to="dashboard" replace />} />
                                    <Route path="dashboard" element={<StudentDashboardPage />} />
                                    <Route element={<ProtectedRoute featureKey="my-registration" requiredAnyPermissions={['VIEW_MY_REGISTRATION', 'REGISTER_TOPIC']} />}>
                                        <Route path="topics" element={<TopicListPage />} />
                                    </Route>
                                    <Route element={<ProtectedRoute featureKey="my-submissions" requiredAnyPermissions={['VIEW_MY_SUBMISSIONS', 'VIEW_MY_ARCHIVE', 'SUBMIT_BM01', 'SUBMIT_BM02', 'SUBMIT_TASK', 'SUBMIT_PRE_DEFENSE_ARCHIVE', 'SUBMIT_FINAL_ARCHIVE']} />}>
                                        <Route path="submissions" element={<StudentWorkHubPage />} />
                                        <Route path="work-hub" element={<Navigate to="/student/submissions" replace />} />
                                    </Route>
                                    <Route element={<ProtectedRoute featureKey="my-grades" requiredAnyPermissions={['VIEW_MY_GRADES']} />}>
                                        <Route path="grades" element={<GradeViewPage />} />
                                    </Route>
                                    <Route path="notifications" element={<NotificationsPage />} />
                                    <Route path="profile" element={<ProfilePage />} />
                                </Route>
                            </Route>
                        </Route>

                        <Route element={<StandaloneRouteContent />}>
                            <Route path="/dashboard" element={<RoleDashboardRedirect />} />
                            <Route path="/" element={<HomePage />} />
                            <Route path="*" element={<RouteFallbackHandler />} />
                        </Route>
                    </Routes>
                </BrowserRouter>
            </AppQueryProvider>
        </ConfigProvider>
    );
}

export default App;

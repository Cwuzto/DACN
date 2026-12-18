/**
 * Five-Persona Frontend Policy Runtime Tests (Task 10)
 *
 * Verifies:
 * 1. canViewFeature across 5 personas (STUDENT, GVHD, GIAO_VU, VIEN_TRUONG, QUAN_TRI_VIEN).
 * 2. canPerformFeatureAction strictly adhering to capability boundaries (no technical admin bypass).
 * 3. Scoped delegation evaluation with department, semester, and expiration context.
 * 4. getVisibleNavigation filtering based on effective capabilities.
 */

import { describe, expect, it } from 'vitest';
import {
    canViewFeature,
    canPerformFeatureAction,
    evaluatePolicy,
    getVisibleNavigation,
} from '../src/auth/policyEvaluator.js';
import { FEATURE_POLICIES, buildFeaturePolicies } from '../src/auth/featurePolicies.js';

// ==========================================
// 5 PERSONA FIXTURES
// ==========================================
const studentPersona = {
    id: 101,
    role: 'STUDENT',
    permissions: [
        'VIEW_MY_REGISTRATION',
        'REGISTER_TOPIC',
        'RENAME_TOPIC',
        'REGISTRATION_CANCEL',
        'VIEW_MY_SUBMISSIONS',
        'SUBMIT_BM01',
        'SUBMIT_BM02',
        'SUBMIT_TASK',
        'CHECKPOINT_SIGN',
        'SIGNATURE_APPEAL_SUBMIT',
        'VIEW_MY_ARCHIVE',
        'SUBMIT_PRE_DEFENSE_ARCHIVE',
        'SUBMIT_FINAL_ARCHIVE',
        'VIEW_MY_GRADES',
    ],
};

const gvhdPersona = {
    id: 201,
    role: 'LECTURER',
    permissions: [
        'VIEW_MY_TOPICS',
        'TOPIC_CREATE',
        'TOPIC_UPDATE_OWN',
        'VIEW_MENTORED_STUDENTS',
        'VIEW_MENTOR_STUDENTS',
        'MENTOR_REQUEST_REVIEW',
        'VIEW_CHECKPOINTS',
        'CHECKPOINT_ISSUE',
        'BM03_REVIEW',
        'BM04_SUBMIT',
        'BM04_CREATE_AND_SIGN',
    ],
    hasDefenseCouncilAssignment: false,
    hasOutlineCouncilAssignment: false,
};

const gvhdCouncilPersona = {
    id: 202,
    role: 'LECTURER',
    permissions: [
        'VIEW_MY_TOPICS',
        'TOPIC_CREATE',
        'TOPIC_UPDATE_OWN',
        'VIEW_MENTORED_STUDENTS',
        'VIEW_CHECKPOINTS',
        'BM03_REVIEW',
        'BM04_SUBMIT',
        'BM04_CREATE_AND_SIGN',
        'VIEW_OUTLINE_REVIEWS',
        'OUTLINE_REVIEW',
        'VIEW_DEFENSE_GRADING',
        'DEFENSE_SCORE_VIEW',
        'DEFENSE_SCORE_SUBMIT',
    ],
    hasDefenseCouncilAssignment: true,
    hasOutlineCouncilAssignment: true,
};

const giaoVuPersona = {
    id: 301,
    role: 'ADMIN',
    permissions: [
        'RUBRIC_MANAGE',
        'DEFENSE_SCOREBOOK_RETURN',
        'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW',
        'ARCHIVE_WINDOW_MANAGE',
        'ARCHIVE_EXPORT',
        'MANUAL_REVIEW_VIEW',
        'TITLE_ADJUSTMENT_APPENDIX_ISSUE',
        'OUTLINE_REVIEW',
        'BM02_REVIEW',
        'BM03_STOP_REVIEW',
        'BM04_REVIEW',
        'BM04_REJECTION_REVIEW',
        'SIGNATURE_APPEAL_REVIEW',
        'REPORT_VIEW',
        'VIEW_ALL_TOPICS',
        'VIEW_TOPIC_REVIEWS',
        'VIEW_OUTLINE_REVIEWS',
        'VIEW_BM02_REVIEWS',
        'VIEW_TOPIC_ASSIGNMENT_DECISIONS',
        'OUTLINE_COUNCIL_MANAGE',
        'DEFENSE_COUNCIL_MANAGE',
        'VIEW_DEFENSE_ASSIGNMENTS',
        'VIEW_RESULT_LOCKS',
        'VIEW_DEFENSE_RESULTS_APPROVAL',
        'VIEW_RESULT_PUBLICATIONS',
        'VIEW_CLEARANCE_CERTIFICATES',
        'VIEW_PROJECT_PERIODS',
        'VIEW_SEMESTERS',
        'ENROLLMENT_MANAGE',
        'VIEW_PROJECT_ENROLLMENTS',
        'VIEW_PROJECT_CATALOGS',
    ],
};

const vienTruongPersona = {
    id: 401,
    role: 'ADMIN',
    permissions: [
        'LECTURER_DIRECTORY_VIEW',
        'REPORT_VIEW',
        'MENTOR_ASSIGN',
        'MENTOR_ASSIGNMENT_ADJUST',
        'TOPIC_REVIEW',
        'OUTLINE_APPROVE',
        'OUTLINE_COUNCIL_MANAGE',
        'BM02_DEPARTMENT_SIGN',
        'BM02_REVIEW',
        'PROJECT_ASSIGNMENT_PUBLISH',
        'BM02A_FINAL_APPROVE',
        'TITLE_ADJUSTMENT_APPENDIX_ISSUE',
        'DECISION_AMENDMENT_SIGN',
        'BM03_STOP_REVIEW',
        'BM04_REVIEW',
        'BM04_REJECTION_REVIEW',
        'DEFENSE_COUNCIL_MANAGE',
        'RESULT_LOCK',
        'DEFENSE_RESULT_APPROVE',
        'RESULT_PUBLISH',
        'RESULT_PUBLICATION_PUBLISH',
        'RUBRIC_MANAGE',
        'RUBRIC_LOCK',
        'DEFENSE_SCHEDULE_PUBLISH',
        'DEFENSE_MEMBER_REPLACE',
        'DEFENSE_SCOREBOOK_RETURN',
        'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW',
        'ARCHIVE_WINDOW_MANAGE',
        'ARCHIVE_EXPORT',
        'CLEARANCE_CERTIFICATE_SIGN',
        'MANUAL_REVIEW_VIEW',
        'MANUAL_REVIEW_RESOLVE',
        'AUDIT_LOG_VIEW',
        'SIGNATURE_APPEAL_REVIEW',
        'PUBLIC_ANNOUNCEMENT_MANAGE',
        'PERMISSION_ASSIGN_ACADEMIC',
        'ENROLLMENT_MANAGE',
        'VIEW_PROJECT_ENROLLMENTS',
        'VIEW_PROJECT_CATALOGS',
        'VIEW_ALL_TOPICS',
        'VIEW_TOPIC_REVIEWS',
        'VIEW_OUTLINE_REVIEWS',
        'VIEW_BM02_REVIEWS',
        'VIEW_TOPIC_ASSIGNMENT_DECISIONS',
        'VIEW_ACADEMIC_DELEGATIONS',
        'VIEW_DEFENSE_ASSIGNMENTS',
        'VIEW_RESULT_LOCKS',
        'VIEW_DEFENSE_RESULTS_APPROVAL',
        'VIEW_RESULT_PUBLICATIONS',
        'VIEW_CLEARANCE_CERTIFICATES',
        'VIEW_PROJECT_PERIODS',
        'VIEW_SEMESTERS',
        'VIEW_USERS',
    ],
};

const quanTriVienPersona = {
    id: 501,
    role: 'ADMIN',
    permissions: [
        'USER_MANAGE',
        'USER_IMPORT',
        'VIEW_USERS',
        'PERMISSION_GROUP_MANAGE',
        'VIEW_PERMISSION_GROUPS',
        'SEMESTER_MANAGE',
        'VIEW_SEMESTERS',
        'VIEW_PROJECT_PERIODS',
        'PROJECT_CATALOG_MANAGE',
        'VIEW_PROJECT_CATALOGS',
        'ENROLLMENT_MANAGE',
        'VIEW_PROJECT_ENROLLMENTS',
        'RUBRIC_MANAGE',
        'DEFENSE_SCHEDULE_PUBLISH',
        'DEFENSE_MEMBER_REPLACE',
        'NOTIFICATION_MANAGE',
        'PROJECT_OVERSIGHT_MANAGE',
        'VIEW_PROJECT_OVERSIGHT',
        'MANUAL_REVIEW_VIEW',
        'AUDIT_LOG_VIEW',
        'ARCHIVE_EXPORT',
        'VIEW_ALL_TOPICS',
        'PUBLIC_ANNOUNCEMENT_MANAGE',
        'PORTAL_CONTENT_MANAGE',
        'VIEW_PORTAL_CONTENT',
        'REPORT_VIEW',
        'LECTURER_DIRECTORY_VIEW',
        'OUTLINE_COUNCIL_MANAGE',
        'DEFENSE_COUNCIL_MANAGE',
        'VIEW_DEFENSE_ASSIGNMENTS',
        'DEFENSE_SCORE_VIEW',
        'VIEW_RESULT_LOCKS',
        'VIEW_RESULT_PUBLICATIONS',
    ],
};

describe('Five-Persona Policy Evaluation Runtime Tests (Task 10)', () => {
    describe('1. Feature View Access (canViewFeature)', () => {
        it('STUDENT can view only student workspace features', () => {
            expect(canViewFeature(studentPersona, 'my-registration')).toBe(true);
            expect(canViewFeature(studentPersona, 'my-submissions')).toBe(true);
            expect(canViewFeature(studentPersona, 'my-archive')).toBe(true);
            expect(canViewFeature(studentPersona, 'my-grades')).toBe(true);
            expect(canViewFeature(studentPersona, 'student-dashboard')).toBe(true);

            // Denied from lecturer & admin workspaces
            expect(canViewFeature(studentPersona, 'my-topics')).toBe(false);
            expect(canViewFeature(studentPersona, 'mentored-students')).toBe(false);
            expect(canViewFeature(studentPersona, 'progress-checkpoints')).toBe(false);
            expect(canViewFeature(studentPersona, 'users')).toBe(false);
            expect(canViewFeature(studentPersona, 'permissions')).toBe(false);
            expect(canViewFeature(studentPersona, 'project-periods')).toBe(false);
            expect(canViewFeature(studentPersona, 'admin-dashboard')).toBe(false);
        });

        it('GVHD without council assignment can view mentoring features but not council reviews', () => {
            expect(canViewFeature(gvhdPersona, 'my-topics')).toBe(true);
            expect(canViewFeature(gvhdPersona, 'mentored-students')).toBe(true);
            expect(canViewFeature(gvhdPersona, 'progress-checkpoints')).toBe(true);
            expect(canViewFeature(gvhdPersona, 'lecturer-dashboard')).toBe(true);

            // Blocked from council features due to lack of assignment
            expect(canViewFeature(gvhdPersona, 'outline-reviews')).toBe(false);
            expect(canViewFeature(gvhdPersona, 'defense-grading')).toBe(false);

            // Blocked from student and admin workspaces
            expect(canViewFeature(gvhdPersona, 'my-registration')).toBe(false);
            expect(canViewFeature(gvhdPersona, 'users')).toBe(false);
            expect(canViewFeature(gvhdPersona, 'project-periods')).toBe(false);
        });

        it('GVHD with council assignment CAN view outline review and defense grading', () => {
            expect(canViewFeature(gvhdCouncilPersona, 'outline-reviews')).toBe(true);
            expect(canViewFeature(gvhdCouncilPersona, 'defense-grading')).toBe(true);
            expect(canViewFeature(gvhdCouncilPersona, 'lecturer-grading-sheet')).toBe(true);
        });

        it('GIAO_VU can view academic coordination features but not student/lecturer personal areas', () => {
            expect(canViewFeature(giaoVuPersona, 'project-periods')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'project-enrollments')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'all-topics')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'project-oversight')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'academic-reports')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'outline-councils')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'defense-councils')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'defense-lock')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'rubric-config')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'lecturer-institute')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'admin-dashboard')).toBe(true);

            // Blocked from user management, system permissions, and personal/council grading areas
            expect(canViewFeature(giaoVuPersona, 'users')).toBe(false);
            expect(canViewFeature(giaoVuPersona, 'permissions')).toBe(false);
            expect(canViewFeature(giaoVuPersona, 'defense-grading')).toBe(false);
            expect(canViewFeature(giaoVuPersona, 'outline-reviews')).toBe(false);
            // Blocked from student and lecturer workspaces
            expect(canViewFeature(giaoVuPersona, 'my-registration')).toBe(false);
            expect(canViewFeature(giaoVuPersona, 'my-topics')).toBe(false);
        });

        it('VIEN_TRUONG can view defense approvals, result publications, and academic reports', () => {
            expect(canViewFeature(vienTruongPersona, 'defense-result-approvals')).toBe(true);
            expect(canViewFeature(vienTruongPersona, 'result-publications')).toBe(true);
            expect(canViewFeature(vienTruongPersona, 'academic-reports')).toBe(true);
            expect(canViewFeature(vienTruongPersona, 'project-oversight')).toBe(true);
            expect(canViewFeature(vienTruongPersona, 'lecturer-institute')).toBe(true);
            expect(canViewFeature(vienTruongPersona, 'audit-logs')).toBe(true);

            // Blocked from system administration and council grading without council assignment
            expect(canViewFeature(vienTruongPersona, 'permissions')).toBe(false);
            expect(canViewFeature(vienTruongPersona, 'my-registration')).toBe(false);
            expect(canViewFeature(vienTruongPersona, 'defense-grading')).toBe(false);
        });

        it('QUAN_TRI_VIEN can view user and system administration, but not academic council or institute features', () => {
            expect(canViewFeature(quanTriVienPersona, 'users')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'permissions')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'announcements')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'portal-content')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'notifications')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'project-oversight')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'all-topics')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'admin-dashboard')).toBe(true);
            expect(canViewFeature(quanTriVienPersona, 'audit-logs')).toBe(true);
            expect(canViewFeature(giaoVuPersona, 'audit-logs')).toBe(false);

            // Blocked from academic workflows, council grading, and institute governance
            expect(canViewFeature(quanTriVienPersona, 'defense-result-approvals')).toBe(false);
            expect(canViewFeature(quanTriVienPersona, 'defense-grading')).toBe(false);
            expect(canViewFeature(quanTriVienPersona, 'outline-reviews')).toBe(false);
            expect(canViewFeature(quanTriVienPersona, 'lecturer-institute')).toBe(false);
            expect(canViewFeature(quanTriVienPersona, 'my-registration')).toBe(false);
            expect(canViewFeature(quanTriVienPersona, 'my-topics')).toBe(false);
        });
    });

    describe('2. Feature Action Enforcement (canPerformFeatureAction)', () => {
        it('STUDENT action capabilities', () => {
            expect(canPerformFeatureAction(studentPersona, 'my-registration', 'register')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-registration', 'rename')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-registration', 'cancel')).toBe(true);

            expect(canPerformFeatureAction(studentPersona, 'my-submissions', 'submitBm01')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-submissions', 'submitBm02')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-submissions', 'submitTask')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-submissions', 'signCheckpoint')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-archive', 'submitPreDefense')).toBe(true);
            expect(canPerformFeatureAction(studentPersona, 'my-archive', 'submitFinal')).toBe(true);

            // Blocked actions
            expect(canPerformFeatureAction(studentPersona, 'my-topics', 'create')).toBe(false);
            expect(canPerformFeatureAction(studentPersona, 'users', 'create')).toBe(false);
        });

        it('GVHD action capabilities', () => {
            expect(canPerformFeatureAction(gvhdPersona, 'my-topics', 'create')).toBe(true);
            expect(canPerformFeatureAction(gvhdPersona, 'my-topics', 'update')).toBe(true);
            expect(canPerformFeatureAction(gvhdPersona, 'mentored-students', 'reviewMentorRequest')).toBe(true);
            expect(canPerformFeatureAction(gvhdPersona, 'progress-checkpoints', 'reviewBm03')).toBe(true);
            expect(canPerformFeatureAction(gvhdPersona, 'progress-checkpoints', 'signBm04')).toBe(true);

            // GVHD in council can submit scores
            expect(canPerformFeatureAction(gvhdCouncilPersona, 'defense-grading', 'submitScore')).toBe(true);
            expect(canPerformFeatureAction(gvhdCouncilPersona, 'outline-reviews', 'review')).toBe(true);

            // Normal GVHD cannot submit defense score
            expect(canPerformFeatureAction(gvhdPersona, 'defense-grading', 'submitScore')).toBe(false);

            // GVHD cannot perform admin mutations
            expect(canPerformFeatureAction(gvhdPersona, 'project-enrollments', 'assignMentor')).toBe(false);
            expect(canPerformFeatureAction(gvhdPersona, 'defense-lock', 'lock')).toBe(false);
        });

        it('GIAO_VU action capabilities', () => {
            expect(canPerformFeatureAction(giaoVuPersona, 'project-enrollments', 'manageEnrollment')).toBe(true);
            expect(canPerformFeatureAction(giaoVuPersona, 'outline-councils', 'manage')).toBe(true);
            expect(canPerformFeatureAction(giaoVuPersona, 'defense-councils', 'manage')).toBe(true);
            expect(canPerformFeatureAction(giaoVuPersona, 'defense-lock', 'returnScorebook')).toBe(true);
            expect(canPerformFeatureAction(giaoVuPersona, 'rubric-config', 'manage')).toBe(true);
            expect(canPerformFeatureAction(giaoVuPersona, 'project-oversight', 'manageArchiveWindow')).toBe(true);
            expect(canPerformFeatureAction(giaoVuPersona, 'project-oversight', 'exportArchive')).toBe(true);

            // GIAO_VU CANNOT review topics, lock rubric, resolve manual reviews, or approve/publish defense results
            expect(canPerformFeatureAction(giaoVuPersona, 'all-topics', 'review')).toBe(false);
            expect(canPerformFeatureAction(giaoVuPersona, 'rubric-config', 'lock')).toBe(false);
            expect(canPerformFeatureAction(giaoVuPersona, 'defense-lock', 'lock')).toBe(false);
            expect(canPerformFeatureAction(giaoVuPersona, 'project-oversight', 'resolveManualReview')).toBe(false);
            expect(canPerformFeatureAction(giaoVuPersona, 'defense-result-approvals', 'approve')).toBe(false);
            expect(canPerformFeatureAction(giaoVuPersona, 'result-publications', 'publish')).toBe(false);

            // GIAO_VU CANNOT manage system users
            expect(canPerformFeatureAction(giaoVuPersona, 'users', 'create')).toBe(false);
        });

        it('VIEN_TRUONG action capabilities', () => {
            expect(canPerformFeatureAction(vienTruongPersona, 'defense-result-approvals', 'approve')).toBe(true);
            expect(canPerformFeatureAction(vienTruongPersona, 'result-publications', 'publish')).toBe(true);
            expect(canPerformFeatureAction(vienTruongPersona, 'academic-reports', 'export')).toBe(true);
            expect(canPerformFeatureAction(vienTruongPersona, 'rubric-config', 'lock')).toBe(true);
            expect(canPerformFeatureAction(vienTruongPersona, 'project-oversight', 'resolveManualReview')).toBe(true);
            expect(canPerformFeatureAction(vienTruongPersona, 'project-oversight', 'manageArchiveWindow')).toBe(true);
            expect(canPerformFeatureAction(vienTruongPersona, 'project-oversight', 'exportArchive')).toBe(true);

            // VIEN_TRUONG CANNOT perform technical administrator user management
            expect(canPerformFeatureAction(vienTruongPersona, 'users', 'create')).toBe(false);
            expect(canPerformFeatureAction(vienTruongPersona, 'permissions', 'manageGroups')).toBe(false);
        });

        it('QUAN_TRI_VIEN action capabilities and strict lack of academic bypass', () => {
            expect(canPerformFeatureAction(quanTriVienPersona, 'users', 'create')).toBe(true);
            expect(canPerformFeatureAction(quanTriVienPersona, 'users', 'edit')).toBe(true);
            expect(canPerformFeatureAction(quanTriVienPersona, 'users', 'delete')).toBe(true);
            expect(canPerformFeatureAction(quanTriVienPersona, 'users', 'import')).toBe(true);
            expect(canPerformFeatureAction(quanTriVienPersona, 'permissions', 'manageGroups')).toBe(true);
            expect(canPerformFeatureAction(quanTriVienPersona, 'announcements', 'create')).toBe(true);
            expect(canPerformFeatureAction(quanTriVienPersona, 'project-oversight', 'exportArchive')).toBe(true);

            // Strictly NO technical admin bypass for academic approvals, rubric lock, or manual review resolution
            expect(canPerformFeatureAction(quanTriVienPersona, 'defense-result-approvals', 'approve')).toBe(false);
            expect(canPerformFeatureAction(quanTriVienPersona, 'result-publications', 'publish')).toBe(false);
            expect(canPerformFeatureAction(quanTriVienPersona, 'outline-reviews', 'review')).toBe(false);
            expect(canPerformFeatureAction(quanTriVienPersona, 'defense-lock', 'lock')).toBe(false);
            expect(canPerformFeatureAction(quanTriVienPersona, 'rubric-config', 'lock')).toBe(false);
            expect(canPerformFeatureAction(quanTriVienPersona, 'all-topics', 'review')).toBe(false);
            expect(canPerformFeatureAction(quanTriVienPersona, 'project-oversight', 'resolveManualReview')).toBe(false);
        });
    });

    describe('3. Scoped Delegation Context Evaluation', () => {
        const delegateeLecturer = {
            id: 250,
            role: 'LECTURER',
            basePermissions: ['VIEW_MY_TOPICS'],
            permissions: ['VIEW_MY_TOPICS', 'OUTLINE_REVIEW', 'VIEW_OUTLINE_REVIEWS'],
            hasOutlineCouncilAssignment: true,
            activeDelegations: [
                {
                    capabilityCode: 'OUTLINE_REVIEW',
                    semesterId: 'SEMESTER_2026_1',
                    department: 'CNTT',
                    status: 'ACTIVE',
                    expiresAt: new Date(Date.now() + 86400000).toISOString(),
                },
                {
                    capabilityCode: 'VIEW_OUTLINE_REVIEWS',
                    semesterId: 'SEMESTER_2026_1',
                    department: 'CNTT',
                    status: 'ACTIVE',
                    expiresAt: new Date(Date.now() + 86400000).toISOString(),
                },
            ],
        };

        it('allows action when context matches delegation scope (semester & department)', () => {
            const matchingContext = {
                semesterId: 'SEMESTER_2026_1',
                department: 'CNTT',
            };
            expect(canViewFeature(delegateeLecturer, 'outline-reviews', matchingContext)).toBe(true);
            expect(canPerformFeatureAction(delegateeLecturer, 'outline-reviews', 'review', matchingContext)).toBe(true);
        });

        it('denies action when semester does not match delegation scope', () => {
            const mismatchedSemesterContext = {
                semesterId: 'SEMESTER_2025_2',
                department: 'CNTT',
            };
            expect(canPerformFeatureAction(delegateeLecturer, 'outline-reviews', 'review', mismatchedSemesterContext)).toBe(false);
        });

        it('denies action when department does not match delegation scope', () => {
            const mismatchedDeptContext = {
                semesterId: 'SEMESTER_2026_1',
                department: 'DIEN_TU',
            };
            expect(canPerformFeatureAction(delegateeLecturer, 'outline-reviews', 'review', mismatchedDeptContext)).toBe(false);
        });

        it('denies action when delegation is expired', () => {
            const expiredUser = {
                ...delegateeLecturer,
                activeDelegations: [
                    {
                        capabilityCode: 'OUTLINE_REVIEW',
                        semesterId: 'SEMESTER_2026_1',
                        department: 'CNTT',
                        status: 'ACTIVE',
                        expiresAt: new Date(Date.now() - 3600000).toISOString(), // expired 1 hour ago
                    },
                ],
            };
            const context = { semesterId: 'SEMESTER_2026_1', department: 'CNTT' };
            expect(canPerformFeatureAction(expiredUser, 'outline-reviews', 'review', context)).toBe(false);
        });

        it('denies action when delegation is revoked', () => {
            const revokedUser = {
                ...delegateeLecturer,
                activeDelegations: [
                    {
                        capabilityCode: 'OUTLINE_REVIEW',
                        semesterId: 'SEMESTER_2026_1',
                        department: 'CNTT',
                        status: 'REVOKED',
                        expiresAt: new Date(Date.now() + 86400000).toISOString(),
                    },
                ],
            };
            const context = { semesterId: 'SEMESTER_2026_1', department: 'CNTT' };
            expect(canPerformFeatureAction(revokedUser, 'outline-reviews', 'review', context)).toBe(false);
        });
    });

    describe('4. Navigation Filtering (getVisibleNavigation)', () => {
        it('STUDENT receives only student menu items', () => {
            const nav = getVisibleNavigation(studentPersona);
            const groups = nav.map((g) => g.title);
            expect(groups).toContain('Đăng ký & đề cương');
            expect(groups).toContain('Thực hiện đồ án');
            expect(groups).toContain('Bảo vệ & hoàn tất');
            expect(groups).not.toContain('Quản trị học vụ');
            expect(groups).not.toContain('Quản trị hệ thống');

            const allItems = nav.flatMap((g) => g.items.map((i) => i.key));
            expect(allItems).toContain('my-registration');
            expect(allItems).toContain('my-submissions');
            expect(allItems).toContain('my-grades');
            expect(allItems).not.toContain('users');
            expect(allItems).not.toContain('my-topics');
        });

        it('GVHD receives mentor menu items without admin or student items', () => {
            const nav = getVisibleNavigation(gvhdPersona);
            const allItems = nav.flatMap((g) => g.items.map((i) => i.key));
            expect(allItems).toContain('my-topics');
            expect(allItems).toContain('mentored-students');
            expect(allItems).toContain('progress-checkpoints');
            expect(allItems).not.toContain('my-registration');
            expect(allItems).not.toContain('users');
            expect(allItems).not.toContain('outline-councils');
        });

        it('GIAO_VU receives academic coordination items without system admin user management', () => {
            const nav = getVisibleNavigation(giaoVuPersona);
            const allItems = nav.flatMap((g) => g.items.map((i) => i.key));
            expect(allItems).toContain('project-periods');
            expect(allItems).toContain('all-topics');
            expect(allItems).toContain('outline-councils');
            expect(allItems).toContain('defense-councils');
            expect(allItems).toContain('defense-lock');
            expect(allItems).not.toContain('users');
            expect(allItems).not.toContain('permissions');
        });

        it('QUAN_TRI_VIEN receives system administration items without academic governance or grading', () => {
            const nav = getVisibleNavigation(quanTriVienPersona);
            const allItems = nav.flatMap((g) => g.items.map((i) => i.key));
            expect(allItems).toContain('users');
            expect(allItems).toContain('permissions');
            expect(allItems).toContain('portal-content');
            expect(allItems).toContain('project-periods');
            expect(allItems).toContain('project-oversight');
            expect(allItems).toContain('all-topics');
            expect(allItems).not.toContain('defense-result-approvals');
            expect(allItems).not.toContain('defense-grading');
            expect(allItems).not.toContain('outline-reviews');
            expect(allItems).not.toContain('lecturer-institute');
        });
    });

    describe('5. Task 2 Governance Workspace & PROD Dev-Tool Hiding', () => {
        it('allows ADMIN with academic governance permissions to pass evaluatePolicy for /lecturer/institute but NOT /lecturer/grading or /lecturer/outline-evaluations', () => {
            const academicAdmin = {
                id: 601,
                role: 'ADMIN',
                permissions: ['INSTITUTE_OPERATIONS_VIEW', 'ARCHIVE_ACADEMIC_AFFAIRS_REVIEW', 'DEFENSE_COUNCIL_MANAGE', 'DEFENSE_SCORE_VIEW', 'OUTLINE_COUNCIL_MANAGE', 'OUTLINE_REVIEW'],
            };

            expect(evaluatePolicy(academicAdmin, FEATURE_POLICIES['lecturer-institute'])).toBe(true);
            expect(canViewFeature(academicAdmin, 'lecturer-institute')).toBe(true);
            expect(evaluatePolicy(academicAdmin, FEATURE_POLICIES['defense-grading'])).toBe(false);
            expect(evaluatePolicy(academicAdmin, FEATURE_POLICIES['outline-reviews'])).toBe(false);

            // Technical admin without institute governance perms stays blocked from /lecturer/institute
            const techAdmin = {
                id: 602,
                role: 'ADMIN',
                permissions: ['VIEW_USERS', 'USER_MANAGE', 'MANUAL_REVIEW_VIEW'],
            };
            expect(evaluatePolicy(techAdmin, FEATURE_POLICIES['lecturer-institute'])).toBe(false);
        });

        it('hides dev-date-adjuster in PROD mode and keeps it available in non-PROD mode', () => {
            const semesterAdmin = {
                id: 603,
                role: 'ADMIN',
                permissions: ['SEMESTER_MANAGE'],
            };

            const prodPolicies = buildFeaturePolicies({ isProd: true });
            expect(prodPolicies['dev-date-adjuster']).toBeUndefined();

            const devPolicies = buildFeaturePolicies({ isProd: false });
            expect(devPolicies['dev-date-adjuster']).toBeDefined();

            expect(evaluatePolicy(semesterAdmin, devPolicies['dev-date-adjuster'], { isProd: true })).toBe(false);
            expect(evaluatePolicy(semesterAdmin, devPolicies['dev-date-adjuster'], { isProd: false })).toBe(true);

            const prodNav = getVisibleNavigation(semesterAdmin, { isProd: true });
            const prodKeys = prodNav.flatMap((g) => g.items.map((i) => i.key));
            expect(prodKeys).not.toContain('dev-date-adjuster');

            const devNav = getVisibleNavigation(semesterAdmin, { isProd: false });
            const devKeys = devNav.flatMap((g) => g.items.map((i) => i.key));
            expect(devKeys).toContain('dev-date-adjuster');
        });

        it('separates MANUAL_REVIEW_VIEW and MANUAL_REVIEW_RESOLVE in project-oversight / manual-review policies', () => {
            const viewerOnly = {
                id: 604,
                role: 'ADMIN',
                permissions: ['MANUAL_REVIEW_VIEW'],
            };
            const resolver = {
                id: 605,
                role: 'LECTURER',
                permissions: ['MANUAL_REVIEW_VIEW', 'MANUAL_REVIEW_RESOLVE'],
            };

            expect(canViewFeature(viewerOnly, 'project-oversight')).toBe(true);
            expect(canPerformFeatureAction(viewerOnly, 'project-oversight', 'resolveManualReview')).toBe(false);
            expect(canPerformFeatureAction(resolver, 'project-oversight', 'resolveManualReview')).toBe(true);
        });
    });
});


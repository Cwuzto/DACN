import { test, expect } from '@playwright/test';

const PERSONAS = {
    STUDENT: {
        id: 'usr-stu-1',
        code: 'SV0001',
        fullName: 'Nguyễn Văn An',
        email: 'sv0001@student.tdmu.edu.vn',
        role: 'STUDENT',
        status: 'ACTIVE',
        permissions: [
            'VIEW_MY_REGISTRATION',
            'REGISTER_TOPIC',
            'VIEW_MY_SUBMISSIONS',
            'VIEW_MY_ARCHIVE',
            'SUBMIT_BM01',
            'SUBMIT_BM02',
            'SUBMIT_TASK',
            'SUBMIT_PRE_DEFENSE_ARCHIVE',
            'SUBMIT_FINAL_ARCHIVE',
            'VIEW_MY_GRADES',
        ],
    },
    LECTURER: {
        id: 'usr-lec-1',
        code: 'GV001',
        fullName: 'TS. Trần Minh Tuấn',
        email: 'gv001@tdmu.edu.vn',
        role: 'LECTURER',
        isInstituteDirector: true,
        status: 'ACTIVE',
        permissions: [
            'VIEW_MENTORED_STUDENTS',
            'VIEW_MENTOR_STUDENTS',
            'VIEW_MY_TOPICS',
            'TOPIC_CREATE',
            'TOPIC_UPDATE_OWN',
            'MENTOR_REQUEST_REVIEW',
            'VIEW_OUTLINE_REVIEWS',
            'OUTLINE_REVIEW',
            'VIEW_CHECKPOINTS',
            'VIEW_BM04_EVALUATIONS',
            'BM03_REVIEW',
            'BM02A_ADVISOR_SIGN',
            'BM02A_FINAL_APPROVE',
            'VIEW_DEFENSE_GRADING',
            'DEFENSE_SCORE_VIEW',
            'DEFENSE_SCORE_SUBMIT',
            'VIEW_BM02_REVIEWS',
            'BM02_REVIEW',
            'VIEW_TOPIC_ASSIGNMENT_DECISIONS',
            'TOPIC_ASSIGNMENT_DECISION_ISSUE',
            'VIEW_DEFENSE_RESULTS_APPROVAL',
            'VIEW_RESULT_PUBLICATIONS',
        ],
    },
    ADMIN: {
        id: 'usr-admin-1',
        code: 'AD001',
        fullName: 'Quản trị viên Hệ thống',
        email: 'admin@tdmu.edu.vn',
        role: 'ADMIN',
        status: 'ACTIVE',
        permissions: [
            'VIEW_USERS',
            'USER_MANAGE',
            'VIEW_PERMISSIONS',
            'PERMISSION_GROUP_MANAGE',
            'VIEW_PROJECT_PERIODS',
            'SEMESTER_MANAGE',
            'VIEW_ALL_TOPICS',
            'TOPIC_REVIEW',
            'VIEW_PROJECT_OVERSIGHT',
            'PROJECT_OVERSIGHT_MANAGE',
            'REPORT_VIEW',
            'VIEW_DEFENSE_LOCK_LEDGER',
            'VIEW_RESULT_LOCKS',
            'DEFENSE_SCORE_VIEW',
            'RESULT_LOCK',
            'VIEW_DEFENSE_RESULT_APPROVALS',
            'DEFENSE_RESULT_APPROVE',
            'VIEW_RESULT_PUBLICATIONS',
            'RESULT_PUBLICATION_PUBLISH',
            'VIEW_RUBRIC_CONFIG',
            'RUBRIC_MANAGE',
            'VIEW_COUNCIL_ASSIGNMENTS',
            'OUTLINE_COUNCIL_MANAGE',
            'DEFENSE_COUNCIL_MANAGE',
            'VIEW_DEFENSE_GRADING',
            'VIEW_PROJECT_ENROLLMENTS',
            'ENROLLMENT_MANAGE',
            'PROJECT_CATALOG_MANAGE',
            'VIEW_ANNOUNCEMENTS',
            'VIEW_PORTAL_CONTENT',
            'VIEW_NOTIFICATIONS',
        ],
    },
};

const MOCK_SEMESTER = {
    id: 1,
    code: 'DATN-HK1-2026-27',
    name: 'Học kỳ 1 · 2026–2027',
    academicYear: '2026-2027',
    status: 'ONGOING',
    isCurrent: true,
    registrationOpen: true,
};

async function setupMockApi(page, personaKey) {
    const user = personaKey ? PERSONAS[personaKey] : null;
    if (user) {
        await page.addInitScript(({ token, currentUser }) => {
            localStorage.setItem('token', token);
            localStorage.setItem('user', JSON.stringify(currentUser));
        }, { token: `mock-${personaKey.toLowerCase()}-token`, currentUser: user });
    }

    await page.route('**/api/**', async (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname;

        const ok = (data) =>
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true, data }),
            });

        if (path.endsWith('/auth/me')) {
            return user ? ok(user) : route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ success: false }) });
        }
        if (path.includes('/portal/public') || path.includes('/portal-content')) {
            return ok({ announcements: [], lecturers: [], templates: [], roadmapStages: [], heroTitle: 'Hệ thống Quản lý Đồ án' });
        }
        if (path.includes('/announcements')) {
            return ok([]);
        }
        if (path.includes('/semesters')) {
            return ok([MOCK_SEMESTER]);
        }
        if (path.includes('/notifications')) {
            return ok([]);
        }
        if (path.includes('/evaluations/score-sheet/')) {
            return ok({
                registrationId: 101,
                scoreLocked: false,
                activeScorerCount: 3,
                lockedScorerCount: 0,
                student: { id: 'usr-stu-1', code: 'SV0001', fullName: 'Nguyễn Văn An', className: 'D22CNTT01' },
                topic: { id: 10, code: 'DT-010', title: 'Xây dựng hệ thống quản lý đồ án trên nền tảng web và di động' },
                council: { id: 5, name: 'Hội đồng Bảo vệ 01', room: 'P.B204', defenseDate: '2026-12-20T08:00:00Z' },
                mentor: { fullName: 'TS. Trần Minh Tuấn' },
                rubric: {
                    id: 1,
                    version: 'v1',
                    criteria: [
                        { code: 'C1', name: 'Nội dung & Phương pháp nghiên cứu', maxScore: 4, order: 1, levels: [] },
                        { code: 'C2', name: 'Sản phẩm & Thực nghiệm', maxScore: 4, order: 2, levels: [] },
                        { code: 'C3', name: 'Báo cáo & Trình bày', maxScore: 2, order: 3, levels: [] },
                    ],
                },
                scores: [],
                generalComment: '',
                dossier: { pdfFile: null, wordFile: null, bm04: null },
            });
        }
        if (path.includes('/dashboard/student')) {
            return ok({
                activeSemester: MOCK_SEMESTER,
                registrationDetails: {
                    registrationId: 101,
                    id: 101,
                    status: 'IN_PROGRESS_BM03',
                    topicTitle: 'Hệ thống quản lý đồ án tốt nghiệp',
                    topicCode: 'DT-010',
                    mentorName: 'TS. Trần Minh Tuấn',
                    mentorEmail: 'gv001@tdmu.edu.vn',
                },
                workItems: [],
                waitingStatus: null,
                stats: { completedCount: 2, pendingCount: 1, totalCount: 5 },
            });
        }
        if (path.includes('/dashboard/lecturer-overview')) {
            return ok({
                activeSemester: MOCK_SEMESTER,
                mentorSummary: { supervisedCount: 3, maxStudents: 10 },
                attentionQueue: [],
                students: [
                    {
                        id: 101,
                        registrationId: 101,
                        status: 'IN_PROGRESS_BM03',
                        student: { id: 'usr-stu-1', code: 'SV0001', fullName: 'Nguyễn Văn An', email: 'sv0001@student.tdmu.edu.vn' },
                        topic: { id: 10, code: 'DT-010', title: 'Hệ thống quản lý đồ án tốt nghiệp' },
                    },
                ],
            });
        }
        if (path.includes('/dashboard/stats')) {
            return ok({
                totalStudents: 30,
                totalLecturers: 15,
                totalTopics: 25,
                completedTopics: 10,
                pendingRegistrations: 2,
                unassignedRegistrations: 0,
                upcomingDefenses: 3,
            });
        }
        if (path.includes('/rubrics')) {
            return ok([]);
        }
        if (path.includes('/permission')) {
            return ok({ roles: [], permissions: [], modules: [] });
        }
        return ok([]);
    });
}

async function assertNoHorizontalOverflow(page, routePath) {
    await page.waitForTimeout(450);
    const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        bodyScrollWidth: document.body ? document.body.scrollWidth : 0,
    }));
    expect(
        metrics.scrollWidth,
        `Horizontal overflow on ${routePath}: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`
    ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.describe('Mobile Responsiveness Audit (375x812)', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('Public portal & forgot-password render cleanly with zero horizontal overflow', async ({ page }) => {
        await setupMockApi(page, null);
        for (const path of ['/', '/forgot-password']) {
            await page.goto(path, { waitUntil: 'domcontentloaded' });
            await assertNoHorizontalOverflow(page, path);
        }
    });

    test('Student routes render with topbar left menu drawer and zero overflow', async ({ page }) => {
        await setupMockApi(page, 'STUDENT');
        const routes = [
            '/student/dashboard',
            '/student/topics',
            '/student/submissions',
            '/student/grades',
            '/student/profile',
            '/student/notifications',
        ];
        for (const path of routes) {
            await page.goto(path, { waitUntil: 'domcontentloaded' });
            await assertNoHorizontalOverflow(page, path);

            const menuBtn = page.locator('button[aria-label="Mở menu điều hướng"]');
            await expect(menuBtn).toBeVisible();
            const box = await menuBtn.boundingBox();
            expect(box?.width).toBeGreaterThanOrEqual(40);
            expect(box?.height).toBeGreaterThanOrEqual(40);
            expect(box?.x).toBeLessThan(120);
        }

        // Open topbar drawer on student dashboard
        await page.goto('/student/dashboard', { waitUntil: 'domcontentloaded' });
        await page.locator('button[aria-label="Mở menu điều hướng"]').click();
        await expect(page.locator('.drawer-box.nav-drawer')).toBeVisible();
    });

    test('Lecturer routes + grading sheet sticky bottom bar render cleanly at 375x812', async ({ page }) => {
        await setupMockApi(page, 'LECTURER');
        const routes = [
            '/lecturer/dashboard',
            '/lecturer/students',
            '/lecturer/students/101',
            '/lecturer/topics',
            '/lecturer/approvals',
            '/lecturer/outline-evaluations',
            '/lecturer/title-adjustments',
            '/lecturer/progress',
            '/lecturer/grading',
            '/lecturer/institute',
        ];
        for (const path of routes) {
            await page.goto(path, { waitUntil: 'domcontentloaded' });
            await assertNoHorizontalOverflow(page, path);
        }

        await page.goto('/lecturer/grading/sheet/101', { waitUntil: 'domcontentloaded' });
        await assertNoHorizontalOverflow(page, '/lecturer/grading/sheet/101');
        await expect(page.getByRole('button', { name: 'Quay lại' }).first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Tài liệu & Nhận xét' }).first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Lưu nháp' }).first()).toBeVisible();
        await expect(page.getByRole('button', { name: 'Nộp & Khóa phiếu' }).first()).toBeVisible();
    });

    test('Admin routes render cleanly with zero horizontal overflow at 375x812', async ({ page }) => {
        await setupMockApi(page, 'ADMIN');
        const routes = [
            '/admin/dashboard',
            '/admin/users',
            '/admin/project-periods',
            '/admin/project-periods/1',
            '/admin/topics',
            '/admin/project-enrollments',
            '/admin/outline-councils',
            '/admin/outline-councils/1',
            '/admin/defense-councils',
            '/admin/defense-councils/1',
            '/admin/grading',
            '/admin/rubric-management',
            '/admin/oversight',
            '/admin/reports',
            '/admin/announcements',
            '/admin/notifications',
            '/admin/master-data',
            '/admin/portal',
            '/admin/permissions',
        ];
        for (const path of routes) {
            await page.goto(path, { waitUntil: 'domcontentloaded' });
            await assertNoHorizontalOverflow(page, path);
        }
    });

    test('Admin mobile drawer hides desktop-only Portal menu at 375x812', async ({ page }) => {
        await setupMockApi(page, 'ADMIN');
        await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' });
        await page.locator('button[aria-label="Mở menu điều hướng"]').click();
        const drawer = page.locator('.drawer-box.nav-drawer');
        await expect(drawer).toBeVisible();
        await expect(drawer.getByText('Cổng thông tin (Portal)')).toHaveCount(0);
    });
});


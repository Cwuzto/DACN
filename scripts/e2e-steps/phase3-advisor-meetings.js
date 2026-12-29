const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_MSSV = '2224802010927';
const STUDENT_NAME = 'Tạ Gia Bảo';

const MEETINGS_TO_CREATE = [
    {
        label: 'Buổi 1',
        location: 'Phòng làm việc Khoa CNTT - ĐH Thủ Dầu Một',
        content: 'Thống nhất kiến trúc hệ thống, thiết kế CSDL Prisma & phân quyền RBAC cho nền tảng quản lý đồ án.',
        completed: 'Đã hoàn thành sơ đồ ERD, schema Prisma với các model TopicRegistration, MeetingLog và phân quyền RBAC.',
        issues: 'Cần rà soát thêm ràng buộc dữ liệu khi chuyển trạng thái đề tài.',
        nextTasks: 'Triển khai các API backend cốt lõi và giao diện Work Hub cho sinh viên.',
    },
    {
        label: 'Buổi 2',
        location: 'Phòng Lab C204 - Khoa CNTT',
        content: 'Hoàn thiện API backend, giao diện Work Hub và kiểm thử luồng BM01-BM02.',
        completed: 'Đã hoàn thiện REST API cho đăng ký đề tài, duyệt đề cương, BM01-BM02 và giao diện Work Hub sinh viên.',
        issues: 'Tiếp tục tối ưu hiệu năng truy vấn danh sách sinh viên và xuất biểu mẫu.',
        nextTasks: 'Hoàn thiện sổ nhật ký BM03, báo cáo giữa kỳ và chuẩn bị tài liệu bảo vệ.',
    },
];

async function loginAdvisorUI(page, summary) {
    try {
        await loginViaUI(page, 'luongvq@tdmu.edu.vn', 'GV024');
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            summary.notes.push('loginViaUI helper matched a non-modal form submit; clicking modal submit button directly.');
            await authModal.locator('input[type="email"]').fill('luongvq@tdmu.edu.vn');
            await authModal.locator('input[type="password"]').fill('GV024');
            await authModal.locator('button[type="submit"]').click();
            await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 15000 });
            await page.waitForTimeout(1000);
        } else if (currentPath === '/') {
            throw loginErr;
        } else {
            summary.notes.push(`loginViaUI waitForURL timed out but SPA already navigated to ${currentUrl}`);
        }
    }
}

async function selectHK2SemesterIfPresent(page) {
    const semesterSelect = page.locator('.ant-select').filter({ hasText: /HK|Học kỳ/i }).first();
    if (await semesterSelect.isVisible().catch(() => false)) {
        const currentSemText = (await semesterSelect.innerText().catch(() => '')).trim();
        if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(currentSemText)) {
            await semesterSelect.click();
            await page.waitForTimeout(300);
            const hk2Opt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                .first();
            if (await hk2Opt.isVisible().catch(() => false)) {
                await hk2Opt.click();
                await page.waitForTimeout(800);
            } else {
                await page.keyboard.press('Escape');
            }
        }
    }
}

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Advisor (GV024 - Võ Quốc Lương)',
        phase: 'Phase 3 - Step 1: Create & Lock BM03 Meeting Logs',
    });

    const summary = {
        meetingLogsCountBefore: 0,
        meetingLogsCountAfter: 0,
        createdLogs: [],
        lockedLogsCount: 0,
        allLogsLocked: false,
        timelineAfter: [],
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginAdvisorUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'AdvisorDashboardAfterLogin')));

        // 2. Navigate to /lecturer/students via sidebar
        const studentsNav = page
            .locator('a[href="/lecturer/students"], .ant-menu-item:has-text("Sinh viên"), nav a:has-text("Sinh viên")')
            .first();
        if (await studentsNav.isVisible().catch(() => false)) {
            await studentsNav.click();
            await page.waitForURL('**/lecturer/students*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/lecturer/students`, { waitUntil: 'domcontentloaded' });
        }
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerStudentsList')));

        // 3. Open Tạ Gia Bảo (2224802010927) guidance page
        const studentCard = page
            .locator('[role="button"][aria-label*="Tạ Gia Bảo"], tr, .ant-table-row')
            .filter({ hasText: STUDENT_MSSV })
            .first();
        await studentCard.waitFor({ state: 'visible', timeout: 15000 });
        await studentCard.click();

        await page.waitForURL('**/lecturer/students/*', { timeout: 15000 });
        await page.waitForTimeout(1200);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentGuidancePage')));

        // 4. Navigate to BM03 Progress Tracking page (/lecturer/progress)
        const bm03CardBtn = page
            .locator('#guidance-form-card-BM03 button, button:has-text("Theo dõi tiến độ"), button:has-text("Mở tiến độ")')
            .first();
        if (await bm03CardBtn.isVisible().catch(() => false)) {
            await bm03CardBtn.click();
            await page.waitForURL('**/lecturer/progress*', { timeout: 15000 }).catch(() => {});
        }

        if (!page.url().includes('/lecturer/progress')) {
            const progressNav = page
                .locator('a[href="/lecturer/progress"], .ant-menu-item:has-text("Tiến độ")')
                .first();
            if (await progressNav.isVisible().catch(() => false)) {
                await progressNav.click();
                await page.waitForURL('**/lecturer/progress*', { timeout: 10000 }).catch(() => {});
            } else {
                await page.goto(`${BASE_URL}/lecturer/progress`, { waitUntil: 'domcontentloaded' });
            }
        }
        await page.waitForTimeout(1200);

        // Ensure Tạ Gia Bảo is selected on ProgressTrackingPage
        const headerHasStudent = await page
            .locator('main, #root')
            .first()
            .innerText()
            .then((t) => t.includes(STUDENT_MSSV))
            .catch(() => false);
        if (!headerHasStudent) {
            const studentListItem = page
                .locator('div, li, tr, button')
                .filter({ hasText: STUDENT_MSSV })
                .first();
            if (await studentListItem.isVisible().catch(() => false)) {
                await studentListItem.click();
                await page.waitForTimeout(1000);
            }
        }

        const timeline = page.locator('#meeting-timeline-container');
        await timeline.waitFor({ state: 'visible', timeout: 15000 });
        tracker.uiFindings.push(...(await auditPageUI(page, 'ProgressTrackingBeforeCreate')));

        const countMeetingCards = async () => {
            return page.locator('#meeting-timeline-container .timeline-card:has-text("Buổi ")').count();
        };

        summary.meetingLogsCountBefore = await countMeetingCards();
        summary.notes.push(`Initial meeting log count: ${summary.meetingLogsCountBefore}`);

        // 5. Create 2 realistic BM03 meeting logs if fewer than 2 exist
        for (let i = 0; i < MEETINGS_TO_CREATE.length; i++) {
            const item = MEETINGS_TO_CREATE[i];
            const timelineText = (await timeline.innerText().catch(() => '')).replace(/\s+/g, ' ');
            if (timelineText.includes(item.content)) {
                summary.notes.push(`${item.label} already present; skipping creation.`);
                continue;
            }

            const addBtn = page.getByRole('button', { name: /Thêm buổi hướng dẫn/i }).first();
            await addBtn.waitFor({ state: 'visible', timeout: 10000 });
            await addBtn.click();

            const modal = page.locator('.modal-box').filter({ hasText: /Ghi Nhận Buổi Hướng Dẫn Mới/i }).first();
            await modal.waitFor({ state: 'visible', timeout: 10000 });
            await page.waitForTimeout(400);

            if (i === 0) {
                tracker.uiFindings.push(...(await auditPageUI(page, 'CreateMeetingModalOpen')));
            }

            const locationInput = modal.locator('input[placeholder*="Phòng làm việc"]').first();
            if (await locationInput.isVisible().catch(() => false)) {
                await locationInput.fill(item.location);
            }

            await modal.locator('#bm03-content').fill(item.content);
            await modal.locator('#bm03-completed').fill(item.completed);

            const issuesInput = modal.locator('textarea[placeholder*="Khó khăn"]').first();
            if (await issuesInput.isVisible().catch(() => false)) {
                await issuesInput.fill(item.issues);
            }

            await modal.locator('#bm03-nexttasks').fill(item.nextTasks);

            const saveBtn = modal.getByRole('button', { name: /Lưu nhật ký buổi gặp/i }).first();
            await saveBtn.click();

            await modal.waitFor({ state: 'hidden', timeout: 15000 });
            await page.waitForTimeout(1000);
            summary.createdLogs.push(item.label);
        }

        // 6. Sign/lock all unlocked meeting logs as Advisor
        let signButtons = page.locator('#meeting-timeline-container button:has-text("Ký khóa buổi hướng dẫn")');
        let signCount = await signButtons.count();
        while (signCount > 0) {
            await signButtons.first().click();
            await page
                .locator('.ant-message-notice')
                .filter({ hasText: /Đã ký khóa buổi hướng dẫn thành công/i })
                .waitFor({ state: 'visible', timeout: 12000 })
                .catch(() => {});
            await page.waitForTimeout(1000);
            signCount = await signButtons.count();
        }

        // 7. Reload page to verify persisted state
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        await timeline.waitFor({ state: 'visible', timeout: 15000 });

        const meetingCards = page.locator('#meeting-timeline-container .timeline-card:has-text("Buổi ")');
        const totalCards = await meetingCards.count();
        summary.meetingLogsCountAfter = totalCards;

        let lockedCount = 0;
        for (let idx = 0; idx < totalCards; idx++) {
            const cardText = (await meetingCards.nth(idx).innerText()).replace(/\s+/g, ' ').trim();
            summary.timelineAfter.push(cardText);
            if (/Đã ký khóa/i.test(cardText) && /Đã ký bởi GVHD/i.test(cardText)) {
                lockedCount += 1;
            }
        }
        summary.lockedLogsCount = lockedCount;
        summary.allLogsLocked = totalCards >= 2 && lockedCount === totalCards;

        tracker.uiFindings.push(...(await auditPageUI(page, 'ProgressTrackingAfterLock')));

        recordPhaseReport({
            roleName: tracker.roleName,
            phase: tracker.phase,
            url: page.url(),
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 3 STEP 1 (ADVISOR BM03 MEETINGS) REPORT ===');
        console.log(JSON.stringify({
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        }, null, 2));

        if (!summary.allLogsLocked) {
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
    }
}

main().catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
});

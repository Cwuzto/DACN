const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_EMAIL = '2224802010927@student.tdmu.edu.vn';
const STUDENT_PASS = '2224802010927';

async function loginStudentUI(page, summary) {
    try {
        await loginViaUI(page, STUDENT_EMAIL, STUDENT_PASS);
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            summary.notes.push('loginViaUI helper matched a non-modal form submit; clicking modal submit button directly.');
            await authModal.locator('input[type="email"]').fill(STUDENT_EMAIL);
            await authModal.locator('input[type="password"]').fill(STUDENT_PASS);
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
        roleName: 'Role-Student (2224802010927 - Tạ Gia Bảo)',
        phase: 'Phase 3 - Step 2: Sign/Acknowledge BM03 Meeting Logs',
    });

    const summary = {
        finalUrl: '',
        bm03Visible: false,
        meetingLogsFound: 0,
        meetingLogHeaders: [],
        signButtonsFound: [],
        signedCount: 0,
        bm03AckAvailable: false,
        bm03AckCompleted: false,
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginStudentUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentDashboardAfterLogin')));

        // 2. Navigate to Student Work Hub (/student/work-hub -> redirects to /student/submissions)
        const workHubNav = page
            .locator('a[href="/student/submissions"], a[href="/student/work-hub"], .ant-menu-item:has-text("Nộp bài"), .ant-menu-item:has-text("Trung tâm"), .ant-menu-item:has-text("Công việc")')
            .first();
        if (await workHubNav.isVisible().catch(() => false)) {
            await workHubNav.click();
            await page.waitForURL('**/student/submissions*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/student/work-hub`, { waitUntil: 'domcontentloaded' });
        }
        await page.waitForTimeout(1500);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(800);
        summary.finalUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHub')));

        // 3. Look for BM03 card/task or StudentProgressActions
        const progressActions = page.locator('[data-testid="student-progress-actions"]').first();
        if (!(await progressActions.isVisible().catch(() => false))) {
            // Try clicking on BM03 item in the list/cards if not selected by default
            const bm03Item = page
                .locator('button, [role="button"], .work-item-card, .ant-card, div')
                .filter({ hasText: /Phiếu theo dõi tiến độ|BM03|buổi hướng dẫn/i })
                .first();
            if (await bm03Item.isVisible().catch(() => false)) {
                await bm03Item.click();
                await page.waitForTimeout(800);
            } else {
                // Also try navigating with ?work=BM03
                await page.goto(`${BASE_URL}/student/submissions?work=BM03`, { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(1200);
            }
        }

        summary.bm03Visible = await progressActions.isVisible().catch(() => false);
        if (summary.bm03Visible) {
            tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHubBM03Section')));

            // Expand all meeting sessions if "Mở tất cả" button exists
            const expandAllBtn = progressActions.getByRole('button', { name: /Mở tất cả/i }).first();
            if (await expandAllBtn.isVisible().catch(() => false)) {
                await expandAllBtn.click();
                await page.waitForTimeout(400);
            }

            // Collect meeting log headers & status tags
            const collapseItems = progressActions.locator('.bm03-inline-collapse .ant-collapse-item');
            summary.meetingLogsFound = await collapseItems.count();
            for (let i = 0; i < summary.meetingLogsFound; i++) {
                const headerText = (await collapseItems.nth(i).locator('.ant-collapse-header').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
                summary.meetingLogHeaders.push(headerText);
            }

            // Check all visible buttons inside progressActions
            const btns = progressActions.locator('button');
            const btnCount = await btns.count();
            for (let i = 0; i < btnCount; i++) {
                const txt = (await btns.nth(i).innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
                if (txt) summary.signButtonsFound.push(txt);
            }

            // Check if "Ký xác nhận" button (BM03 48h Ack) is visible
            const ackBtn = progressActions.getByRole('button', { name: /Ký xác nhận/i }).first();
            if (await ackBtn.isVisible().catch(() => false)) {
                summary.bm03AckAvailable = true;
                await ackBtn.click();
                await page.waitForTimeout(500);
                tracker.uiFindings.push(...(await auditPageUI(page, 'StudentBM03AckModal')));

                const modal = page.locator('.ant-modal').filter({ hasText: /Xác Nhận Phiếu Theo Dõi Tiến Độ/i }).first();
                const submitAckBtn = modal.getByRole('button', { name: /Gửi xác nhận|Ký xác nhận|Xác nhận/i }).last();
                if (await submitAckBtn.isVisible().catch(() => false)) {
                    await submitAckBtn.click();
                    await page.waitForTimeout(1500);
                    summary.bm03AckCompleted = true;
                    summary.signedCount = summary.meetingLogsFound;
                }
            } else {
                summary.notes.push(
                    'No "Ký xác nhận" button is rendered for Student on individual meeting logs or whole BM03 yet. ' +
                    'Per codebase (StudentProgressActions.jsx & bm03Routes.js), individual meeting logs are only signed/locked by Advisor (POST /bm03/meetings/:id/sign -> "Đã ký khóa"); ' +
                    'Student only signs/acknowledges the whole BM03 form (POST /bm03/:id/student-acknowledge) AFTER Advisor completes whole-BM03 signature (POST /bm03/:id/advisor-sign).'
                );
            }
        } else {
            summary.notes.push('StudentProgressActions (BM03 section) was not visible on /student/submissions.');
            const bodySnippet = (await page.locator('main, #root').first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
            summary.notes.push(`Page text snippet: ${bodySnippet}`);
        }
    } catch (err) {
        tracker.pageErrors.push({
            url: page.url(),
            message: `Script error: ${err.message}`,
        });
    } finally {
        const report = {
            role: tracker.roleName,
            phase: tracker.phase,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        };
        recordPhaseReport(report);
        console.log(JSON.stringify(report, null, 2));
        await browser.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

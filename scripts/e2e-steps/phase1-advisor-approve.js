const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const TOPIC_TITLE =
    'Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI cho Viện Công nghệ Số';
const STUDENT_MSSV = '2224802010927';
const STUDENT_NAME = 'Tạ Gia Bảo';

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

async function selectHk2SemesterFilter(page) {
    const filterSemesterSelect = page.locator('#view-topics .ant-select').first();
    if (await filterSemesterSelect.isVisible().catch(() => false)) {
        await filterSemesterSelect.click();
        await page.waitForTimeout(300);
        const hk2Option = page
            .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
            .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
            .first();
        if (await hk2Option.isVisible().catch(() => false)) {
            await hk2Option.click();
            await page.waitForTimeout(600);
        } else {
            await page.keyboard.press('Escape');
        }
    }
}

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Advisor (GV024 - Võ Quốc Lương)',
        phase: 'Phase 1 - Step 3: Advisor Approve Registration',
    });

    const summary = {
        registrationApproved: false,
        topicStatusAfterApprove: null,
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginAdvisorUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'AfterLogin')));

        // 2. Navigate to /lecturer/topics
        const sidebarTopicLink = page
            .locator('a[href="/lecturer/topics"], .ant-menu-item:has-text("Đề tài"), nav a:has-text("Đề tài")')
            .first();
        if (await sidebarTopicLink.isVisible().catch(() => false)) {
            await sidebarTopicLink.click();
            await page.waitForURL('**/lecturer/topics*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/lecturer/topics`, { waitUntil: 'domcontentloaded' });
        }
        await page.locator('#view-topics').waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(800);
        await selectHk2SemesterFilter(page);
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerTopicsBeforeApprove')));

        // 3. Open "Xem đơn đăng ký" for topic DT-1 (or log row text & navigate via sidebar if button absent)
        const topicRow = page
            .locator('#view-topics tr, #view-topics .ant-table-row')
            .filter({ hasText: TOPIC_TITLE })
            .first();
        await topicRow.waitFor({ state: 'visible', timeout: 10000 });
        const beforeRowText = (await topicRow.innerText()).replace(/\s+/g, ' ').trim();
        summary.notes.push(`Row before approve: ${beforeRowText}`);

        const viewRegBtn = topicRow.getByRole('button', { name: /Xem đơn đăng ký/i }).first();
        if (await viewRegBtn.isVisible().catch(() => false)) {
            await viewRegBtn.click();
        } else {
            tracker.uiFindings.push(`[UX/COPY] Button 'Xem đơn đăng ký' not visible on topic row before approval; row text: ${beforeRowText}`);
            const approvalsLink = page.locator('a[href="/lecturer/approvals"], .ant-menu-item:has-text("Phê duyệt"), nav a:has-text("Phê duyệt")').first();
            if (await approvalsLink.isVisible().catch(() => false)) {
                await approvalsLink.click();
            } else {
                await page.goto(`${BASE_URL}/lecturer/approvals`, { waitUntil: 'domcontentloaded' });
            }
        }

        await page.waitForURL('**/lecturer/approvals*', { timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(1000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerApprovalsPage')));

        // 4. Find Tạ Gia Bảo's registration card and click "Chấp thuận hướng dẫn"
        const regCard = page
            .locator('.card, .ant-card')
            .filter({ hasText: STUDENT_MSSV })
            .filter({ hasText: TOPIC_TITLE })
            .first();

        let targetCard = regCard;
        if (!(await regCard.isVisible().catch(() => false))) {
            targetCard = page.locator('.card, .ant-card').filter({ hasText: STUDENT_NAME }).first();
        }
        await targetCard.waitFor({ state: 'visible', timeout: 15000 });

        const approveBtn = targetCard.getByRole('button', { name: /Chấp thuận hướng dẫn/i }).first();
        await approveBtn.waitFor({ state: 'visible', timeout: 10000 });
        await approveBtn.click();

        // Wait for approval request to complete and UI to update
        await page.waitForTimeout(1500);
        summary.registrationApproved = true;
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerApprovalsAfterApprove')));

        // 5. Navigate back to /lecturer/topics and verify status updates to Đã nhận SV / 1 / 1 sinh viên
        const backToTopicsLink = page
            .locator('a[href="/lecturer/topics"], .ant-menu-item:has-text("Đề tài"), nav a:has-text("Đề tài")')
            .first();
        if (await backToTopicsLink.isVisible().catch(() => false)) {
            await backToTopicsLink.click();
            await page.waitForURL('**/lecturer/topics*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/lecturer/topics`, { waitUntil: 'domcontentloaded' });
        }
        await page.locator('#view-topics').waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(1000);
        await selectHk2SemesterFilter(page);

        const updatedRow = page
            .locator('#view-topics tr, #view-topics .ant-table-row')
            .filter({ hasText: TOPIC_TITLE })
            .first();
        await updatedRow.waitFor({ state: 'visible', timeout: 10000 });
        const updatedRowText = (await updatedRow.innerText()).replace(/\s+/g, ' ').trim();
        summary.topicStatusAfterApprove = updatedRowText;
        summary.notes.push(`Updated row text: ${updatedRowText}`);

        const hasReceivedStudent =
            /Đã nhận SV/i.test(updatedRowText) &&
            /1\s*\/\s*1\s*sinh viên/i.test(updatedRowText);
        if (!hasReceivedStudent) {
            tracker.uiFindings.push(
                `[BLOCKER/API] Expected topic row to show 'Đã nhận SV' and '1 / 1 sinh viên', got: ${updatedRowText}`
            );
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerTopicsAfterApprove')));
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/API] Unhandled error: ${err.message}`);
        console.error(err);
    } finally {
        recordPhaseReport({
            roleName: tracker.roleName,
            phase: tracker.phase,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });
        await browser.close();
    }

    console.log('=== PHASE 1 STEP 3 SUMMARY ===');
    console.log(JSON.stringify({ summary, tracker }, null, 2));
}

main();


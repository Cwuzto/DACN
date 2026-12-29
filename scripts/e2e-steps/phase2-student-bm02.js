const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const TOPIC_TITLE =
    'Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI cho Viện Công nghệ Số';

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Student (2224802010927 - Tạ Gia Bảo)',
        phase: 'Phase 2 - Step 4: Student Fills & Signs BM02',
    });

    const summary = {
        bm02Submitted: false,
        resultingStatus: null,
        proposedTitle: null,
        notes: [],
    };

    try {
        // 1. Login via UI
        try {
            await loginViaUI(page, '2224802010927@student.tdmu.edu.vn', '2224802010927');
        } catch (loginErr) {
            const currentUrl = page.url();
            const currentPath = new URL(currentUrl).pathname;
            const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
            const modalVisible = await authModal.isVisible().catch(() => false);
            if (currentPath === '/' && modalVisible) {
                summary.notes.push('loginViaUI fallback: clicking modal submit directly.');
                await authModal.locator('input[type="email"]').fill('2224802010927@student.tdmu.edu.vn');
                await authModal.locator('input[type="password"]').fill('2224802010927');
                await authModal.locator('button[type="submit"]').click();
                await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 15000 });
                await page.waitForTimeout(1000);
            } else if (currentPath === '/') {
                const bodySnippet = (await page.locator('body').innerText().catch(() => '')).slice(0, 400);
                throw new Error(`Login stayed on /: ${bodySnippet}`);
            } else {
                summary.notes.push(`loginViaUI waitForURL timed out but SPA navigated to ${currentUrl}`);
            }
        }
        tracker.uiFindings.push(...(await auditPageUI(page, 'AfterLogin')));

        // 2. Navigate to Student Work Hub via sidebar or URL
        const workHubLink = page
            .locator('a[href="/student/work-hub"], .ant-menu-item:has-text("Không gian làm việc"), .ant-menu-item:has-text("Tiến độ")')
            .first();
        if (await workHubLink.isVisible().catch(() => false)) {
            await workHubLink.click();
            await page.waitForURL('**/student/work-hub*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/student/work-hub`, { waitUntil: 'domcontentloaded' });
        }

        await page.locator('.work-hub-topic-title, #region-ready').first().waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(1200);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHubPage')));

        // 3. Find BM02 section/button ("Nộp đơn" or "Nộp lại đơn")
        const submitBm02Btn = page.locator('button').filter({ hasText: /Nộp đơn|Nộp lại đơn/i }).first();
        if (!(await submitBm02Btn.isVisible().catch(() => false))) {
            // Check if already submitted ("Xem đơn" visible)
            const viewBm02Btn = page.locator('button').filter({ hasText: /Xem đơn/i }).first();
            if (await viewBm02Btn.isVisible().catch(() => false)) {
                summary.bm02Submitted = true;
                summary.notes.push('BM02 already submitted ("Xem đơn" visible).');
            } else {
                const hubText = (await page.locator('main, body').first().innerText()).slice(0, 1200);
                tracker.uiFindings.push(`[BLOCKER/API] "Nộp đơn" button not visible on /student/work-hub: ${hubText}`);
            }
        } else {
            await submitBm02Btn.click();

            const modal = page.locator('.ant-modal').filter({ hasText: /Phiếu đăng ký đề tài|BM02/i }).first();
            await modal.waitFor({ state: 'visible', timeout: 10000 });
            await page.waitForTimeout(500);

            // Check/fill bm02ProposedTitle
            const titleInput = modal.locator('input[id*="bm02ProposedTitle" i], input[placeholder*="tên đề tài đăng ký chính thức" i]').first();
            await titleInput.waitFor({ state: 'visible', timeout: 5000 });
            const existingVal = (await titleInput.inputValue().catch(() => '')).trim();
            if (!existingVal) {
                await titleInput.fill(TOPIC_TITLE);
                summary.proposedTitle = TOPIC_TITLE;
            } else {
                summary.proposedTitle = existingVal;
            }

            tracker.uiFindings.push(...(await auditPageUI(page, 'BM02SubmitModal')));

            // Click "Xác nhận & nộp"
            const confirmBtn = modal.locator('button').filter({ hasText: /Xác nhận & nộp/i }).first();
            await confirmBtn.click();

            await modal.waitFor({ state: 'hidden', timeout: 20000 });
            await page.waitForTimeout(1500);
            summary.bm02Submitted = true;
        }

        // 4. Verify UI confirms BM02 submitted & waiting for Advisor signature
        const hubTextAfter = await page.locator('main, body').first().innerText();
        const tagTexts = await page.locator('.ant-tag').allInnerTexts().catch(() => []);
        const viewBtnAfter = await page.locator('button').filter({ hasText: /Xem đơn/i }).first().isVisible().catch(() => false);
        const printBtnAfter = await page.locator('button').filter({ hasText: /In đơn/i }).first().isVisible().catch(() => false);

        const matchedStatus = tagTexts.find((t) =>
            /(BM02_SUBMITTED|Đã nộp đơn|Chờ.*duyệt|Chờ GVHD|Chờ giảng viên)/i.test(t)
        );

        if (matchedStatus) {
            summary.resultingStatus = matchedStatus.trim();
        } else if (/(BM02_SUBMITTED|Đã nộp đơn|Chờ GVHD|Chờ.*ký|Chờ duyệt)/i.test(hubTextAfter)) {
            const m = hubTextAfter.match(/(BM02_SUBMITTED|Đã nộp đơn[^\n]*|Chờ GVHD[^\n]*|Chờ duyệt[^\n]*)/i);
            summary.resultingStatus = m ? m[0].trim() : 'BM02_SUBMITTED';
        } else {
            summary.resultingStatus = tagTexts.slice(0, 6).join(' | ') || 'Unknown';
            tracker.uiFindings.push(`[BLOCKER/API] Could not verify BM02_SUBMITTED / waiting for Advisor status on /student/work-hub. Tags: ${JSON.stringify(tagTexts)}`);
        }

        if (!viewBtnAfter || !printBtnAfter) {
            summary.notes.push(`Post-submit buttons: Xem đơn=${viewBtnAfter}, In đơn=${printBtnAfter}`);
        } else {
            summary.notes.push('Verified "Xem đơn" and "In đơn" buttons are visible after submission.');
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHubAfterBM02')));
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

    console.log('=== PHASE 2 STEP 4 SUMMARY ===');
    console.log(JSON.stringify({ summary, tracker }, null, 2));
}

main();

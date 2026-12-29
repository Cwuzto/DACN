const path = require('path');
const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const BM01_PDF_PATH = path.resolve(
    __dirname,
    '../../filebaocao/e2e_pack/BM01_DeCuong_2224802010927_TaGiaBao.pdf'
);
const TOPIC_TITLE =
    'Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI cho Viện Công nghệ Số';

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Student (2224802010927 - Tạ Gia Bảo)',
        phase: 'Phase 2 - Step 1: Student Submit BM01 Outline',
    });

    const summary = {
        bm01Submitted: false,
        resultingStatus: null,
        uploadedFileName: null,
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
        await page.waitForTimeout(1000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHubPage')));

        // 3. Click "Nộp đề cương v1" (or "Nộp đề cương")
        const submitBtn = page.getByRole('button', { name: /Nộp đề cương/i }).first();
        if (!(await submitBtn.isVisible().catch(() => false))) {
            const viewBtn = page.getByRole('button', { name: /Xem bài nộp/i }).first();
            if (await viewBtn.isVisible().catch(() => false)) {
                summary.bm01Submitted = true;
                summary.notes.push('BM01 already submitted ("Xem bài nộp" visible).');
            } else {
                const hubText = (await page.locator('main, body').first().innerText()).slice(0, 600);
                tracker.uiFindings.push(`[BLOCKER/API] "Nộp đề cương" button not visible on /student/work-hub: ${hubText}`);
            }
        } else {
            await submitBtn.click();

            const modal = page.locator('.ant-modal').filter({ hasText: /Đề cương|BM01/i }).first();
            await modal.waitFor({ state: 'visible', timeout: 10000 });
            await page.waitForTimeout(400);

            // Fill topicTitle if empty
            const titleInput = modal.locator('input[id*="topicTitle" i], input[placeholder*="tên đề tài" i]').first();
            if (await titleInput.isVisible().catch(() => false)) {
                const currentVal = await titleInput.inputValue();
                if (!currentVal || !currentVal.trim()) {
                    await titleInput.fill(TOPIC_TITLE);
                }
            }

            // Upload PDF file
            const fileInput = modal.locator('input[type="file"]').first();
            await fileInput.setInputFiles(BM01_PDF_PATH);

            // Wait for upload to complete (uploaded filename appears in modal)
            await modal.getByText(/BM01_DeCuong_2224802010927_TaGiaBao\.pdf/i).waitFor({
                state: 'visible',
                timeout: 20000,
            });
            summary.uploadedFileName = 'BM01_DeCuong_2224802010927_TaGiaBao.pdf';
            await page.waitForTimeout(400);

            tracker.uiFindings.push(...(await auditPageUI(page, 'BM01SubmitModal')));

            // Click "Xác nhận và nộp"
            const confirmBtn = modal.getByRole('button', { name: /Xác nhận và nộp/i }).first();
            await confirmBtn.click();

            await modal.waitFor({ state: 'hidden', timeout: 20000 });
            await page.waitForTimeout(1500);
            summary.bm01Submitted = true;
        }

        // 4. Verify status updated to BM01_SUBMITTED / Chờ duyệt đề cương / Đã nộp đề cương
        const hubTextAfter = await page.locator('main, body').first().innerText();
        const statusTag = page.locator('.work-hub-header .ant-tag, header .ant-tag, .ant-tag').first();
        const tagTexts = await page.locator('.ant-tag').allInnerTexts().catch(() => []);
        const matchedStatus = tagTexts.find((t) =>
            /(Chờ duyệt đề cương|Đã nộp đề cương|BM01_SUBMITTED|Chờ hội đồng)/i.test(t)
        );

        if (matchedStatus) {
            summary.resultingStatus = matchedStatus.trim();
        } else if (/(Chờ duyệt đề cương|Đã nộp đề cương|BM01_SUBMITTED)/i.test(hubTextAfter)) {
            const m = hubTextAfter.match(/(Chờ duyệt đề cương|Đã nộp đề cương|BM01_SUBMITTED)/i);
            summary.resultingStatus = m ? m[1] : 'Submitted';
        } else {
            summary.resultingStatus = tagTexts.slice(0, 5).join(' | ') || 'Unknown';
            tracker.uiFindings.push(`[BLOCKER/API] Could not verify BM01_SUBMITTED status on /student/work-hub. Tags: ${JSON.stringify(tagTexts)}`);
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHubAfterBM01')));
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

    console.log('=== PHASE 2 STEP 1 SUMMARY ===');
    console.log(JSON.stringify({ summary, tracker }, null, 2));
}

main();

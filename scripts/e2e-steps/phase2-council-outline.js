const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const COMMENT_TEXT = 'Đề cương rõ ràng, mục tiêu và kế hoạch 15 tuần hợp lý. Đạt yêu cầu.';

async function logoutViaUI(page) {
    const logoutBtn = page.locator('button[title="Đăng xuất khỏi hệ thống"], button:has-text("Đăng xuất")').first();
    await logoutBtn.waitFor({ state: 'visible', timeout: 10000 });
    await logoutBtn.click();
    await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/login', { timeout: 10000 });
    await page.waitForTimeout(800);
}

async function navigateViaSidebarOrUrl(page, linkRegex, fallbackPath) {
    const navLink = page.locator('aside a, nav a, .ant-menu-item a, .ant-menu-item, [role="menuitem"]').filter({ hasText: linkRegex }).first();
    if (await navLink.isVisible().catch(() => false)) {
        await navLink.click();
        await page.waitForTimeout(1000);
    }
    if (!page.url().includes(fallbackPath)) {
        await page.goto(`${BASE_URL}${fallbackPath}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
    }
    console.log(`Navigated to: ${page.url()}`);
}

async function collectVisibleButtons(locator) {
    return locator.locator('button:visible').evaluateAll((btns) =>
        btns.map((b) => (b.innerText || b.getAttribute('aria-label') || b.getAttribute('title') || '').trim()).filter(Boolean)
    );
}

async function ensureCouncilSelected(page, councilName) {
    const heading = page.locator('#view-outline-evaluations h1').first();
    await heading.waitFor({ state: 'visible', timeout: 10000 });
    const currentTitle = (await heading.innerText()).trim();
    if (!currentTitle.includes(councilName)) {
        const councilSelect = page.locator('#view-outline-evaluations .ant-select').first();
        if (await councilSelect.isVisible().catch(() => false)) {
            await councilSelect.click();
            await page.waitForTimeout(300);
            const option = page.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: councilName }).first();
            await option.waitFor({ state: 'visible', timeout: 5000 });
            await option.click();
            await page.waitForTimeout(800);
        }
    }
}

async function runPhase2CouncilOutline() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'OUTLINE_COUNCIL_SECRETARY_AND_CHAIR',
        phase: 'Phase 2 - Step 3: Outline Council Evaluation',
    });

    const summary = {
        secretaryLogin: false,
        outlineEvaluationsVisited: false,
        secretaryControls: [],
        secretaryRowControls: [],
        secretaryGradedPass: false,
        secretarySubmittedToChair: false,
        secretaryLoggedOut: false,
        chairLogin: false,
        chairControls: [],
        chairRowControls: [],
        chairGradedPass: false,
        chairPublishedResults: false,
        finalUiStatus: null,
        notes: [],
    };

    try {
        // ============================================================
        // PART 1: Thư ký HĐ (tienlm@tdmu.edu.vn / GV005)
        // ============================================================
        console.log('=== Step 1: Login as Thư ký HĐ (tienlm@tdmu.edu.vn) ===');
        await loginViaUI(page, 'tienlm@tdmu.edu.vn', 'GV005');
        summary.secretaryLogin = true;
        tracker.uiFindings.push(...(await auditPageUI(page, 'Thư ký - Dashboard')));

        console.log('=== Step 2: Navigate to /lecturer/outline-evaluations ===');
        await navigateViaSidebarOrUrl(page, /Thẩm định đề cương/i, '/lecturer/outline-evaluations');
        summary.outlineEvaluationsVisited = true;
        await page.waitForTimeout(1000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Thư ký - /lecturer/outline-evaluations')));

        await ensureCouncilSelected(page, 'Hội đồng Đề cương 1 - CNTT');

        const pageText = await page.locator('#view-outline-evaluations').innerText();
        console.log('=== #view-outline-evaluations text ===\n', pageText.slice(0, 1200));

        // Locate Tạ Gia Bảo (2224802010927) row
        const studentRow = page.locator('#view-outline-evaluations tbody tr', { hasText: '2224802010927' }).first();
        await studentRow.waitFor({ state: 'visible', timeout: 10000 });

        summary.secretaryControls = await collectVisibleButtons(page.locator('#view-outline-evaluations'));
        summary.secretaryRowControls = await collectVisibleButtons(studentRow);
        console.log('Thư ký page buttons:', summary.secretaryControls);
        console.log('Thư ký row buttons:', summary.secretaryRowControls);

        const currentRowStatus = (await studentRow.locator('td').nth(5).innerText()).trim();
        console.log('Current Tạ Gia Bảo status before review:', currentRowStatus);

        if (!currentRowStatus.includes('Đã đạt') && !currentRowStatus.includes('Đạt đề cương')) {
            const reviewBtn = studentRow.getByRole('button', { name: /Thẩm định đề cương|Duyệt bản nộp lại/i }).first();
            if (await reviewBtn.isVisible().catch(() => false)) {
                console.log('=== Step 3: Thư ký opens Thẩm định đề cương modal & approves ĐẠT ===');
                await reviewBtn.click();

                const modal = page.locator('[role="dialog"]:visible').last();
                await modal.waitFor({ state: 'visible', timeout: 5000 });
                tracker.uiFindings.push(...(await auditPageUI(page, 'Thư ký - OutlineReviewModal')));

                // Select ĐẠT — Thông qua Đề cương
                const passRadio = modal.locator('label.ant-radio-wrapper', { hasText: /ĐẠT — Thông qua Đề cương/i }).first();
                await passRadio.click();
                await page.waitForTimeout(200);

                // Fill comment
                const commentInput = modal.locator('textarea').first();
                await commentInput.fill(COMMENT_TEXT);
                await page.waitForTimeout(200);

                // Click Xác nhận duyệt Đạt -> Popconfirm Đồng ý
                const confirmBtn = modal.getByRole('button', { name: /Xác nhận duyệt Đạt/i }).first();
                await confirmBtn.click();

                const popOk = page.locator('.ant-popover:visible button', { hasText: /Đồng ý/i }).first();
                await popOk.waitFor({ state: 'visible', timeout: 5000 });
                await popOk.click();

                // Wait briefly to see if modal closes (success) or stays open (403 ONLY_CHAIRMAN_CAN_APPROVE_OUTLINE)
                try {
                    await modal.waitFor({ state: 'hidden', timeout: 4000 });
                    await page.waitForTimeout(1000);
                    summary.secretaryGradedPass = true;
                } catch {
                    summary.secretaryGradedPass = false;
                    const errText = (await page.locator('.ant-message-notice, .ant-alert-error').allInnerTexts()).join(' | ').trim();
                    summary.notes.push(
                        `[UX/PERMISSION] Thư ký sees "Thẩm định đề cương" button and can submit OutlineReviewModal, but backend rejects with 403 ONLY_CHAIRMAN_CAN_APPROVE_OUTLINE (${errText || 'modal remained open'}).`
                    );
                    const cancelBtn = modal.getByRole('button', { name: /Hủy|Đóng/i }).first();
                    if (await cancelBtn.isVisible().catch(() => false)) {
                        await cancelBtn.click();
                    } else {
                        await page.keyboard.press('Escape');
                    }
                    await modal.waitFor({ state: 'hidden', timeout: 5000 });
                }
            } else {
                summary.notes.push('Thư ký does NOT have a grading/review button on Tạ Gia Bảo row.');
            }
        } else {
            summary.secretaryGradedPass = true;
            summary.notes.push('Tạ Gia Bảo was already Đã đạt / Đạt đề cương.');
        }

        const afterSecretaryStatus = (await studentRow.locator('td').nth(5).innerText()).trim();
        console.log('Tạ Gia Bảo status after Thư ký action:', afterSecretaryStatus);

        summary.notes.push(
            'Note: /lecturer/outline-evaluations (OutlineReviewPage + OutlineReviewModal) directly transitions BM01_SUBMITTED -> BM01_PASSED on Thư ký/Chủ tịch approval; there is no PENDING_CHAIR / Công bố kết quả batch step on this route (that batch workflow is on /lecturer/grading which redirects outline-only lecturers to /lecturer/dashboard).'
        );

        console.log('=== Step 4: Logout Thư ký ===');
        await logoutViaUI(page);
        summary.secretaryLoggedOut = true;

        // ============================================================
        // PART 2: Chủ tịch HĐ (hahm@tdmu.edu.vn / GV003)
        // ============================================================
        console.log('=== Step 5: Login as Chủ tịch HĐ (hahm@tdmu.edu.vn) ===');
        await loginViaUI(page, 'hahm@tdmu.edu.vn', 'GV003');
        summary.chairLogin = true;
        tracker.uiFindings.push(...(await auditPageUI(page, 'Chủ tịch - Dashboard')));

        console.log('=== Step 6: Navigate to /lecturer/outline-evaluations & verify ===');
        await navigateViaSidebarOrUrl(page, /Thẩm định đề cương/i, '/lecturer/outline-evaluations');
        await page.waitForTimeout(1000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Chủ tịch - /lecturer/outline-evaluations')));

        await ensureCouncilSelected(page, 'Hội đồng Đề cương 1 - CNTT');

        const chairRow = page.locator('#view-outline-evaluations tbody tr', { hasText: '2224802010927' }).first();
        await chairRow.waitFor({ state: 'visible', timeout: 10000 });
        summary.chairControls = await collectVisibleButtons(page.locator('#view-outline-evaluations'));
        summary.chairRowControls = await collectVisibleButtons(chairRow);
        console.log('Chủ tịch page buttons:', summary.chairControls);
        console.log('Chủ tịch row buttons:', summary.chairRowControls);

        let chairRowStatus = (await chairRow.locator('td').nth(5).innerText()).trim();
        console.log('Chủ tịch sees Tạ Gia Bảo status before action:', chairRowStatus);

        if (!chairRowStatus.includes('Đã đạt') && !chairRowStatus.includes('Đạt đề cương')) {
            const chairReviewBtn = chairRow.getByRole('button', { name: /Thẩm định đề cương|Duyệt bản nộp lại/i }).first();
            if (await chairReviewBtn.isVisible().catch(() => false)) {
                console.log('=== Step 6b: Chủ tịch opens Thẩm định đề cương modal & approves ĐẠT ===');
                await chairReviewBtn.click();

                const modal = page.locator('[role="dialog"]:visible').last();
                await modal.waitFor({ state: 'visible', timeout: 5000 });
                tracker.uiFindings.push(...(await auditPageUI(page, 'Chủ tịch - OutlineReviewModal')));

                const passRadio = modal.locator('label.ant-radio-wrapper', { hasText: /ĐẠT — Thông qua Đề cương/i }).first();
                await passRadio.click();
                await page.waitForTimeout(200);

                const commentInput = modal.locator('textarea').first();
                await commentInput.fill(COMMENT_TEXT);
                await page.waitForTimeout(200);

                const confirmBtn = modal.getByRole('button', { name: /Xác nhận duyệt Đạt/i }).first();
                await confirmBtn.click();

                const popOk = page.locator('.ant-popover:visible button', { hasText: /Đồng ý/i }).first();
                await popOk.waitFor({ state: 'visible', timeout: 5000 });
                await popOk.click();

                await modal.waitFor({ state: 'hidden', timeout: 15000 });
                await page.waitForTimeout(1200);
                summary.chairGradedPass = true;
                chairRowStatus = (await chairRow.locator('td').nth(5).innerText()).trim();
            }
        }

        summary.finalUiStatus = chairRowStatus;
        console.log('Chủ tịch sees Tạ Gia Bảo final status:', summary.finalUiStatus);

        // Verify if there is any "Công bố kết quả" button on /lecturer/outline-evaluations
        const publishBtnVisible = await page.getByRole('button', { name: /Công bố kết quả/i }).isVisible().catch(() => false);
        if (publishBtnVisible) {
            await page.getByRole('button', { name: /Công bố kết quả/i }).click();
            summary.chairPublishedResults = true;
        } else {
            summary.chairPublishedResults = false;
        }
    } catch (err) {
        summary.notes.push(`ERROR: ${err.message}`);
        console.error('Phase 2 Council Outline failed:', err);
        throw err;
    } finally {
        recordPhaseReport({
            phase: 'Phase 2 - Step 3: Outline Council Evaluation',
            roleName: tracker.roleName,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });
        await browser.close();
    }
}

runPhase2CouncilOutline()
    .then(() => {
        console.log('Phase 2 - Step 3 completed.');
        process.exit(0);
    })
    .catch(() => {
        process.exit(1);
    });

const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const TOPIC_TITLE =
    'Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI cho Viện Công nghệ Số';
const TOPIC_DESCRIPTION =
    'Thiết kế và xây dựng hệ thống quản lý quy trình ĐATN từ đăng ký đề tài, BM01-BM04, hội đồng bảo vệ đến lưu chiểu tài liệu và hỗ trợ AI đối soát.';

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Advisor (GV024 - Võ Quốc Lương)',
        phase: 'Phase 1 - Step 1: Advisor Propose Topic',
    });

    const summary = {
        topicCreated: false,
        topicStatus: null,
        selectedSemesterText: null,
        notes: [],
    };

    page.on('response', (res) => {
        if (res.url().includes('/auth/login')) {
            console.log('AUTH LOGIN RESPONSE:', res.status(), res.url());
        }
    });

    try {
        // 1. Login via UI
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
                const bodySnippet = (await page.locator('body').innerText().catch(() => '')).slice(0, 400);
                throw new Error(`Login stayed on /: ${bodySnippet}`);
            } else {
                summary.notes.push(`loginViaUI waitForURL timed out but SPA already navigated to ${currentUrl}`);
            }
        }
        tracker.uiFindings.push(...(await auditPageUI(page, 'AfterLogin')));

        // 2. Navigate to Lecturer Topics page via sidebar or URL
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
        await page.waitForTimeout(1000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerTopicsPage')));

        // 3. Ensure active/selected semester filter on page is Học kỳ 2 - 2027-2028
        const filterSemesterSelect = page.locator('#view-topics .ant-select').first();
        if (await filterSemesterSelect.isVisible().catch(() => false)) {
            await filterSemesterSelect.click();
            await page.waitForTimeout(300);
            const hk2Option = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                .first();
            if (await hk2Option.isVisible().catch(() => false)) {
                summary.selectedSemesterText = (await hk2Option.innerText()).trim();
                await hk2Option.click();
                await page.waitForTimeout(600);
            } else {
                // Close dropdown if already selected or not found
                await page.keyboard.press('Escape');
                summary.notes.push('Could not find HK2 2027-2028 in page filter dropdown; kept current selection.');
            }
        }

        // 4. Open "Đề xuất Đề tài mới" modal
        const proposeBtn = page.getByRole('button', { name: /Đề xuất Đề tài mới/i }).first();
        await proposeBtn.waitFor({ state: 'visible', timeout: 10000 });
        await proposeBtn.click();

        const modalBox = page.locator('.modal-box').first();
        await modalBox.waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(400);

        // Select semester ID 3 (or matching HK2 / 2027-2028) inside modal
        const modalSemesterSelect = modalBox.locator('select').first();
        const optionInfo = await modalSemesterSelect.evaluate((sel) => {
            const opts = Array.from(sel.options).map((o) => ({
                value: o.value,
                text: o.text.trim(),
            }));
            const match =
                opts.find((o) => o.value === '3') ||
                opts.find((o) => /2027-2028/i.test(o.text) && /(HK2|Học kỳ 2)/i.test(o.text)) ||
                opts.find((o) => /2027-2028/i.test(o.text));
            return { opts, match };
        });

        if (optionInfo.match) {
            await modalSemesterSelect.selectOption(optionInfo.match.value);
            summary.selectedSemesterText = optionInfo.match.text;
        } else {
            summary.notes.push(`Modal semester options: ${JSON.stringify(optionInfo.opts)}`);
        }

        // Fill Title & Description
        await page.locator('#lecturer-topic-title-input').fill(TOPIC_TITLE);
        await modalBox.locator('textarea').first().fill(TOPIC_DESCRIPTION);

        // Audit modal UI
        tracker.uiFindings.push(...(await auditPageUI(page, 'ProposeTopicModal')));

        // Submit
        const saveBtn = modalBox.locator('button.btn-primary', { hasText: /Lưu đề tài/i }).first();
        await saveBtn.click();

        // Wait for modal to close
        await modalBox.waitFor({ state: 'hidden', timeout: 15000 });
        await page.waitForTimeout(1200);

        // 5. Verify topic appears in table & read its status
        // Switch tab to "Tất cả" just in case
        const allTab = page.locator('#view-topics').getByText(/Tất cả/i).first();
        if (await allTab.isVisible().catch(() => false)) {
            await allTab.click().catch(() => {});
            await page.waitForTimeout(400);
        }

        // Search for the topic title in the search input to isolate the row
        const searchInput = page.locator('#view-topics input[placeholder*="Tìm tên đề tài"]').first();
        if (await searchInput.isVisible().catch(() => false)) {
            await searchInput.fill('tích hợp AI cho Viện Công nghệ Số');
            await page.waitForTimeout(600);
        }

        const topicRow = page.locator('#view-topics tr, #view-topics .ant-table-row').filter({
            hasText: TOPIC_TITLE,
        }).first();

        if (await topicRow.isVisible().catch(() => false)) {
            summary.topicCreated = true;
            const rowText = (await topicRow.innerText()).replace(/\s+/g, ' ').trim();
            summary.notes.push(`Row text: ${rowText}`);
            // Extract status tag text
            const tags = await topicRow.locator('.ant-tag, .badge, span').allInnerTexts();
            const statusMatch = tags.find((t) =>
                /(Chờ duyệt|Đã duyệt|Đang tuyển|Từ chối|PENDING|APPROVED|OPEN|REJECTED)/i.test(t)
            );
            summary.topicStatus = statusMatch ? statusMatch.trim() : rowText;
        } else {
            // Fallback: check page body text
            const bodyText = await page.locator('#view-topics').innerText();
            if (bodyText.includes(TOPIC_TITLE)) {
                summary.topicCreated = true;
                summary.topicStatus = 'Visible in view-topics (status tag not isolated)';
            } else {
                tracker.uiFindings.push('[BLOCKER/API] Created topic did not appear in #view-topics after saving.');
            }
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerTopicsAfterCreate')));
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

    console.log('=== PHASE 1 STEP 1 SUMMARY ===');
    console.log(JSON.stringify({ summary, tracker }, null, 2));
}

main();

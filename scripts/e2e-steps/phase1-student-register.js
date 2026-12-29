const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const TOPIC_TITLE =
    'Xây dựng Hệ thống Quản lý Đồ án và Khóa luận Tốt nghiệp tích hợp AI cho Viện Công nghệ Số';
const ADVISOR_NAME = 'Võ Quốc Lương';
const REGISTER_NOTE = 'Em xin phép thầy cho em đăng ký đề tài này.';

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Student (2224802010927 - Tạ Gia Bảo)',
        phase: 'Phase 1 - Step 2: Student Register Topic',
    });

    const summary = {
        registrationSubmitted: false,
        resultingStatus: null,
        selectedSemesterText: null,
        topicFound: false,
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
                summary.notes.push('loginViaUI helper fallback: clicking modal submit directly.');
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

        // 2. Navigate to Student Topics page via sidebar or URL
        const sidebarTopicLink = page
            .locator('a[href="/student/topics"], .ant-menu-item:has-text("Đề tài"), nav a:has-text("Đề tài")')
            .first();
        if (await sidebarTopicLink.isVisible().catch(() => false)) {
            await sidebarTopicLink.click();
            await page.waitForURL('**/student/topics*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/student/topics`, { waitUntil: 'domcontentloaded' });
        }

        const searchInput = page.locator('.catalog-search-group input').first();
        await searchInput.waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(1000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentTopicsPage')));

        // 3. Select Học kỳ 2 - 2027-2028 (DATN-HK2-2027-2028)
        const semesterSelect = page.locator('select[title="Học kỳ"]').first();
        if (await semesterSelect.isVisible().catch(() => false)) {
            const optionInfo = await semesterSelect.evaluate((sel) => {
                const opts = Array.from(sel.options).map((o) => ({
                    value: o.value,
                    text: o.text.trim(),
                }));
                const match =
                    opts.find((o) => /2027-2028/i.test(o.text) && /(HK2|Học kỳ 2)/i.test(o.text)) ||
                    opts.find((o) => /DATN-HK2-2027-2028/i.test(o.text)) ||
                    opts.find((o) => /2027-2028/i.test(o.text));
                return { opts, match };
            });

            if (optionInfo.match) {
                await semesterSelect.selectOption(optionInfo.match.value);
                summary.selectedSemesterText = optionInfo.match.text;
                await page.waitForTimeout(800);
            } else {
                summary.notes.push(`Semester options available: ${JSON.stringify(optionInfo.opts)}`);
            }
        }

        // 4. Search for the topic by title
        await searchInput.fill('tích hợp AI cho Viện Công nghệ Số');
        await page.waitForTimeout(800);

        const topicCard = page
            .locator('.topic-card')
            .filter({ hasText: TOPIC_TITLE })
            .filter({ hasText: ADVISOR_NAME })
            .first();

        if (!(await topicCard.isVisible().catch(() => false))) {
            const bodySnippet = (await page.locator('body').innerText().catch(() => '')).slice(0, 600);
            tracker.uiFindings.push(`[BLOCKER/API] Topic "${TOPIC_TITLE}" by ${ADVISOR_NAME} not found on StudentTopicsPage.`);
            summary.notes.push(`Body snippet: ${bodySnippet}`);
        } else {
            summary.topicFound = true;

            // Check if already registered
            const cancelBtn = topicCard.getByRole('button', { name: /Hủy đăng ký/i }).first();
            const registerBtn = topicCard.getByRole('button', { name: /Đăng ký/i }).first();

            if (await cancelBtn.isVisible().catch(() => false)) {
                summary.registrationSubmitted = true;
                summary.notes.push('Topic was already registered with Hủy đăng ký button visible.');
            } else if (await registerBtn.isVisible().catch(() => false)) {
                await registerBtn.click();

                const confirmModal = page.locator('.ant-modal').filter({ hasText: /Xác nhận Đăng ký Đề tài/i }).first();
                await confirmModal.waitFor({ state: 'visible', timeout: 10000 });
                await page.waitForTimeout(300);

                const noteArea = confirmModal.locator('textarea').first();
                if (await noteArea.isVisible().catch(() => false)) {
                    await noteArea.fill(REGISTER_NOTE);
                }

                tracker.uiFindings.push(...(await auditPageUI(page, 'ConfirmRegisterModal')));

                const okBtn = confirmModal.getByRole('button', { name: /Xác nhận đăng ký/i }).first();
                await okBtn.click();

                await confirmModal.waitFor({ state: 'hidden', timeout: 15000 });
                await page.waitForTimeout(1200);
                summary.registrationSubmitted = true;
            } else {
                const cardText = (await topicCard.innerText()).replace(/\s+/g, ' ').trim();
                tracker.uiFindings.push(`[BLOCKER/API] Register button not available on topic card: ${cardText}`);
            }

            // 5. Verify registration status appears as "Chờ duyệt" (PENDING)
            const pageText = await page.locator('main, .content-area, body').first().innerText();
            const hasChoDuyet = /Chờ duyệt/i.test(pageText);
            const hasDeTaiCuaBan = await topicCard.getByText(/Đề tài của bạn/i).isVisible().catch(() => false);
            const hasCancelBtnAfter = await topicCard.getByRole('button', { name: /Hủy đăng ký/i }).isVisible().catch(() => false);

            if (hasChoDuyet) {
                summary.resultingStatus = 'Chờ duyệt (PENDING)';
            } else if (hasDeTaiCuaBan && hasCancelBtnAfter) {
                summary.resultingStatus = 'Đề tài của bạn (Hủy đăng ký visible, Chờ duyệt not explicitly matched in text)';
            } else {
                summary.resultingStatus = 'Unknown';
                tracker.uiFindings.push('[BLOCKER/API] Could not verify "Chờ duyệt" status after registration.');
            }
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentTopicsAfterRegister')));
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

    console.log('=== PHASE 1 STEP 2 SUMMARY ===');
    console.log(JSON.stringify({ summary, tracker }, null, 2));
}

main();

const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

async function runPhase5AdminPublishDefense() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'QUAN_TRI_VIEN',
        phase: 'Phase 5 - Step 2c: Admin Publish Defense Eligible List & Council Schedule',
    });

    const summary = {
        login: false,
        semesterSelected: null,
        publishEligibleStatus: null,
        eligibleListPublished: false,
        council1Url: null,
        publishScheduleStatus: null,
        council1SchedulePublished: false,
        readyForRubricGrading: false,
        notes: [],
    };

    try {
        console.log('=== Step 1: Login as Admin ===');
        try {
            await loginViaUI(page, 'admin@tdmu.edu.vn', 'admin123');
        } catch {
            const dlg = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
            await dlg.waitFor({ state: 'visible', timeout: 5000 });
            await dlg.locator('input[type="email"]').fill('admin@tdmu.edu.vn');
            await dlg.locator('input[type="password"]').fill('admin123');
            await dlg.locator('button[type="submit"]').click();
            await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 15000 });
            await page.waitForTimeout(1000);
        }
        summary.login = true;

        console.log('=== Step 2: Navigate to /admin/defense-councils ===');
        await page.goto(`${BASE_URL}/admin/defense-councils`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1800);

        // Select Semester #3 (Học kỳ 2 - 2027-2028)
        const semesterSelect = page.locator('.ant-select', { has: page.locator('[aria-label="Chọn đợt đồ án"]') }).first();
        await semesterSelect.waitFor({ state: 'visible', timeout: 10000 });
        const currentSemText = (await semesterSelect.innerText()).trim();
        console.log('Current selected semester:', currentSemText);

        if (!currentSemText.includes('Học kỳ 2 - 2027-2028')) {
            await semesterSelect.click();
            await page.waitForTimeout(400);
            const dropdown = page.locator('.ant-select-dropdown:visible').last();
            await dropdown.waitFor({ state: 'visible', timeout: 5000 });
            const semOpt = dropdown.locator('.ant-select-item-option', { hasText: /Học kỳ 2 - 2027-2028/i }).first();
            await semOpt.waitFor({ state: 'visible', timeout: 5000 });
            await semOpt.click();
            await page.waitForTimeout(1500);
        }
        summary.semesterSelected = (await semesterSelect.innerText()).trim();
        console.log('Active semester:', summary.semesterSelected);

        tracker.uiFindings.push(...(await auditPageUI(page, 'Defense Councils Page (Before Publish Eligible)')));

        // Click "Công bố DS bảo vệ"
        const alreadyPublishedBtn = page.getByRole('button', { name: /Đã công bố DS đủ ĐK/i }).first();
        if (await alreadyPublishedBtn.isVisible().catch(() => false)) {
            console.log('Eligible defense list already published.');
            summary.eligibleListPublished = true;
            summary.notes.push('Eligible defense list was already published.');
        } else {
            const publishEligibleBtn = page.getByRole('button', { name: /Công bố DS bảo vệ/i }).first();
            await publishEligibleBtn.waitFor({ state: 'visible', timeout: 10000 });
            console.log('Clicking "Công bố DS bảo vệ"...');
            await publishEligibleBtn.click();

            const popconfirm = page.locator('.ant-popover:visible, .ant-popconfirm:visible').last();
            await popconfirm.waitFor({ state: 'visible', timeout: 5000 });

            const [eligibleRes] = await Promise.all([
                page.waitForResponse(
                    (res) => res.url().includes('/api/') && res.request().method() !== 'GET',
                    { timeout: 15000 }
                ),
                popconfirm.getByRole('button', { name: /^Công bố$/i }).click(),
            ]);
            summary.publishEligibleStatus = eligibleRes.status();
            console.log('Publish eligible response:', eligibleRes.status(), eligibleRes.url());
            await page.waitForTimeout(1200);

            summary.eligibleListPublished = await page.getByRole('button', { name: /Đã công bố DS đủ ĐK/i }).first().isVisible().catch(() => false);
        }
        console.log('Eligible defense list published:', summary.eligibleListPublished);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Defense Councils Page (After Publish Eligible)')));

        console.log('=== Step 3: Open Council 1 (/admin/defense-councils/3) ===');
        await page.goto(`${BASE_URL}/admin/defense-councils/3`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1800);
        summary.council1Url = page.url();

        tracker.uiFindings.push(...(await auditPageUI(page, 'Council 1 Detail Page (Before Publish Schedule)')));

        // If assignment is not confirmed yet, confirm it first
        const confirmAssignBtn = page.getByRole('button', { name: /Xác nhận phân công/i }).first();
        if (await confirmAssignBtn.isVisible().catch(() => false)) {
            console.log('Assignment not confirmed yet; clicking "Xác nhận phân công" first...');
            await Promise.all([
                page.waitForResponse(
                    (res) => res.url().includes('/api/') && res.request().method() !== 'GET',
                    { timeout: 15000 }
                ),
                confirmAssignBtn.click(),
            ]);
            await page.waitForTimeout(1200);
            summary.notes.push('Confirmed council assignment before publishing schedule.');
        }

        // Click "Công bố lịch bảo vệ"
        const publishScheduleBtn = page.getByRole('button', { name: /Công bố lịch bảo vệ/i }).first();
        if (await publishScheduleBtn.isVisible().catch(() => false)) {
            console.log('Clicking "Công bố lịch bảo vệ"...');
            const [scheduleRes] = await Promise.all([
                page.waitForResponse(
                    (res) => res.url().includes('/api/') && res.request().method() !== 'GET',
                    { timeout: 15000 }
                ),
                publishScheduleBtn.click(),
            ]);
            summary.publishScheduleStatus = scheduleRes.status();
            console.log('Publish schedule response:', scheduleRes.status(), scheduleRes.url());
            await page.waitForTimeout(1500);
        } else {
            summary.notes.push('"Công bố lịch bảo vệ" button was not visible (possibly already published).');
        }

        const publishBtnStillVisible = await publishScheduleBtn.isVisible().catch(() => false);
        const bodyText = await page.locator('body').innerText();
        const hasPublishedBadge = /Lịch bảo vệ đã công bố|Đã công bố lịch/i.test(bodyText);
        const hasStudent = bodyText.includes('Tạ Gia Bảo') || bodyText.includes('2224802010927');

        summary.council1SchedulePublished = !publishBtnStillVisible && (hasPublishedBadge || summary.publishScheduleStatus === 200);
        summary.readyForRubricGrading = summary.eligibleListPublished && summary.council1SchedulePublished && hasStudent;

        tracker.uiFindings.push(...(await auditPageUI(page, 'Council 1 Detail Page (After Publish Schedule)')));

        console.log('=== SUMMARY ===');
        console.log(JSON.stringify(summary, null, 2));
        console.log('Console errors:', tracker.consoleErrors.length);
        console.log('Page errors:', tracker.pageErrors.length);
        console.log('HTTP errors:', tracker.httpErrors.length);
        console.log('UI findings:', tracker.uiFindings.length);
    } catch (err) {
        console.error('Phase 5 Admin Publish Defense failed:', err);
        summary.notes.push(`ERROR: ${err.message}`);
        throw err;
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
}

runPhase5AdminPublishDefense().catch((err) => {
    console.error(err);
    process.exit(1);
});

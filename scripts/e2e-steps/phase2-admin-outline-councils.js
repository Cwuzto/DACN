const path = require('path');
const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

async function selectAntdDropdownOption(page, selectContainer, searchText, matchRegex) {
    await selectContainer.click();
    await page.waitForTimeout(300);

    const searchInput = selectContainer.locator('input').first();
    if (await searchInput.isVisible().catch(() => false)) {
        await searchInput.fill(searchText);
        await page.waitForTimeout(400);
    }

    const dropdown = page.locator('.ant-select-dropdown:visible').last();
    await dropdown.waitFor({ state: 'visible', timeout: 5000 });
    const option = dropdown.locator('.ant-select-item-option', { hasText: matchRegex }).first();
    await option.waitFor({ state: 'visible', timeout: 5000 });
    await option.click();
    await page.waitForTimeout(300);
}

async function createOutlineCouncil(page, { name, location, dateStr }) {
    const createBtn = page.getByRole('button', { name: /Lập Hội đồng/i }).first();
    await createBtn.waitFor({ state: 'visible', timeout: 10000 });
    await createBtn.click();

    const modal = page.locator('[role="dialog"]:visible').last();
    await modal.waitFor({ state: 'visible', timeout: 5000 });

    await modal.locator('#name').fill(name);
    await modal.locator('#location').fill(location);

    const dateInput = modal.locator('#defenseDate');
    await dateInput.click({ force: true });
    await dateInput.fill(dateStr);
    await dateInput.press('Enter');
    await page.waitForTimeout(250);

    const okBtn = modal.locator('.ant-modal-footer button.ant-btn-primary').first();
    await okBtn.click();

    await modal.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(800);
}

async function assignCouncilMembers(page, councilName, { chairman, secretary, reviewer }) {
    const card = page.locator('.council-card', { hasText: councilName }).first();
    await card.waitFor({ state: 'visible', timeout: 10000 });

    const memberBtn = card.getByRole('button', { name: /Đổi thành viên HĐ/i });
    await memberBtn.click();

    const modal = page.locator('[role="dialog"]:visible').last();
    await modal.waitFor({ state: 'visible', timeout: 5000 });

    const chairmanSelect = modal.locator('.ant-form-item', { hasText: 'Chủ tịch HĐ' }).locator('.ant-select');
    await selectAntdDropdownOption(page, chairmanSelect, chairman.search, chairman.match);

    const secretarySelect = modal.locator('.ant-form-item', { hasText: 'Thư ký HĐ' }).locator('.ant-select');
    await selectAntdDropdownOption(page, secretarySelect, secretary.search, secretary.match);

    const reviewerSelect = modal.locator('.ant-form-item', { hasText: 'Phản biện HĐ' }).locator('.ant-select');
    await selectAntdDropdownOption(page, reviewerSelect, reviewer.search, reviewer.match);

    const okBtn = modal.locator('.ant-modal-footer button.ant-btn-primary').first();
    await okBtn.click();

    await modal.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(800);
}

async function assignStudentToCouncil(page, councilName, studentSearch, studentMatch) {
    const card = page.locator('.council-card', { hasText: councilName }).first();
    await card.waitFor({ state: 'visible', timeout: 10000 });

    const assignBtn = card.getByRole('button', { name: /Gán Sinh viên/i });
    await assignBtn.waitFor({ state: 'visible', timeout: 5000 });
    await assignBtn.click();

    const modal = page.locator('[role="dialog"]:visible').last();
    await modal.waitFor({ state: 'visible', timeout: 5000 });

    const selectBox = modal.locator('.ant-select').first();
    await selectBox.waitFor({ state: 'visible', timeout: 5000 });
    await selectBox.click();
    await page.waitForTimeout(500);

    const dropdown = modal.locator('.ant-select-dropdown:visible').last();
    await dropdown.waitFor({ state: 'visible', timeout: 5000 });
    const optionCount = await dropdown.locator('.ant-select-item-option').count();
    console.log(`Unassigned student dropdown options count: ${optionCount}`);
    const option = dropdown.locator('.ant-select-item-option', { hasText: studentMatch }).first();
    await option.waitFor({ state: 'visible', timeout: 5000 });
    await option.click();
    await page.waitForTimeout(300);

    // Close dropdown if still open before clicking OK
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    const okBtn = modal.locator('.ant-modal-footer button.ant-btn-primary').first();
    await okBtn.click();

    await modal.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(1000);
}

async function runPhase2AdminOutlineCouncils() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'QUAN_TRI_VIEN',
        phase: 'Phase 2 - Step 2: Admin Create Outline Councils',
    });

    const summary = {
        login: false,
        semesterSelected: null,
        council1Created: false,
        council1MembersAssigned: false,
        taGiaBaoAssigned: false,
        council2Created: false,
        council2MembersAssigned: false,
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

        console.log('=== Step 2: Navigate to /admin/outline-councils ===');
        await page.goto(`${BASE_URL}/admin/outline-councils`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2000);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Outline Councils Page (Initial)')));

        // Select Semester #3: Học kỳ 2 - 2027-2028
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

        // Step 3a: Create Council 1
        const c1Name = 'Hội đồng Đề cương 1 - CNTT';
        console.log(`=== Step 3a: Create ${c1Name} ===`);
        if (await page.locator('.council-card', { hasText: c1Name }).count() === 0) {
            await createOutlineCouncil(page, {
                name: c1Name,
                location: 'P.301, Tòa C',
                dateStr: '20/05/2028',
            });
        } else {
            summary.notes.push(`${c1Name} already existed before run`);
        }
        summary.council1Created = (await page.locator('.council-card', { hasText: c1Name }).count()) > 0;

        // Assign 3 members to Council 1
        console.log(`=== Step 3b: Assign 3 members to ${c1Name} ===`);
        await assignCouncilMembers(page, c1Name, {
            chairman: { search: 'Hoàng Mạnh Hà', match: /Hoàng Mạnh Hà/i },
            secretary: { search: 'Lê Minh Tiến', match: /Lê Minh Tiến/i },
            reviewer: { search: 'Nguyễn Danh Minh Trí', match: /Nguyễn Danh Minh Trí/i },
        });
        const c1CardText = await page.locator('.council-card', { hasText: c1Name }).first().innerText();
        summary.council1MembersAssigned = c1CardText.includes('3 Giảng viên');
        console.log('Council 1 members assigned:', summary.council1MembersAssigned);

        // Assign student Tạ Gia Bảo to Council 1
        console.log(`=== Step 3c: Assign Tạ Gia Bảo (2224802010927) to ${c1Name} ===`);
        await assignStudentToCouncil(page, c1Name, '2224802010927', /Tạ Gia Bảo|2224802010927/i);

        // Verify assignment in card / detail
        const c1CardAfter = await page.locator('.council-card', { hasText: c1Name }).first().innerText();
        console.log('Council 1 card text after assign:', c1CardAfter.replace(/\s+/g, ' ').slice(0, 300));
        summary.taGiaBaoAssigned = /1\s*\/\s*\d+\s*SV/i.test(c1CardAfter) || c1CardAfter.includes('Tạ Gia Bảo');

        // Step 4: Create Council 2
        const c2Name = 'Hội đồng Đề cương 2 - HTTT';
        console.log(`=== Step 4a: Create ${c2Name} ===`);
        if (await page.locator('.council-card', { hasText: c2Name }).count() === 0) {
            await createOutlineCouncil(page, {
                name: c2Name,
                location: 'P.302, Tòa C',
                dateStr: '21/05/2028',
            });
        } else {
            summary.notes.push(`${c2Name} already existed before run`);
        }
        summary.council2Created = (await page.locator('.council-card', { hasText: c2Name }).count()) > 0;

        // Assign 3 members to Council 2
        console.log(`=== Step 4b: Assign 3 members to ${c2Name} ===`);
        await assignCouncilMembers(page, c2Name, {
            chairman: { search: 'Dương Thị Kim Chi', match: /Dương Thị Kim Chi/i },
            secretary: { search: 'Nguyễn Cao Hoài Phương', match: /Nguyễn Cao Hoài Phương/i },
            reviewer: { search: 'Nguyễn Kim Duy', match: /Nguyễn Kim Duy/i },
        });
        const c2CardText = await page.locator('.council-card', { hasText: c2Name }).first().innerText();
        summary.council2MembersAssigned = c2CardText.includes('3 Giảng viên');
        console.log('Council 2 members assigned:', summary.council2MembersAssigned);

        tracker.uiFindings.push(...(await auditPageUI(page, 'Outline Councils Page (After Setup)')));

        console.log('=== SUMMARY ===');
        console.log(JSON.stringify(summary, null, 2));
        console.log('Console errors:', tracker.consoleErrors.length);
        console.log('Page errors:', tracker.pageErrors.length);
        console.log('HTTP errors:', tracker.httpErrors.length);
        console.log('UI findings:', tracker.uiFindings.length);
    } catch (err) {
        console.error('Phase 2 Admin Outline Councils failed:', err);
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

runPhase2AdminOutlineCouncils().catch((err) => {
    console.error(err);
    process.exit(1);
});

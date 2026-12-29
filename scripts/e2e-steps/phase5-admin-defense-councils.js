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

async function createDefenseCouncil(page, { name, location, dateStr }) {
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

    // Wait for QueryPanel spinner inside modal to finish loading unassigned registrations
    const spinner = modal.locator('.ant-spin-spinning');
    if (await spinner.isVisible().catch(() => false)) {
        await spinner.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
    }
    await page.waitForTimeout(500);

    const selectBox = modal.locator('.ant-select').first();
    await selectBox.waitFor({ state: 'visible', timeout: 5000 });
    await selectBox.click();
    await page.waitForTimeout(600);

    const dropdown = modal.locator('.ant-select-dropdown:visible').last();
    await dropdown.waitFor({ state: 'visible', timeout: 5000 });
    const optionCount = await dropdown.locator('.ant-select-item-option').count();
    console.log(`Unassigned student dropdown options count (before search): ${optionCount}`);

    if (optionCount === 0) {
        const searchInput = selectBox.locator('input').first();
        if (await searchInput.isVisible().catch(() => false)) {
            await searchInput.fill(studentSearch);
            await page.waitForTimeout(400);
        }
    }

    const option = dropdown.locator('.ant-select-item-option', { hasText: studentMatch }).first();
    await option.waitFor({ state: 'visible', timeout: 5000 });
    await option.click();
    await page.waitForTimeout(300);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);

    const okBtn = modal.locator('.ant-modal-footer button.ant-btn-primary').first();
    await okBtn.click();

    await modal.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(1000);
}

async function runPhase5AdminDefenseCouncils() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'QUAN_TRI_VIEN',
        phase: 'Phase 5 - Step 2: Admin Create Defense Councils & Confirm Assignments',
    });

    const summary = {
        login: false,
        semesterSelected: null,
        eligibleListPublished: false,
        council1Created: false,
        council1MembersAssigned: false,
        taGiaBaoAssigned: false,
        council2Created: false,
        council2MembersAssigned: false,
        council1AssignmentConfirmed: false,
        council1SchedulePublished: false,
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

        console.log('=== Step 1b: Ensure Rubric 10.0 is locked for Học kỳ 2 - 2027-2028 ===');
        await page.goto(`${BASE_URL}/admin/rubric-management`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(2000);
        const lockBtn = page.getByRole('button', { name: /Khóa Rubric đợt bảo vệ|Khóa cho học kỳ|Kích hoạt & Khóa/i }).first();
        const lockBtnVisible = await lockBtn.isVisible().catch(() => false);
        console.log('Rubric lock button visible:', lockBtnVisible);
        if (lockBtnVisible) {
            await lockBtn.click();
            const lockModal = page.locator('[role="dialog"]:visible').last();
            const modalOpened = await lockModal.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);
            console.log('Rubric lock modal opened:', modalOpened);
            if (modalOpened) {
                const semSel = lockModal.locator('.ant-select').first();
                await semSel.click();
                await page.waitForTimeout(400);
                const dd = page.locator('.ant-select-dropdown:visible').last();
                await dd.waitFor({ state: 'visible', timeout: 5000 });
                const semOpt = dd.locator('.ant-select-item-option', { hasText: /Học kỳ 2 - 2027-2028/i }).first();
                await semOpt.waitFor({ state: 'visible', timeout: 5000 });
                await semOpt.click();
                await page.waitForTimeout(300);
                await lockModal.getByRole('button', { name: /Xác nhận khóa Rubric/i }).click();
                await lockModal.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
                await page.waitForTimeout(1000);
                console.log('Rubric locked for Học kỳ 2 - 2027-2028');
            }
        }

        console.log('=== Step 2: Navigate to /admin/defense-councils ===');
        const sidebarLink = page.locator('aside, nav, .ant-menu').getByText(/Hội đồng bảo vệ/i).first();
        if (await sidebarLink.isVisible().catch(() => false)) {
            await sidebarLink.click();
            await page.waitForTimeout(1500);
        } else {
            await page.goto(`${BASE_URL}/admin/defense-councils`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(2000);
        }
        tracker.uiFindings.push(...(await auditPageUI(page, 'Defense Councils Page (Initial)')));

        console.log('=== Step 3: Select Semester #3 (Học kỳ 2 - 2027-2028) ===');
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

        // Publish eligible defense list if not yet published
        const publishEligibleBtn = page.getByRole('button', { name: /Công bố DS bảo vệ/i }).first();
        if (await publishEligibleBtn.isVisible().catch(() => false)) {
            console.log('=== Publishing Eligible Defense List ===');
            await publishEligibleBtn.click();
            const popconfirm = page.locator('.ant-popover:visible, .ant-popconfirm:visible').last();
            await popconfirm.waitFor({ state: 'visible', timeout: 5000 });
            await popconfirm.getByRole('button', { name: /Công bố/i }).click();
            await page.waitForTimeout(1500);
        }
        summary.eligibleListPublished = await page.getByText(/Đã công bố/i).first().isVisible().catch(() => false);
        console.log('Eligible defense list published:', summary.eligibleListPublished);

        // Step 4a: Create Council 1
        const c1Name = 'Hội đồng Bảo vệ 1 - CNTT';
        console.log(`=== Step 4a: Create ${c1Name} ===`);
        if ((await page.locator('.council-card', { hasText: c1Name }).count()) === 0) {
            await createDefenseCouncil(page, {
                name: c1Name,
                location: 'Phòng E201',
                dateStr: '22/12/2026',
            });
        } else {
            summary.notes.push(`${c1Name} already existed before run`);
        }
        summary.council1Created = (await page.locator('.council-card', { hasText: c1Name }).count()) > 0;

        // Assign 3 members to Council 1
        console.log(`=== Step 4b: Assign 3 members to ${c1Name} ===`);
        const c1CardBeforeMembers = await page.locator('.council-card', { hasText: c1Name }).first().innerText();
        if (!c1CardBeforeMembers.includes('3 Giảng viên')) {
            await assignCouncilMembers(page, c1Name, {
                chairman: { search: 'Hoàng Mạnh Hà', match: /Hoàng Mạnh Hà/i },
                secretary: { search: 'Lê Minh Tiến', match: /Lê Minh Tiến/i },
                reviewer: { search: 'Nguyễn Danh Minh Trí', match: /Nguyễn Danh Minh Trí/i },
            });
        } else {
            summary.notes.push(`${c1Name} already had 3 members`);
        }
        const c1CardText = await page.locator('.council-card', { hasText: c1Name }).first().innerText();
        summary.council1MembersAssigned = c1CardText.includes('3 Giảng viên');
        console.log('Council 1 members assigned:', summary.council1MembersAssigned);

        // Assign Tạ Gia Bảo to Council 1
        console.log(`=== Step 4c: Assign Tạ Gia Bảo (2224802010927) to ${c1Name} ===`);
        if (!c1CardText.includes('Tạ Gia Bảo') && !/1\s*\/\s*\d+\s*SV/i.test(c1CardText)) {
            await assignStudentToCouncil(page, c1Name, '2224802010927', /Tạ Gia Bảo|2224802010927/i);
        } else {
            summary.notes.push('Tạ Gia Bảo already assigned to Council 1');
        }
        const c1CardAfter = await page.locator('.council-card', { hasText: c1Name }).first().innerText();
        console.log('Council 1 card text after assign:', c1CardAfter.replace(/\s+/g, ' ').slice(0, 300));
        summary.taGiaBaoAssigned = /1\s*\/\s*\d+\s*SV/i.test(c1CardAfter) || c1CardAfter.includes('Tạ Gia Bảo');

        // Step 4d: Create Council 2
        const c2Name = 'Hội đồng Bảo vệ 2 - HTTT';
        console.log(`=== Step 4d: Create ${c2Name} ===`);
        if ((await page.locator('.council-card', { hasText: c2Name }).count()) === 0) {
            await createDefenseCouncil(page, {
                name: c2Name,
                location: 'Phòng E202',
                dateStr: '22/12/2026',
            });
        } else {
            summary.notes.push(`${c2Name} already existed before run`);
        }
        summary.council2Created = (await page.locator('.council-card', { hasText: c2Name }).count()) > 0;

        // Assign 3 members to Council 2
        console.log(`=== Step 4e: Assign 3 members to ${c2Name} ===`);
        const c2CardBeforeMembers = await page.locator('.council-card', { hasText: c2Name }).first().innerText();
        if (!c2CardBeforeMembers.includes('3 Giảng viên')) {
            await assignCouncilMembers(page, c2Name, {
                chairman: { search: 'Dương Thị Kim Chi', match: /Dương Thị Kim Chi/i },
                secretary: { search: 'Nguyễn Cao Hoài Phương', match: /Nguyễn Cao Hoài Phương/i },
                reviewer: { search: 'Nguyễn Kim Duy', match: /Nguyễn Kim Duy/i },
            });
        } else {
            summary.notes.push(`${c2Name} already had 3 members`);
        }
        const c2CardText = await page.locator('.council-card', { hasText: c2Name }).first().innerText();
        summary.council2MembersAssigned = c2CardText.includes('3 Giảng viên');
        console.log('Council 2 members assigned:', summary.council2MembersAssigned);

        tracker.uiFindings.push(...(await auditPageUI(page, 'Defense Councils Page (After Setup)')));

        // Step 5: Open Council 1 Detail Page & Confirm Assignment + Publish Defense Schedule
        console.log(`=== Step 5: Open ${c1Name} detail & Confirm Assignment + Publish Schedule ===`);
        const c1CardFinal = page.locator('.council-card', { hasText: c1Name }).first();
        await c1CardFinal.getByText(c1Name).first().click();
        await page.waitForURL(/\/admin\/defense-councils\/\d+/, { timeout: 10000 });
        await page.waitForTimeout(1500);

        tracker.uiFindings.push(...(await auditPageUI(page, 'Defense Council 1 Detail Page')));

        const confirmAssignBtn = page.getByRole('button', { name: /Xác nhận phân công/i }).first();
        if (await confirmAssignBtn.isVisible().catch(() => false)) {
            await confirmAssignBtn.click();
            await page.waitForTimeout(1500);
        }

        const publishScheduleBtn = page.getByRole('button', { name: /Công bố lịch bảo vệ/i }).first();
        if (await publishScheduleBtn.isVisible().catch(() => false)) {
            summary.council1AssignmentConfirmed = true;
            await publishScheduleBtn.click();
            await page.waitForTimeout(1500);
        } else {
            summary.council1AssignmentConfirmed = await page.getByText(/Phân công đã xác nhận/i).isVisible().catch(() => false);
        }

        summary.council1SchedulePublished = !(await publishScheduleBtn.isVisible().catch(() => false)) &&
            (await page.getByText(/Lịch bảo vệ đã công bố|Đã công bố lịch/i).isVisible().catch(() => false) ||
                summary.council1AssignmentConfirmed);

        // Verify Tạ Gia Bảo is visible in Council 1 detail table
        const pageBody = await page.locator('body').innerText();
        if (pageBody.includes('Tạ Gia Bảo') || pageBody.includes('2224802010927')) {
            summary.taGiaBaoAssigned = true;
        }

        console.log('=== SUMMARY ===');
        console.log(JSON.stringify(summary, null, 2));
        console.log('Console errors:', tracker.consoleErrors.length);
        console.log('Page errors:', tracker.pageErrors.length);
        console.log('HTTP errors:', tracker.httpErrors.length);
        console.log('UI findings:', tracker.uiFindings.length);
    } catch (err) {
        console.error('Phase 5 Admin Defense Councils failed:', err);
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

runPhase5AdminDefenseCouncils().catch((err) => {
    console.error(err);
    process.exit(1);
});

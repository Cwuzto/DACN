const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const CANDIDATE_DIRECTORS = [
    { email: 'luanhnt@tdmu.edu.vn', password: 'GV004', label: 'luanhnt' },
    { email: 'hongnt@tdmu.edu.vn', password: 'lecturer123', label: 'hongnt' },
];

async function loginDirectorUI(page, email, password, notes) {
    try {
        await loginViaUI(page, email, password);
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            notes.push(`loginViaUI fallback for ${email}: clicking modal submit directly.`);
            await authModal.locator('input[type="email"]').fill(email);
            await authModal.locator('input[type="password"]').fill(password);
            await authModal.locator('button[type="submit"]').click();
            await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 15000 });
            await page.waitForTimeout(1000);
        } else if (currentPath === '/') {
            throw loginErr;
        } else {
            notes.push(`loginViaUI waitForURL timed out for ${email}, SPA already navigated to ${currentUrl}`);
        }
    }
}

async function logoutViaUI(page, context) {
    const userMenuBtn = page
        .locator('header button, header .ant-dropdown-trigger, [aria-label*="tài khoản" i], [aria-label*="user" i]')
        .last();
    if (await userMenuBtn.isVisible().catch(() => false)) {
        await userMenuBtn.click();
        await page.waitForTimeout(400);
        const logoutItem = page
            .locator('.ant-dropdown-menu-item, [role="menuitem"]')
            .filter({ hasText: /Đăng xuất/i })
            .first();
        if (await logoutItem.isVisible().catch(() => false)) {
            await logoutItem.click();
            await page.waitForTimeout(1000);
            return;
        }
    }
    await context.clearCookies();
    await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
    });
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
}

async function navigateToRubricManagement(page, notes) {
    // Check mode switcher if present and switch to "Điều hành chương trình"
    const programModeBtn = page
        .locator('.ant-segmented-item, [role="radio"], button')
        .filter({ hasText: /Điều hành chương trình/i })
        .first();
    if (await programModeBtn.isVisible().catch(() => false)) {
        await programModeBtn.click();
        await page.waitForTimeout(800);
        notes.push('Switched to Điều hành chương trình mode.');
    }

    const rubricNav = page
        .locator('a[href="/admin/rubric-management"], .ant-menu-item:has-text("Quản lý Rubric"), .ant-menu-item:has-text("Barem chấm điểm"), .ant-menu-item:has-text("Rubric")')
        .first();
    if (await rubricNav.isVisible().catch(() => false)) {
        await rubricNav.click();
        await page.waitForURL('**/admin/rubric-management*', { timeout: 8000 }).catch(() => {});
    }
    if (!page.url().includes('/admin/rubric-management')) {
        await page.goto(`${BASE_URL}/admin/rubric-management`, { waitUntil: 'domcontentloaded' });
    }
    await page.waitForTimeout(1800);
    notes.push(`Navigated to ${page.url()}`);
}

async function run() {
    const { browser, context, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Director',
        phase: 'Phase 5 - Step 2b (Lock Rubric for Semester #3)',
    });

    const summary = {
        rubricLockedForSemester3: false,
        lockedByUser: null,
        selectedRubricText: null,
        selectedSemesterText: null,
        verificationText: null,
        notes: [],
        uiIssues: [],
    };

    try {
        let lockButtonReady = false;

        for (const cred of CANDIDATE_DIRECTORS) {
            summary.notes.push(`Trying login as ${cred.email}`);
            await loginDirectorUI(page, cred.email, cred.password, summary.notes);
            await navigateToRubricManagement(page, summary.notes);

            const uiIssues = await auditPageUI(page, `rubric-management-${cred.label}`);
            summary.uiIssues.push(...uiIssues);

            if (!page.url().includes('/admin/rubric-management')) {
                summary.notes.push(`${cred.email} redirected away from /admin/rubric-management to ${page.url()}`);
                await logoutViaUI(page, context);
                continue;
            }

            // Look for ACTIVE 10.0-point Rubric v1 in the version list/cards/tabs
            const rubricItem = page
                .locator('button, .ant-card, [role="tab"], .ant-list-item, div[class*="version" i], tr')
                .filter({ hasText: /v1|10\.0|ACTIVE|Đang hoạt động/i })
                .first();
            if (await rubricItem.isVisible().catch(() => false)) {
                summary.selectedRubricText = (await rubricItem.innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 120);
                await rubricItem.click().catch(() => {});
                await page.waitForTimeout(600);
            }

            const lockBtn = page
                .locator('button')
                .filter({ hasText: /Kích hoạt & Khóa|Khóa Rubric/i })
                .first();

            if (await lockBtn.isVisible().catch(() => false)) {
                lockButtonReady = true;
                summary.lockedByUser = cred.email;
                summary.notes.push(`Found lock button as ${cred.email}: "${(await lockBtn.innerText()).trim()}"`);
                await lockBtn.click();
                await page.waitForTimeout(600);
                break;
            } else {
                summary.notes.push(`${cred.email} does not see the Kích hoạt & Khóa button on /admin/rubric-management.`);
                await logoutViaUI(page, context);
            }
        }

        if (!lockButtonReady) {
            throw new Error('Neither candidate Director user had access to the Kích hoạt & Khóa button on /admin/rubric-management.');
        }

        // Wait for Lock Rubric modal
        const modal = page.locator('.ant-modal').filter({ hasText: /Kích hoạt & Khóa Rubric cho Học kỳ/i }).first();
        await modal.waitFor({ state: 'visible', timeout: 8000 });

        const modalSelect = modal.locator('.ant-select').first();
        await modalSelect.click();
        await page.waitForTimeout(400);

        const semOpt = page
            .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
            .filter({ hasText: /Học kỳ 2.*2027-2028|HK2.*2027-2028/i })
            .first();

        if (!(await semOpt.isVisible().catch(() => false))) {
            const availableOpts = await page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .allInnerTexts()
                .catch(() => []);
            throw new Error(`Semester #3 (Học kỳ 2 - 2027-2028) not found in dropdown. Available: ${availableOpts.join(' | ')}`);
        }

        summary.selectedSemesterText = (await semOpt.innerText()).replace(/\s+/g, ' ').trim();
        await semOpt.click();
        await page.waitForTimeout(400);

        const confirmBtn = modal.locator('button').filter({ hasText: /Xác nhận khóa Rubric/i }).first();
        await confirmBtn.click();

        // Wait for success message or modal close
        await modal.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);

        const successToast = page.locator('.ant-message-notice, .ant-message-success').filter({ hasText: /thành công|khóa/i }).first();
        const toastVisible = await successToast.isVisible().catch(() => false);
        const toastText = toastVisible ? (await successToast.innerText().catch(() => '')).trim() : '';

        // Reload or inspect page state to verify Rubric shows locked for Semester #3
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1800);

        const postIssues = await auditPageUI(page, 'rubric-management-after-lock');
        summary.uiIssues.push(...postIssues);

        const bodyText = await page.locator('body').innerText();
        const hasLockedBadge = /Đã khóa|ACTIVE|Khóa cho học kỳ|2027-2028|HK2/i.test(bodyText);
        summary.verificationText = `toast="${toastText}", hasLockedBadge=${hasLockedBadge}`;
        summary.rubricLockedForSemester3 = toastVisible || (hasLockedBadge && tracker.httpErrors.filter((e) => e.apiUrl.includes('/lock')).length === 0);

        console.log('=== PHASE 5 DIRECTOR LOCK RUBRIC SUMMARY ===');
        console.log(JSON.stringify(summary, null, 2));
        console.log('HTTP Errors:', JSON.stringify(tracker.httpErrors, null, 2));
        console.log('Console Errors:', JSON.stringify(tracker.consoleErrors, null, 2));
        console.log('Page Errors:', JSON.stringify(tracker.pageErrors, null, 2));
    } finally {
        recordPhaseReport({
            roleName: tracker.roleName,
            phase: tracker.phase,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiIssues: summary.uiIssues,
        });
        await browser.close();
    }
}

run().catch((err) => {
    console.error('FATAL:', err);
    process.exit(1);
});

const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const SECRETARY_EMAIL = 'thuky@tdmu.edu.vn';
const SECRETARY_PASS = 'thuky123';
const TARGET_STUDENT_NAME = 'Tạ Gia Bảo';
const TARGET_STUDENT_CODE = '2224802010927';

async function loginSecretaryUI(page, email, password, summary) {
    try {
        await loginViaUI(page, email, password);
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            summary.notes.push('loginViaUI fallback: clicking modal submit directly.');
            await authModal.locator('input[type="email"]').fill(email);
            await authModal.locator('input[type="password"]').fill(password);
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

async function selectSemesterHK2(page, summary) {
    const semesterSelect = page
        .locator('.ant-select:has([aria-label="Chọn học kỳ"]), .ant-select')
        .filter({ hasText: /HK|Học kỳ/i })
        .first();
    if (await semesterSelect.isVisible().catch(() => false)) {
        const currentSemText = (await semesterSelect.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        summary.notes.push(`Current semester selector text: "${currentSemText}"`);
        if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(currentSemText)) {
            await semesterSelect.click();
            await page.waitForTimeout(300);
            const hk2Opt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                .first();
            if (await hk2Opt.isVisible().catch(() => false)) {
                await hk2Opt.click();
                await page.waitForTimeout(1000);
                summary.notes.push('Switched semester to HK2 (2027-2028).');
            } else {
                await page.keyboard.press('Escape');
                summary.notes.push('HK2 (2027-2028) option not found in semester dropdown.');
            }
        }
    }
}

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Secretary (THU_KY)',
        phase: 'Phase 6 - Step 3: Approve Post-Defense Archive Round 2',
    });

    const summary = {
        oversightUrl: '',
        archiveTabVisible: false,
        studentRowFound: false,
        drawerOpened: false,
        round1StatusBefore: '',
        round2StatusBefore: '',
        alreadyApproved: false,
        approveClicked: false,
        approveSuccessToast: false,
        round2StatusAfter: '',
        round3StatusAfter: '',
        tableStatusAfter: '',
        round2Approved: false,
        notes: [],
    };

    try {
        // 1. Log in via UI as Secretary
        await loginSecretaryUI(page, SECRETARY_EMAIL, SECRETARY_PASS, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'SecretaryDashboardAfterLogin')));

        // 2. Navigate to Oversight -> Archives tab
        await page.goto(`${BASE_URL}/admin/oversight?tab=archives`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1200);
        await selectSemesterHK2(page, summary);
        await page.waitForTimeout(800);

        // Ensure the Archives tab is active if URL query didn't auto-select
        const archivesTabBtn = page
            .locator('.ant-tabs-tab, [role="tab"], button')
            .filter({ hasText: /Kho Hồ Sơ Lưu Chiểu|Lưu chiểu/i })
            .first();
        if (await archivesTabBtn.isVisible().catch(() => false)) {
            await archivesTabBtn.click();
            await page.waitForTimeout(800);
        }

        summary.oversightUrl = page.url();
        summary.archiveTabVisible = await page
            .locator('text=Tổng đạt bảo vệ')
            .first()
            .isVisible()
            .catch(() => false);
        tracker.uiFindings.push(...(await auditPageUI(page, 'SecretaryOversightArchivesTab')));

        // 3. Find Tạ Gia Bảo (2224802010927) in the archive table
        const searchInput = page
            .locator('input[placeholder*="Tìm" i], input[placeholder*="MSSV" i], .ant-input-affix-wrapper input')
            .first();
        let targetRow = page.locator('tr.ant-table-row').filter({ hasText: TARGET_STUDENT_CODE }).first();

        if (!(await targetRow.isVisible().catch(() => false)) && (await searchInput.isVisible().catch(() => false))) {
            await searchInput.fill(TARGET_STUDENT_CODE);
            await page.waitForTimeout(800);
            targetRow = page.locator('tr.ant-table-row').filter({ hasText: TARGET_STUDENT_CODE }).first();
        }

        await targetRow.waitFor({ state: 'visible', timeout: 15000 });
        summary.studentRowFound = true;

        // Open ArchiveDetailDrawer by clicking "Xem chi tiết"
        const viewBtn = targetRow.locator('button').filter({ hasText: /Xem chi tiết/i }).first();
        await viewBtn.waitFor({ state: 'visible', timeout: 8000 });
        await viewBtn.scrollIntoViewIfNeeded();
        await viewBtn.click();

        const drawer = page
            .locator('.ant-drawer-content-wrapper, [role="dialog"]')
            .filter({ hasText: /Chi tiết Hồ sơ Lưu chiểu/i })
            .last();
        await drawer.waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(1000);
        summary.drawerOpened = true;
        tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveDetailDrawerBeforeApprove')));

        // Inspect Round 1 and Round 2 status inside the drawer
        const drawerTextBefore = await drawer.innerText().catch(() => '');
        if (/Tầng 1: GVHD duyệt chuyên môn[\s\S]*?Trạng thái:\s*Đã duyệt/i.test(drawerTextBefore)) {
            summary.round1StatusBefore = 'Đã duyệt';
        } else {
            summary.round1StatusBefore = 'Chưa duyệt / Khác';
            summary.notes.push('Round 1 (GVHD) did not show "Đã duyệt" before Round 2 approval.');
        }

        if (/Tầng 2: Thư ký duyệt thủ tục[\s\S]*?Trạng thái:\s*Đã duyệt/i.test(drawerTextBefore)) {
            summary.round2StatusBefore = 'Đã duyệt';
            summary.alreadyApproved = true;
            summary.round2Approved = true;
            summary.notes.push('Round 2 was already approved prior to this run.');
        } else {
            summary.round2StatusBefore = 'Chờ duyệt';

            // 4. Click "Duyệt thủ tục" button in the drawer footer
            const approveBtn = drawer.locator('button').filter({ hasText: /^Duyệt thủ tục$/i }).first();
            await approveBtn.waitFor({ state: 'visible', timeout: 10000 });
            const isDisabled = await approveBtn.isDisabled().catch(() => true);
            if (isDisabled) {
                throw new Error('Button "Duyệt thủ tục" is disabled.');
            }
            await approveBtn.click();
            summary.approveClicked = true;

            // Wait for success toast
            const toast = page
                .locator('.ant-message-notice, .ant-notification-notice')
                .filter({ hasText: /Đã duyệt thủ tục hồ sơ lưu chiểu thành công|thành công/i })
                .first();
            summary.approveSuccessToast = await toast
                .waitFor({ state: 'visible', timeout: 10000 })
                .then(() => true)
                .catch(() => false);

            await page.waitForTimeout(1500);
        }

        // 5. Verify Round 2 shows "Đã duyệt" and Round 3 is ready ("Sẵn sàng ký số")
        const drawerTextAfter = await drawer.innerText().catch(() => '');
        if (/Tầng 2: Thư ký duyệt thủ tục[\s\S]*?Trạng thái:\s*Đã duyệt/i.test(drawerTextAfter)) {
            summary.round2StatusAfter = 'Đã duyệt';
            summary.round2Approved = true;
        }
        if (/Tầng 3: Giám đốc chương trình ký Giấy xác nhận[\s\S]*?Trạng thái:\s*Sẵn sàng ký số/i.test(drawerTextAfter)) {
            summary.round3StatusAfter = 'Sẵn sàng ký số';
        } else if (/Tầng 3: Giám đốc chương trình ký Giấy xác nhận[\s\S]*?Trạng thái:\s*([^\n]+)/i.test(drawerTextAfter)) {
            const m = drawerTextAfter.match(/Tầng 3: Giám đốc chương trình ký Giấy xác nhận[\s\S]*?Trạng thái:\s*([^\n]+)/i);
            summary.round3StatusAfter = m ? m[1].trim() : '';
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveDetailDrawerAfterApprove')));

        // Close drawer and verify table row status
        const closeBtn = drawer.locator('.ant-drawer-close').first();
        if (await closeBtn.isVisible().catch(() => false)) {
            await closeBtn.click();
            await page.waitForTimeout(800);
        }

        const updatedRow = page.locator('tr.ant-table-row').filter({ hasText: TARGET_STUDENT_CODE }).first();
        if (await updatedRow.isVisible().catch(() => false)) {
            const tagText = await updatedRow.locator('.ant-tag').first().innerText().catch(() => '');
            summary.tableStatusAfter = tagText.trim();
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'SecretaryOversightArchivesAfterApprove')));
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/API] Phase 6 Step 3 exception: ${err.message}`);
        summary.error = err.message;
    } finally {
        recordPhaseReport({
            phase: tracker.phase,
            roleName: tracker.roleName,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 6 STEP 3 SUMMARY ===');
        console.log(JSON.stringify({
            summary,
            consoleErrorCount: tracker.consoleErrors.length,
            pageErrorCount: tracker.pageErrors.length,
            httpErrorCount: tracker.httpErrors.length,
            uiFindings: tracker.uiFindings,
            consoleErrors: tracker.consoleErrors,
            httpErrors: tracker.httpErrors,
        }, null, 2));

        await browser.close();
    }

    if (!summary.round2Approved || summary.error) {
        process.exitCode = 1;
    }
}

main();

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

const TARGET_STUDENT_NAME = 'Tạ Gia Bảo';
const TARGET_STUDENT_CODE = '2224802010927';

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

async function selectSemesterHK2(page, notes) {
    const semesterSelect = page
        .locator('.ant-select:has([aria-label="Chọn học kỳ"]), .ant-select')
        .filter({ hasText: /HK|Học kỳ/i })
        .first();
    if (await semesterSelect.isVisible().catch(() => false)) {
        const currentSemText = (await semesterSelect.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        notes.push(`Current semester selector text: "${currentSemText}"`);
        if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(currentSemText)) {
            await semesterSelect.click();
            await page.waitForTimeout(300);
            const hk2Opt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                .first();
            if (await hk2Opt.isVisible().catch(() => false)) {
                await hk2Opt.click();
                await page.waitForTimeout(1200);
                notes.push('Switched semester to HK2 (2027-2028).');
            } else {
                await page.keyboard.press('Escape');
                notes.push('HK2 (2027-2028) option not found in semester dropdown.');
            }
        }
    }
}

async function openArchivesAndFindStudent(page, notes) {
    await page.goto(`${BASE_URL}/admin/oversight?tab=archives`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await selectSemesterHK2(page, notes);
    await page.waitForTimeout(800);

    const archivesTabBtn = page
        .locator('.ant-tabs-tab, [role="tab"], button')
        .filter({ hasText: /Kho Hồ Sơ Lưu Chiểu|Lưu chiểu/i })
        .first();
    if (await archivesTabBtn.isVisible().catch(() => false)) {
        await archivesTabBtn.click();
        await page.waitForTimeout(800);
    }

    const archiveTabVisible = await page
        .locator('text=Tổng đạt bảo vệ')
        .first()
        .isVisible()
        .catch(() => false);

    if (!archiveTabVisible) {
        return { archiveTabVisible: false, targetRow: null };
    }

    const searchInput = page
        .locator('input[placeholder*="Tìm" i], input[placeholder*="MSSV" i], .ant-input-affix-wrapper input')
        .first();
    let targetRow = page.locator('tr.ant-table-row').filter({ hasText: TARGET_STUDENT_CODE }).first();

    if (!(await targetRow.isVisible().catch(() => false)) && (await searchInput.isVisible().catch(() => false))) {
        await searchInput.fill(TARGET_STUDENT_CODE);
        await page.waitForTimeout(800);
        targetRow = page.locator('tr.ant-table-row').filter({ hasText: TARGET_STUDENT_CODE }).first();
    }

    const found = await targetRow
        .waitFor({ state: 'visible', timeout: 12000 })
        .then(() => true)
        .catch(() => false);

    return { archiveTabVisible, targetRow: found ? targetRow : null };
}

async function main() {
    const { browser, context, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Director (GIAM_DOC_CHUONG_TRINH)',
        phase: 'Phase 6 - Step 4: Sign Completion Clearance Certificate (XNHT)',
    });

    const summary = {
        accountUsed: '',
        oversightUrl: '',
        archiveTabVisible: false,
        studentRowFound: false,
        tableStatusBefore: '',
        drawerOpened: false,
        round3StatusBefore: '',
        signButtonVisible: false,
        signClicked: false,
        popconfirmConfirmed: false,
        signSuccessToast: false,
        alreadyCompleted: false,
        round3StatusAfter: '',
        certificateNumber: '',
        tableStatusAfter: '',
        certificateSigned: false,
        notes: [],
    };

    try {
        let activeDrawer = null;

        for (const cred of CANDIDATE_DIRECTORS) {
            summary.notes.push(`Attempting login with ${cred.email}`);
            try {
                await loginDirectorUI(page, cred.email, cred.password, summary.notes);
            } catch (loginErr) {
                summary.notes.push(`Login failed for ${cred.email}: ${loginErr.message}`);
                await logoutViaUI(page, context);
                continue;
            }

            const { archiveTabVisible, targetRow } = await openArchivesAndFindStudent(page, summary.notes);
            summary.oversightUrl = page.url();
            summary.archiveTabVisible = archiveTabVisible;

            if (!archiveTabVisible || !targetRow) {
                summary.notes.push(`${cred.email} cannot view archive tab or student row (${TARGET_STUDENT_CODE}).`);
                await logoutViaUI(page, context);
                continue;
            }

            summary.studentRowFound = true;
            summary.tableStatusBefore = (await targetRow.locator('.ant-tag').first().innerText().catch(() => '')).trim();
            tracker.uiFindings.push(...(await auditPageUI(page, `DirectorOversightArchivesTab_${cred.label}`)));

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

            const drawerTextBefore = await drawer.innerText().catch(() => '');
            const r3Match = drawerTextBefore.match(/Tầng 3: Giám đốc chương trình ký Giấy xác nhận[\s\S]*?Trạng thái:\s*([^\n]+)/i);
            summary.round3StatusBefore = r3Match ? r3Match[1].trim() : '';

            const signBtn = drawer.locator('button').filter({ hasText: /Ký Giấy xác nhận/i }).first();
            const canSignBtn = await signBtn.isVisible().catch(() => false);
            const alreadyDone = /Đã ký số phát hành/i.test(summary.round3StatusBefore) || /Số GXN:\s*XNHT-/i.test(drawerTextBefore);

            if (canSignBtn || alreadyDone) {
                summary.accountUsed = cred.email;
                summary.drawerOpened = true;
                summary.signButtonVisible = canSignBtn;
                activeDrawer = drawer;
                break;
            }

            summary.notes.push(`${cred.email} opened drawer for ${TARGET_STUDENT_NAME} but cannot sign (button visible=${canSignBtn}, round3="${summary.round3StatusBefore}").`);
            const closeBtn = drawer.locator('.ant-drawer-close').first();
            if (await closeBtn.isVisible().catch(() => false)) {
                await closeBtn.click();
                await page.waitForTimeout(500);
            }
            await logoutViaUI(page, context);
        }

        if (!activeDrawer) {
            throw new Error(`No candidate director account could sign the clearance certificate for ${TARGET_STUDENT_NAME} (${TARGET_STUDENT_CODE}).`);
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveDetailDrawerBeforeSign')));

        const drawerTextBefore = await activeDrawer.innerText().catch(() => '');
        const existingCertMatch = drawerTextBefore.match(/Số GXN:\s*(XNHT-[A-Za-z0-9-]+)/i);

        if (existingCertMatch && /Đã ký số phát hành/i.test(summary.round3StatusBefore)) {
            summary.alreadyCompleted = true;
            summary.certificateNumber = existingCertMatch[1].trim();
            summary.round3StatusAfter = summary.round3StatusBefore;
            summary.certificateSigned = true;
            summary.notes.push(`Certificate ${summary.certificateNumber} was already signed prior to this run.`);
        } else {
            const signBtn = activeDrawer.locator('button').filter({ hasText: /Ký Giấy xác nhận/i }).first();
            await signBtn.waitFor({ state: 'visible', timeout: 8000 });
            await signBtn.click();
            summary.signClicked = true;
            await page.waitForTimeout(400);

            const popconfirm = page
                .locator('.ant-popover:not(.ant-popover-hidden), .ant-popconfirm')
                .filter({ hasText: /Ký số Giấy xác nhận hoàn thành/i })
                .last();
            await popconfirm.waitFor({ state: 'visible', timeout: 8000 });

            const confirmOkBtn = popconfirm.locator('button').filter({ hasText: /^Ký xác nhận$/i }).first();
            await confirmOkBtn.waitFor({ state: 'visible', timeout: 5000 });
            await confirmOkBtn.click();
            summary.popconfirmConfirmed = true;

            const toast = page
                .locator('.ant-message-notice, .ant-notification-notice')
                .filter({ hasText: /Đã ký|Giấy xác nhận|XNHT|thành công/i })
                .first();
            summary.signSuccessToast = await toast
                .waitFor({ state: 'visible', timeout: 12000 })
                .then(() => true)
                .catch(() => false);

            await page.waitForTimeout(1800);

            const drawerTextAfter = await activeDrawer.innerText().catch(() => '');
            const r3AfterMatch = drawerTextAfter.match(/Tầng 3: Giám đốc chương trình ký Giấy xác nhận[\s\S]*?Trạng thái:\s*([^\n]+)/i);
            summary.round3StatusAfter = r3AfterMatch ? r3AfterMatch[1].trim() : '';

            const certMatch = drawerTextAfter.match(/Số GXN:\s*(XNHT-[A-Za-z0-9-]+)/i);
            if (certMatch) {
                summary.certificateNumber = certMatch[1].trim();
            }

            if (/Đã ký số phát hành/i.test(summary.round3StatusAfter) && summary.certificateNumber) {
                summary.certificateSigned = true;
            }
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveDetailDrawerAfterSign')));

        // Close drawer and verify table row status transitions to Hoàn thành (COMPLETED)
        const closeBtn = activeDrawer.locator('.ant-drawer-close').first();
        if (await closeBtn.isVisible().catch(() => false)) {
            await closeBtn.click();
            await page.waitForTimeout(900);
        }

        const updatedRow = page.locator('tr.ant-table-row').filter({ hasText: TARGET_STUDENT_CODE }).first();
        if (await updatedRow.isVisible().catch(() => false)) {
            const tagText = await updatedRow.locator('.ant-tag').first().innerText().catch(() => '');
            summary.tableStatusAfter = tagText.trim();
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'DirectorOversightArchivesAfterSign')));
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/API] Phase 6 Step 4 exception: ${err.message}`);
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

        console.log('=== PHASE 6 STEP 4 SUMMARY ===');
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

    if (!summary.certificateSigned || summary.error) {
        process.exitCode = 1;
    }
}

main();

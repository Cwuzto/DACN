const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_MSSV = '2224802010927';
const STUDENT_NAME = 'Tạ Gia Bảo';

async function loginDirectorUI(page, email, password, summary, label) {
    try {
        await loginViaUI(page, email, password);
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            summary.notes.push(`[${label}] loginViaUI fallback: clicking modal submit directly.`);
            await authModal.locator('input[type="email"]').fill(email);
            await authModal.locator('input[type="password"]').fill(password);
            await authModal.locator('button[type="submit"]').click();
            await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 15000 });
            await page.waitForTimeout(1000);
        } else if (currentPath === '/') {
            throw loginErr;
        } else {
            summary.notes.push(`[${label}] loginViaUI waitForURL timed out but SPA already navigated to ${currentUrl}`);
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
        const logoutItem = page.locator('.ant-dropdown-menu-item, [role="menuitem"]').filter({ hasText: /Đăng xuất/i }).first();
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

async function checkModeSwitcherAndNavigate(page, summary, tracker, label) {
    // Check "Điều hành chương trình" vs "GVHD cá nhân" mode switcher on Dashboard/Sidebar
    const modeSwitcher = page
        .locator('.ant-segmented, [role="radiogroup"], button, .ant-switch')
        .filter({ hasText: /Điều hành chương trình|GVHD cá nhân/i })
        .first();
    if (await modeSwitcher.isVisible().catch(() => false)) {
        const switcherText = (await modeSwitcher.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        summary.modeSwitcherFound.push(`${label}: ${switcherText}`);
        const programModeBtn = page
            .locator('.ant-segmented-item, [role="radio"], button')
            .filter({ hasText: /Điều hành chương trình/i })
            .first();
        if (await programModeBtn.isVisible().catch(() => false)) {
            await programModeBtn.click();
            await page.waitForTimeout(800);
        }
    } else {
        summary.notes.push(`[${label}] Mode switcher (Điều hành chương trình / GVHD cá nhân) not visible on ${page.url()}`);
    }

    // Navigate to /lecturer/institute via sidebar or direct route
    const opsNav = page
        .locator('a[href="/lecturer/institute"], .ant-menu-item:has-text("Điều hành học vụ"), .ant-menu-item:has-text("Điều hành Viện")')
        .first();
    if (await opsNav.isVisible().catch(() => false)) {
        await opsNav.click();
        await page.waitForURL('**/lecturer/institute*', { timeout: 8000 }).catch(() => {});
    }
    if (!page.url().includes('/lecturer/institute')) {
        await page.goto(`${BASE_URL}/lecturer/institute`, { waitUntil: 'domcontentloaded' });
    }
    await page.waitForTimeout(1500);
    summary.notes.push(`[${label}] Current URL: ${page.url()}`);

    // Select HK2 2027-2028 in semester dropdown if present
    const semesterSelect = page
        .locator('.ant-select:has([aria-label="Chọn học kỳ"])')
        .first();
    if (await semesterSelect.isVisible().catch(() => false)) {
        const currentSemText = (await semesterSelect.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        summary.notes.push(`[${label}] Current semester selector text: "${currentSemText}"`);
        if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(currentSemText)) {
            await semesterSelect.click();
            await page.waitForTimeout(400);
            const hk2Opt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                .first();
            if (await hk2Opt.isVisible().catch(() => false)) {
                await hk2Opt.click();
                await page.waitForTimeout(1500);
            } else {
                const allOpts = await page
                    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                    .allInnerTexts()
                    .catch(() => []);
                summary.notes.push(`[${label}] HK2 2027-2028 option not found. Available: ${allOpts.join(' | ')}`);
                await page.keyboard.press('Escape');
            }
        }
    }

    const headerSemesterTag = await page
        .locator('.ant-tag')
        .filter({ hasText: /Đợt:/i })
        .first()
        .innerText()
        .catch(() => '');
    if (headerSemesterTag) {
        summary.notes.push(`[${label}] Header tag: ${headerSemesterTag.replace(/\s+/g, ' ').trim()}`);
    }

    // Ensure "Thẩm định" tab is active and wait for queue table or empty state
    const reviewTab = page.locator('.ant-tabs-tab').filter({ hasText: /Thẩm định/i }).first();
    if (await reviewTab.isVisible().catch(() => false)) {
        await reviewTab.click();
    }
    await page
        .locator('tr.ant-table-row, .ant-list-item, .ant-empty-description')
        .first()
        .waitFor({ state: 'visible', timeout: 12000 })
        .catch(() => {});
    await page.waitForTimeout(800);

    const allTabs = await page.locator('.ant-tabs-tab').allInnerTexts().catch(() => []);
    summary.notes.push(`[${label}] Visible tabs after load: ${allTabs.map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ')}`);

    tracker.uiFindings.push(...(await auditPageUI(page, `${label}_InstituteOperations`)));
}

async function filterReviewStatus(page, optionRegex) {
    const statusFilter = page.locator('.ant-select:has([aria-label="Lọc trạng thái"])').first();
    if (!(await statusFilter.isVisible().catch(() => false))) return false;
    await statusFilter.click();
    await page.waitForTimeout(300);
    const opt = page
        .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
        .filter({ hasText: optionRegex })
        .first();
    if (await opt.isVisible().catch(() => false)) {
        await opt.click();
        await page.waitForTimeout(1000);
        return true;
    }
    await page.keyboard.press('Escape');
    return false;
}

async function findStudentRowInQueue(page) {
    for (let pageIdx = 1; pageIdx <= 5; pageIdx += 1) {
        const row = page
            .locator('tr.ant-table-row, .ant-list-item')
            .filter({ hasText: STUDENT_MSSV })
            .first();
        if (await row.isVisible().catch(() => false)) return row;

        const byName = page
            .locator('tr.ant-table-row, .ant-list-item')
            .filter({ hasText: STUDENT_NAME })
            .first();
        if (await byName.isVisible().catch(() => false)) return byName;

        const nextBtn = page.locator('.ant-pagination-next:not(.ant-pagination-disabled) button').first();
        if (await nextBtn.isVisible().catch(() => false)) {
            await nextBtn.click();
            await page.waitForTimeout(700);
        } else {
            break;
        }
    }
    return null;
}

async function trySignBM02AsDirector(page, summary, tracker, label) {
    const scopeInfo = await page
        .locator('main')
        .innerText()
        .then((t) => {
            const m = t.match(/(Phạm vi|Ngành|Bộ môn)[^\n]*/i);
            return m ? m[0].trim() : null;
        })
        .catch(() => null);
    if (scopeInfo) {
        summary.notes.push(`[${label}] Scope info: ${scopeInfo}`);
    }

    let studentRow = await findStudentRowInQueue(page);
    if (!studentRow) {
        const filtered = await filterReviewStatus(page, /Chờ Viện thẩm định/i);
        if (filtered) {
            studentRow = await findStudentRowInQueue(page);
        }
    }
    if (!studentRow) {
        await filterReviewStatus(page, /Tất cả trạng thái/i);
        // Check if there's a scope toggle like "Toàn Viện" / "Tất cả" on DepartmentScopeBar
        const allScopeBtn = page
            .locator('.ant-segmented-item, [role="radio"], button')
            .filter({ hasText: /Toàn Viện|Tất cả|Toàn khoa/i })
            .first();
        if (await allScopeBtn.isVisible().catch(() => false)) {
            const beforeText = await allScopeBtn.innerText().catch(() => '');
            summary.notes.push(`[${label}] Student not in default scope; trying scope button "${beforeText.trim()}"`);
            await allScopeBtn.click();
            await page.waitForTimeout(1000);
            studentRow = await findStudentRowInQueue(page);
        }
    }

    if (!studentRow) {
        summary.notes.push(`[${label}] Tạ Gia Bảo (${STUDENT_MSSV}) is NOT visible in Thẩm định queue.`);
        return { visible: false, signed: false };
    }

    const rowText = (await studentRow.innerText()).replace(/\s+/g, ' ').trim();
    summary.notes.push(`[${label}] Found Tạ Gia Bảo row: ${rowText}`);

    // Click "Thẩm định đơn" button in row
    const actionBtn = studentRow
        .locator('button, a')
        .filter({ hasText: /Thẩm định đơn|Thẩm định|Xem|Duyệt|Ký|Chi tiết/i })
        .first();
    const btnVisible = await actionBtn.isVisible().catch(() => false);
    const btnDisabled = btnVisible ? await actionBtn.isDisabled().catch(() => false) : false;
    summary.notes.push(`[${label}] Row actionBtn visible=${btnVisible}, disabled=${btnDisabled}`);

    if (btnVisible) {
        if (btnDisabled) {
            summary.notes.push(`[${label}] Action button in row is DISABLED (cross-department read-only: Ngoài ngành · Chỉ xem).`);
            return { visible: true, signed: false };
        }
        await actionBtn.click();
    } else {
        await studentRow.click();
    }

    // Wait for BM02ReviewDrawer (<Modal>)
    const drawer = page
        .locator('[role="dialog"], .ant-modal, .ant-drawer-content')
        .filter({ hasText: /Thẩm định Đơn đăng ký|Đơn đăng ký đề tài|BM02/i })
        .first();
    const drawerVisible = await drawer
        .waitFor({ state: 'visible', timeout: 10000 })
        .then(() => true)
        .catch(() => false);
    if (!drawerVisible) {
        summary.notes.push(`[${label}] Clicked row/action but BM02ReviewDrawer did not open.`);
        return { visible: true, signed: false };
    }

    await page.waitForTimeout(2000);
    tracker.uiFindings.push(...(await auditPageUI(page, `${label}_BM02ReviewDrawer`)));

    const drawerText = (await drawer.innerText()).replace(/\s+/g, ' ').trim();
    const chainIdx = drawerText.search(/Chuỗi xác nhận|Xác nhận chữ ký|Sinh viên.*GVHD/i);
    summary.notes.push(
        `[${label}] Drawer right-pane snippet: ${chainIdx >= 0 ? drawerText.slice(chainIdx, chainIdx + 500) : drawerText.slice(-500)}`
    );

    // Check if APPROVE radio/option and submit button are available and enabled
    const approveRadio = drawer.locator('label, .ant-radio-wrapper').filter({ hasText: /Phê duyệt|Đồng ý|APPROVE/i }).first();
    if (await approveRadio.isVisible().catch(() => false)) {
        await approveRadio.click();
        await page.waitForTimeout(300);
    }

    const signAndApproveBtn = drawer
        .getByRole('button', { name: /Ký Bộ môn & Phê duyệt|Phê duyệt đơn đăng ký|Ký xác nhận bộ môn|Ký duyệt BM02/i })
        .first();

    if (!(await signAndApproveBtn.isVisible().catch(() => false))) {
        summary.notes.push(`[${label}] Can view drawer, but no Department Sign/Approve button is visible (permission/department mismatch).`);
        const closeBtn = drawer.locator('button.ant-drawer-close, button:has-text("Đóng")').first();
        if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
        return { visible: true, signed: false };
    }

    const isDisabled = await signAndApproveBtn.isDisabled().catch(() => false);
    if (isDisabled) {
        summary.notes.push(`[${label}] Sign/Approve button is disabled.`);
        const closeBtn = drawer.locator('button.ant-drawer-close, button:has-text("Đóng")').first();
        if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
        return { visible: true, signed: false };
    }

    await signAndApproveBtn.click();

    // Wait for either success or error toast
    const successToast = page
        .locator('.ant-message-success, .ant-message-notice:has(.anticon-check-circle)')
        .first();
    const errorToast = page
        .locator('.ant-message-error, .ant-message-notice:has(.anticon-close-circle), .ant-notification-notice-error')
        .first();

    const outcome = await Promise.race([
        successToast.waitFor({ state: 'visible', timeout: 12000 }).then(() => 'success'),
        errorToast.waitFor({ state: 'visible', timeout: 12000 }).then(() => 'error'),
    ]).catch(() => 'timeout');

    if (outcome === 'error') {
        const errText = (await errorToast.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        summary.notes.push(`[${label}] Error toast after clicking approve: ${errText}`);
        const closeBtn = drawer.locator('button.ant-modal-close, button.ant-drawer-close, button:has-text("Đóng")').first();
        if (await closeBtn.isVisible().catch(() => false)) await closeBtn.click();
        return { visible: true, signed: false };
    }
    if (outcome === 'timeout') {
        summary.notes.push(`[${label}] Timed out waiting for success/error toast after clicking approve.`);
        return { visible: true, signed: false };
    }
    const okText = (await successToast.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    summary.notes.push(`[${label}] Success toast: ${okText}`);
    await page.waitForTimeout(1200);

    // Reload and verify status transitioned to BM02_APPROVED (Chờ lập QĐ)
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    // Switch to Quyết định tab or filter by BM02_APPROVED ("Chờ lập QĐ") in Thẩm định
    const decisionsTab = page.locator('.ant-tabs-tab').filter({ hasText: /Quyết định/i }).first();
    if (await decisionsTab.isVisible().catch(() => false)) {
        await decisionsTab.click();
        await page.waitForTimeout(1200);
        const decRow = await findStudentRowInQueue(page);
        if (decRow) {
            summary.resultingStatus = (await decRow.innerText()).replace(/\s+/g, ' ').trim();
        }
    }

    if (!summary.resultingStatus) {
        const reviewTab = page.locator('.ant-tabs-tab').filter({ hasText: /Thẩm định/i }).first();
        if (await reviewTab.isVisible().catch(() => false)) {
            await reviewTab.click();
            await page.waitForTimeout(1000);
        }
        const statusFilter = page.locator('[aria-label="Lọc trạng thái"]').first();
        if (await statusFilter.isVisible().catch(() => false)) {
            await statusFilter.click();
            await page.waitForTimeout(300);
            const approvedOpt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /Chờ lập QĐ|BM02_APPROVED/i })
                .first();
            if (await approvedOpt.isVisible().catch(() => false)) {
                await approvedOpt.click();
                await page.waitForTimeout(1000);
            } else {
                await page.keyboard.press('Escape');
            }
        }
        const approvedRow = await findStudentRowInQueue(page);
        if (approvedRow) {
            summary.resultingStatus = (await approvedRow.innerText()).replace(/\s+/g, ' ').trim();
        }
    }

    tracker.uiFindings.push(...(await auditPageUI(page, `${label}_AfterApprove`)));
    return { visible: true, signed: true };
}

async function main() {
    const { browser, context, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Director (GIAM_DOC_CHUONG_TRINH)',
        phase: 'Phase 2 - Step 6: Department/Institute BM02 Signature',
    });

    const summary = {
        hongntSawStudent: false,
        hongntSigned: false,
        luanhntSawStudent: false,
        luanhntSigned: false,
        signedBy: null,
        resultingStatus: null,
        modeSwitcherFound: [],
        notes: [],
    };

    try {
        // 1. Log in as GĐCT CNTT (hongnt@tdmu.edu.vn / lecturer123)
        await loginDirectorUI(page, 'hongnt@tdmu.edu.vn', 'lecturer123', summary, 'hongnt_CNTT');
        tracker.uiFindings.push(...(await auditPageUI(page, 'hongnt_DashboardAfterLogin')));
        await checkModeSwitcherAndNavigate(page, summary, tracker, 'hongnt_CNTT');

        const hongntRes = await trySignBM02AsDirector(page, summary, tracker, 'hongnt_CNTT');
        summary.hongntSawStudent = hongntRes.visible;
        summary.hongntSigned = hongntRes.signed;

        if (hongntRes.signed) {
            summary.signedBy = 'hongnt@tdmu.edu.vn (GĐCT CNTT)';
        } else {
            summary.notes.push(
                '[UX/WORKFLOW] hongnt@tdmu.edu.vn (GĐCT CNTT) could not see/sign Tạ Gia Bảo (major: CNTT, advisor: Võ Quốc Lương in HTTT). Testing GĐCT HTTT (luanhnt@tdmu.edu.vn).'
            );

            // 2. Log out and log in as GĐCT HTTT (luanhnt@tdmu.edu.vn / GV004)
            await logoutViaUI(page, context);
            await loginDirectorUI(page, 'luanhnt@tdmu.edu.vn', 'GV004', summary, 'luanhnt_HTTT');
            tracker.uiFindings.push(...(await auditPageUI(page, 'luanhnt_DashboardAfterLogin')));
            await checkModeSwitcherAndNavigate(page, summary, tracker, 'luanhnt_HTTT');

            const luanhntRes = await trySignBM02AsDirector(page, summary, tracker, 'luanhnt_HTTT');
            summary.luanhntSawStudent = luanhntRes.visible;
            summary.luanhntSigned = luanhntRes.signed;
            if (luanhntRes.signed) {
                summary.signedBy = 'luanhnt@tdmu.edu.vn (GĐCT HTTT)';
            }
        }
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/API] Unhandled exception in phase2-director-bm02: ${err.message}`);
        summary.notes.push(`Error stack: ${err.stack}`);
    } finally {
        await browser.close();
    }

    const report = {
        roleName: tracker.roleName,
        phase: tracker.phase,
        summary,
        consoleErrors: tracker.consoleErrors,
        pageErrors: tracker.pageErrors,
        httpErrors: tracker.httpErrors,
        uiFindings: tracker.uiFindings,
    };

    recordPhaseReport(report);
    console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

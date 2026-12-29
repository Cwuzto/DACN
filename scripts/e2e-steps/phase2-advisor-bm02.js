const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_MSSV = '2224802010927';
const STUDENT_NAME = 'Tạ Gia Bảo';

async function loginAdvisorUI(page, summary) {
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
            throw loginErr;
        } else {
            summary.notes.push(`loginViaUI waitForURL timed out but SPA already navigated to ${currentUrl}`);
        }
    }
}

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Advisor (GV024 - Võ Quốc Lương)',
        phase: 'Phase 2 - Step 5: Advisor Sign BM02',
    });

    const summary = {
        bm02SignedByAdvisor: false,
        bm02CardBefore: null,
        bm02CardAfter: null,
        pageStatusAfter: null,
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginAdvisorUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'AdvisorDashboardAfterLogin')));

        // 2. Navigate to /lecturer/students via sidebar
        const studentsNav = page
            .locator('a[href="/lecturer/students"], .ant-menu-item:has-text("Sinh viên"), nav a:has-text("Sinh viên")')
            .first();
        if (await studentsNav.isVisible().catch(() => false)) {
            await studentsNav.click();
            await page.waitForURL('**/lecturer/students*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/lecturer/students`, { waitUntil: 'domcontentloaded' });
        }
        await page.waitForTimeout(1200);

        // Select HK2 2027-2028 if semester filter is present
        const semesterSelect = page.locator('.ant-select').filter({ hasText: /HK|Học kỳ/i }).first();
        if (await semesterSelect.isVisible().catch(() => false)) {
            const currentSemText = (await semesterSelect.innerText().catch(() => '')).trim();
            if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(currentSemText)) {
                await semesterSelect.click();
                await page.waitForTimeout(300);
                const hk2Opt = page
                    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                    .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                    .first();
                if (await hk2Opt.isVisible().catch(() => false)) {
                    await hk2Opt.click();
                    await page.waitForTimeout(800);
                } else {
                    await page.keyboard.press('Escape');
                }
            }
        }
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerStudentsList')));

        // 3. Find Tạ Gia Bảo (2224802010927) and open guidance page
        const studentCard = page
            .locator('[role="button"][aria-label*="Tạ Gia Bảo"], tr, .ant-table-row')
            .filter({ hasText: STUDENT_MSSV })
            .first();
        await studentCard.waitFor({ state: 'visible', timeout: 15000 });
        const studentRowText = (await studentCard.innerText()).replace(/\s+/g, ' ').trim();
        summary.notes.push(`Student card before: ${studentRowText}`);

        await studentCard.click();

        await page.waitForURL('**/lecturer/students/*', { timeout: 15000 });
        await page.waitForTimeout(1200);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentGuidancePageBeforeSign')));

        // 4. Locate BM02 card (#guidance-form-card-BM02) and open print/sign modal
        const bm02Card = page.locator('#guidance-form-card-BM02').first();
        await bm02Card.waitFor({ state: 'visible', timeout: 15000 });
        summary.bm02CardBefore = (await bm02Card.innerText()).replace(/\s+/g, ' ').trim();

        const viewSignBtn = bm02Card.getByRole('button', { name: /Xem đơn & Xác nhận|Xem đơn/i }).first();
        await viewSignBtn.waitFor({ state: 'visible', timeout: 10000 });
        await viewSignBtn.click();

        // Wait for modal and sign button
        const modal = page.locator('.ant-modal').filter({ hasText: /Đơn đăng ký|BM02|Ký xác nhận/i }).first();
        await modal.waitFor({ state: 'visible', timeout: 10000 });
        await page.waitForTimeout(800);
        tracker.uiFindings.push(...(await auditPageUI(page, 'BM02PrintModalOpen')));

        const advisorSignBtn = modal.getByRole('button', { name: /Ký xác nhận GVHD/i }).first();
        await advisorSignBtn.waitFor({ state: 'visible', timeout: 10000 });
        await advisorSignBtn.click();
        await page.waitForTimeout(400);

        // Confirm Popconfirm
        const popconfirm = page.locator('.ant-popover:not(.ant-popover-hidden), .ant-popconfirm').filter({ hasText: /Xác nhận/i }).last();
        await popconfirm.waitFor({ state: 'visible', timeout: 8000 });
        const confirmBtn = popconfirm.getByRole('button', { name: /^Xác nhận$/i }).first();
        await confirmBtn.click();

        // Wait for success message or button disappearance
        await page.locator('.ant-message-notice').filter({ hasText: /đã ký xác nhận/i }).waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);

        // Close modal if still open
        const closeModalBtn = modal.locator('button.ant-modal-close, button:has-text("Đóng")').first();
        if (await closeModalBtn.isVisible().catch(() => false)) {
            await closeModalBtn.click();
            await page.waitForTimeout(600);
        }

        // Reload to ensure persisted state from backend
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1200);
        await bm02Card.waitFor({ state: 'visible', timeout: 15000 });

        summary.bm02CardAfter = (await bm02Card.innerText()).replace(/\s+/g, ' ').trim();
        const headerSectionText = (await page.locator('main, #root').first().innerText()).replace(/\s+/g, ' ').trim();
        const statusMatch = headerSectionText.match(/(Chờ Viện duyệt|Chờ duyệt|Chờ thẩm định|Đang thẩm định|BM02_[A-Z_]+|Đã ký[^\n]*)/i);
        summary.pageStatusAfter = statusMatch ? statusMatch[0] : null;

        summary.bm02SignedByAdvisor =
            /Đã ký|Chờ Viện|Viện thẩm định|Chờ thẩm định|Chờ duyệt/i.test(summary.bm02CardAfter) &&
            !/Ký xác nhận GVHD/i.test(summary.bm02CardAfter);

        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentGuidancePageAfterSign')));
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/API] Unhandled exception in phase2-advisor-bm02: ${err.message}`);
        summary.notes.push(`Error stack: ${err.stack}`);
    } finally {
        await browser.close();
    }

    const report = {
        ...tracker,
        summary,
    };
    recordPhaseReport(report);
    console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const ADVISOR_EMAIL = 'luongvq@tdmu.edu.vn';
const ADVISOR_PASS = 'GV024';
const STUDENT_MSSV = '2224802010927';
const REVIEW_NOTE = 'Hồ sơ lưu chiểu đầy đủ 4 tài liệu, đúng quy định sau bảo vệ. Đồng ý duyệt vòng 1.';

async function loginAdvisorUI(page, summary) {
    try {
        await loginViaUI(page, ADVISOR_EMAIL, ADVISOR_PASS);
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            summary.notes.push('loginViaUI helper matched a non-modal form submit; clicking modal submit button directly.');
            await authModal.locator('input[type="email"]').fill(ADVISOR_EMAIL);
            await authModal.locator('input[type="password"]').fill(ADVISOR_PASS);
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

async function selectHK2SemesterIfPresent(page) {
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
}

async function main() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Advisor (GV024 - Võ Quốc Lương)',
        phase: 'Phase 6 - Step 2: Approve Post-Defense Archive Round 1',
    });

    const summary = {
        studentDetailUrl: '',
        progressUrl: '',
        archiveTabOpened: false,
        submittedFilesDetected: 0,
        submittedFilesList: [],
        alreadyApproved: false,
        approveClicked: false,
        approveSuccessToast: false,
        mentorStatusTagAfter: '',
        bannerTextAfter: '',
        round1Approved: false,
        notes: [],
    };

    try {
        // 1. Log in via UI as Võ Quốc Lương
        await loginAdvisorUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'AdvisorDashboardAfterLogin')));

        // 2. Navigate to /lecturer/students -> select Tạ Gia Bảo -> open ProgressTrackingPage
        const studentsNav = page
            .locator('a[href="/lecturer/students"], .ant-menu-item:has-text("Sinh viên"), nav a:has-text("Sinh viên")')
            .first();
        if (await studentsNav.isVisible().catch(() => false)) {
            await studentsNav.click();
            await page.waitForURL('**/lecturer/students*', { timeout: 10000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/lecturer/students`, { waitUntil: 'domcontentloaded' });
        }
        await page.waitForTimeout(1000);
        await selectHK2SemesterIfPresent(page);
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerStudentsList')));

        const studentCard = page
            .locator('[role="button"][aria-label*="Tạ Gia Bảo"], tr, .ant-table-row')
            .filter({ hasText: STUDENT_MSSV })
            .first();
        await studentCard.waitFor({ state: 'visible', timeout: 15000 });
        await studentCard.click();

        await page.waitForURL('**/lecturer/students/*', { timeout: 15000 });
        await page.waitForTimeout(1000);
        summary.studentDetailUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerStudentDetail')));

        // Open ProgressTrackingPage via BM03/Progress button
        const bm03CardBtn = page
            .locator('#guidance-form-card-BM03 button, button:has-text("Theo dõi tiến độ"), button:has-text("Mở tiến độ")')
            .first();
        if (await bm03CardBtn.isVisible().catch(() => false)) {
            await bm03CardBtn.click();
            await page.waitForURL('**/lecturer/progress*', { timeout: 12000 }).catch(() => {});
        } else {
            await page.goto(`${BASE_URL}/lecturer/progress`, { waitUntil: 'domcontentloaded' });
        }
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(800);

        // Ensure Tạ Gia Bảo is selected if on /lecturer/progress without regId
        const selectedStudentText = await page.locator('body').innerText().catch(() => '');
        if (!selectedStudentText.includes(STUDENT_MSSV)) {
            const studentItem = page
                .locator('[role="button"], .ant-list-item, .student-item, tr, div')
                .filter({ hasText: STUDENT_MSSV })
                .first();
            if (await studentItem.isVisible().catch(() => false)) {
                await studentItem.click();
                await page.waitForTimeout(1000);
            }
        }
        summary.progressUrl = page.url();

        // 3. Switch to Tab 2: "2. Phiếu nhận xét & Lưu chiểu"
        const archiveTabBtn = page
            .locator('.d-tab, button, [role="tab"]')
            .filter({ hasText: /Phiếu nhận xét & Lưu chiểu|Lưu chiểu/i })
            .first();
        await archiveTabBtn.waitFor({ state: 'visible', timeout: 12000 });
        await archiveTabBtn.click();

        const tabArchive = page.locator('#tab-archive');
        await tabArchive.waitFor({ state: 'visible', timeout: 10000 });
        summary.archiveTabOpened = true;
        await page.waitForTimeout(1200);
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerProgressArchiveTab')));

        // Verify the 4 submitted archive items
        const archiveCard = tabArchive
            .locator('.card')
            .filter({ hasText: /Hàng Đợi Duyệt Hồ Sơ Lưu Chiểu/i })
            .first();
        await archiveCard.waitFor({ state: 'visible', timeout: 10000 });

        const slotLabels = [
            '1. Báo cáo Word',
            '2. Báo cáo đóng cuốn PDF',
            '3. Video demo sản phẩm',
            '4. Slide thuyết trình PPTX',
        ];
        for (const label of slotLabels) {
            const row = archiveCard.locator('tr').filter({ hasText: label }).first();
            const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            const hasFile = rowText && !/Chưa có tệp/i.test(rowText);
            if (hasFile) {
                summary.submittedFilesDetected += 1;
            }
            summary.submittedFilesList.push({ label, hasFile, rowText: rowText.slice(0, 140) });
        }

        const initialTag = archiveCard.locator('.ant-tag').first();
        const initialTagText = (await initialTag.innerText().catch(() => '')).trim();
        if (/ĐÃ DUYỆT CHUYÊN MÔN/i.test(initialTagText)) {
            summary.alreadyApproved = true;
            summary.mentorStatusTagAfter = initialTagText;
            summary.round1Approved = true;
            summary.notes.push('Archive Round 1 was already marked ĐÃ DUYỆT CHUYÊN MÔN.');
        } else {
            // 4. Fill review note and click "Phê duyệt chuyên môn"
            const noteInput = archiveCard
                .locator('textarea[placeholder*="Ghi nhận xét"], textarea')
                .first();
            await noteInput.waitFor({ state: 'visible', timeout: 8000 });
            await noteInput.fill(REVIEW_NOTE);
            await page.waitForTimeout(300);

            const approveBtn = archiveCard
                .getByRole('button', { name: /Phê duyệt chuyên môn/i })
                .first();
            await approveBtn.waitFor({ state: 'visible', timeout: 8000 });
            await approveBtn.click();
            summary.approveClicked = true;

            const successMsg = page
                .locator('.ant-message-notice, .ant-notification-notice')
                .filter({ hasText: /Đã cập nhật đánh giá hồ sơ lưu chiểu thành công|thành công/i })
                .first();
            await successMsg.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
            summary.approveSuccessToast = await successMsg.isVisible().catch(() => false);
            await page.waitForTimeout(1500);

            // 5. Verify status updated to ĐÃ DUYỆT CHUYÊN MÔN
            summary.mentorStatusTagAfter = (await archiveCard.locator('.ant-tag').first().innerText().catch(() => '')).trim();
            summary.round1Approved = /ĐÃ DUYỆT CHUYÊN MÔN/i.test(summary.mentorStatusTagAfter);
        }

        summary.bannerTextAfter = (
            await archiveCard.locator('.ant-alert, [class*="banner" i]').first().innerText().catch(() => '')
        )
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 300);

        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerProgressArchiveTabAfterApprove')));
    } catch (err) {
        summary.error = err.message;
        tracker.uiFindings.push(`[BLOCKER/API] Exception during Phase 6 Step 2: ${err.message}`);
    } finally {
        const status =
            summary.round1Approved && !summary.error && tracker.httpErrors.length === 0 && tracker.pageErrors.length === 0
                ? 'PASS'
                : 'FAIL';

        recordPhaseReport({
            phase: 'Phase 6 - Step 2: Approve Post-Defense Archive Round 1',
            role: 'Role-Advisor (GV024 - Võ Quốc Lương)',
            status,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 6 STEP 2 SUMMARY ===');
        console.log(JSON.stringify({ status, summary, httpErrors: tracker.httpErrors, uiFindings: tracker.uiFindings }, null, 2));

        await browser.close();
        if (status !== 'PASS') {
            process.exitCode = 1;
        }
    }
}

main();

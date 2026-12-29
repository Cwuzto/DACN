const fs = require('fs');
const path = require('path');
const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_EMAIL = '2224802010927@student.tdmu.edu.vn';
const STUDENT_PASS = '2224802010927';
const EXPECTED_CERT_CODE = 'XNHT-20261221-1';

async function loginStudentUI(page, summary) {
    try {
        await loginViaUI(page, STUDENT_EMAIL, STUDENT_PASS);
    } catch (loginErr) {
        const currentUrl = page.url();
        const currentPath = new URL(currentUrl).pathname;
        const authModal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
        const modalVisible = await authModal.isVisible().catch(() => false);
        if (currentPath === '/' && modalVisible) {
            summary.notes.push('loginViaUI helper matched a non-modal form submit; clicking modal submit button directly.');
            await authModal.locator('input[type="email"]').fill(STUDENT_EMAIL);
            await authModal.locator('input[type="password"]').fill(STUDENT_PASS);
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
        roleName: 'Role-Student (2224802010927 - Tạ Gia Bảo)',
        phase: 'Phase 6 - Step 5: Final Student Verification (COMPLETED & XNHT-20261221-1)',
    });

    const summary = {
        dashboardUrl: '',
        dashboardCompletedVisible: false,
        dashboardSnippet: '',
        submissionsUrl: '',
        submissionsCompletedVisible: false,
        submissionsSnippet: '',
        gradesUrl: '',
        gradesCompletedVisible: false,
        gradesScore86Visible: false,
        certButtonVisible: false,
        certModalOpened: false,
        certCodeVisible: false,
        certModalTextSnippet: '',
        certDownloadTriggered: false,
        certDownloadedFile: '',
        certDownloadSize: 0,
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginStudentUI(page, summary);

        // 2. Check /student/dashboard
        await page.goto(`${BASE_URL}/student/dashboard`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('h1, h2, .sd-panel, .ant-card', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1200);

        summary.dashboardUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentDashboardCompleted')));

        const dashText = await page.locator('body').innerText().catch(() => '');
        summary.dashboardCompletedVisible = /Hoàn tất đồ án|Đã hoàn tất Đồ án tốt nghiệp|Hoàn tất lưu chiểu|Chúc mừng bạn đã hoàn thành|COMPLETED/i.test(dashText);
        summary.dashboardSnippet = dashText.slice(0, 1200);

        // 3. Check /student/submissions
        await page.goto(`${BASE_URL}/student/submissions`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('h1, h2, .ant-card, .ant-tag', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1200);

        summary.submissionsUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentSubmissionsCompleted')));

        const subText = await page.locator('body').innerText().catch(() => '');
        summary.submissionsCompletedVisible = /Hoàn tất|Đã nghiệm thu|Hoàn thành|Đã khóa|COMPLETED/i.test(subText);
        summary.submissionsSnippet = subText.slice(0, 1200);

        // 4. Check /student/grades & open Giấy xác nhận
        await page.goto(`${BASE_URL}/student/grades`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('h1, h2, .ant-card', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1200);

        summary.gradesUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentGradesCompleted')));

        const gradesText = await page.locator('body').innerText().catch(() => '');
        summary.gradesCompletedVisible = /Đã nghiệm thu lưu chiểu|Đã khóa lưu chiểu|Hoàn tất|COMPLETED/i.test(gradesText);
        summary.gradesScore86Visible = /\b8[.,]6\b/.test(gradesText);

        const certBtn = page.getByRole('button', { name: /Giấy xác nhận/i }).first();
        summary.certButtonVisible = await certBtn.isVisible().catch(() => false);
        if (summary.certButtonVisible) {
            const certResponsePromise = page.waitForResponse(
                (res) => /certificate|clearance/i.test(res.url()),
                { timeout: 10000 }
            ).catch(() => null);

            await certBtn.click();
            const certRes = await certResponsePromise;
            if (certRes) {
                const status = certRes.status();
                const body = await certRes.text().catch(() => '');
                summary.notes.push(`Certificate API response: ${status} ${certRes.url()} -> ${body.slice(0, 300)}`);
            } else {
                summary.notes.push('No network request matching /certificate|clearance/ observed after clicking Giấy xác nhận.');
            }

            const anyModal = page.locator('.ant-modal, [role="dialog"]').first();
            await anyModal.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
            const modalCount = await page.locator('.ant-modal, [role="dialog"]').count();
            summary.notes.push(`Visible modal/dialog count: ${modalCount}`);

            const certModal = page.locator('.ant-modal, [role="dialog"]').filter({ hasText: /Giấy Xác Nhận|Xác nhận|XNHT/i }).first();
            summary.certModalOpened = await certModal.isVisible().catch(() => false);
            if (summary.certModalOpened) {
                await page.waitForTimeout(500);
                const modalText = await certModal.innerText().catch(() => '');
                summary.certCodeVisible = modalText.includes(EXPECTED_CERT_CODE);
                summary.certModalTextSnippet = modalText.slice(0, 1200);

                tracker.uiFindings.push(...(await auditPageUI(page, 'StudentGradesCertificateModal')));

                // Check for PDF/download button inside the modal
                const downloadBtn = certModal.getByRole('button', { name: /Tải Giấy xác nhận PDF|Tải|PDF/i }).first();
                if (await downloadBtn.isVisible().catch(() => false)) {
                    const popupPromise = page.waitForEvent('popup', { timeout: 8000 }).catch(() => null);
                    const downloadPromise = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
                    await downloadBtn.click();
                    const [popupPage, download] = await Promise.all([popupPromise, downloadPromise]);
                    if (download) {
                        summary.certDownloadTriggered = true;
                        summary.certDownloadedFile = download.suggestedFilename();
                        const dlPath = await download.path().catch(() => null);
                        if (dlPath && fs.existsSync(dlPath)) {
                            summary.certDownloadSize = fs.statSync(dlPath).size;
                        }
                    } else if (popupPage) {
                        await popupPage.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
                        summary.certDownloadTriggered = true;
                        summary.certDownloadedFile = popupPage.url();
                        await popupPage.close().catch(() => {});
                    } else {
                        summary.notes.push('Clicked Tải Giấy xác nhận PDF; neither download nor popup event fired within 8s.');
                    }
                } else {
                    summary.notes.push('No Tải Giấy xác nhận PDF button found inside certificate modal (only Print/Close).');
                }
            } else {
                const msgText = await page.locator('.ant-message').innerText().catch(() => '');
                if (msgText) {
                    summary.notes.push(`Certificate modal did not open; message shown: ${msgText}`);
                }
            }
        } else {
            summary.notes.push('Giấy xác nhận button not visible on /student/grades.');
        }

        const passed = Boolean(
            summary.dashboardCompletedVisible
            && summary.gradesCompletedVisible
            && summary.certModalOpened
            && summary.certCodeVisible
        );

        recordPhaseReport({
            role: tracker.roleName,
            phase: tracker.phase,
            passed,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 6 STEP 5 SUMMARY ===');
        console.log(JSON.stringify({
            passed,
            summary: {
                dashboardUrl: summary.dashboardUrl,
                dashboardCompletedVisible: summary.dashboardCompletedVisible,
                submissionsUrl: summary.submissionsUrl,
                submissionsCompletedVisible: summary.submissionsCompletedVisible,
                gradesUrl: summary.gradesUrl,
                gradesCompletedVisible: summary.gradesCompletedVisible,
                gradesScore86Visible: summary.gradesScore86Visible,
                certButtonVisible: summary.certButtonVisible,
                certModalOpened: summary.certModalOpened,
                certCodeVisible: summary.certCodeVisible,
                certDownloadTriggered: summary.certDownloadTriggered,
                certDownloadedFile: summary.certDownloadedFile,
                certDownloadSize: summary.certDownloadSize,
                notes: summary.notes,
            },
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        }, null, 2));

        if (!passed) {
            process.exitCode = 1;
        }
    } finally {
        await browser.close();
    }
}

main().catch((err) => {
    console.error('Fatal error in phase6-student-verify-completed:', err);
    process.exit(1);
});

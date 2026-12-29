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

const PDF_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_BaoCao.pdf');
const DOCX_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_BaoCao.docx');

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
        phase: 'Phase 4 - Step 1: BM03 Ack + Upload Pre-Defense Reports',
    });

    const summary = {
        finalUrl: '',
        bm03AckFound: false,
        bm03AckCompleted: false,
        bm03PassedVisible: false,
        preDefenseSectionVisible: false,
        pdfUploaded: false,
        docxUploaded: false,
        finalizeClicked: false,
        finalizeSuccessVisible: false,
        uploadedFilesVisible: [],
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginStudentUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentDashboardAfterLogin')));

        // 2. Navigate to /student/work-hub
        await page.goto(`${BASE_URL}/student/work-hub`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('h1, h2, .ant-card, [data-testid="student-progress-actions"], [data-testid="student-archive-actions"]', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1000);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1500);
        summary.finalUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentWorkHub')));

        // 3. Complete BM03 Student Acknowledgement (if still pending)
        let progressActions = page.locator('[data-testid="student-progress-actions"]').first();
        if (!(await progressActions.isVisible().catch(() => false))) {
            const bm03Card = page.locator('button, [role="button"], .ant-card, div').filter({ hasText: /Phiếu theo dõi tiến độ|BM03/i }).first();
            if (await bm03Card.isVisible().catch(() => false)) {
                await bm03Card.click();
                await page.waitForTimeout(1000);
            }
        }

        if (await progressActions.isVisible().catch(() => false)) {
            tracker.uiFindings.push(...(await auditPageUI(page, 'StudentBM03Section')));
            const ackBtn = progressActions.getByRole('button', { name: /Ký xác nhận/i }).first();
            if (await ackBtn.isVisible().catch(() => false)) {
                summary.bm03AckFound = true;
                await ackBtn.click();
                await page.waitForTimeout(500);
                tracker.uiFindings.push(...(await auditPageUI(page, 'StudentBM03AckModal')));

                const modal = page.locator('.ant-modal').filter({ hasText: /Xác Nhận Phiếu Theo Dõi Tiến Độ/i }).first();
                if (await modal.isVisible().catch(() => false)) {
                    const confirmBtn = modal.getByRole('button', { name: /Ký xác nhận đã biết|Gửi xác nhận|Xác nhận/i }).last();
                    await confirmBtn.click();
                    await modal.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
                    await page.waitForTimeout(1200);
                    summary.bm03AckCompleted = true;
                } else {
                    summary.notes.push('BM03 Ack modal did not open after clicking Ký xác nhận.');
                }
            } else {
                const bodyText = await progressActions.innerText().catch(() => '');
                if (/Đã ký xác nhận|Đã hoàn tất|BM03_PASSED/i.test(bodyText)) {
                    summary.bm03AckCompleted = true;
                    summary.notes.push('BM03 acknowledgement appears already completed.');
                } else {
                    summary.notes.push('Ký xác nhận button not found in StudentProgressActions.');
                }
            }
        } else {
            summary.notes.push('StudentProgressActions not visible; checking if BM03 already passed.');
        }

        // 4. Navigate to PRE_DEFENSE work item
        await page.goto(`${BASE_URL}/student/submissions?work=PRE_DEFENSE`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="student-archive-actions"], .ant-card, h1, h2', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1500);

        const archiveActions = page.locator('[data-testid="student-archive-actions"]').first();
        await archiveActions.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
        summary.preDefenseSectionVisible = await archiveActions.isVisible().catch(() => false);
        if (!summary.preDefenseSectionVisible) {
            // Try clicking PRE_DEFENSE card in work hub list if query param didn't select it
            const preDefCard = page
                .locator('button, [role="button"], .ant-card, div')
                .filter({ hasText: /Nộp báo cáo trước bảo vệ|Hồ sơ lưu chiểu/i })
                .first();
            if (await preDefCard.isVisible().catch(() => false)) {
                await preDefCard.click();
                await archiveActions.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
                summary.preDefenseSectionVisible = await archiveActions.isVisible().catch(() => false);
            }
        }
        if (!summary.preDefenseSectionVisible) {
            summary.pageTextSnippet = (await page.locator('body').innerText().catch(() => '')).slice(0, 1000);
        }

        const fullBodyText = await page.locator('body').innerText().catch(() => '');
        if (/Đạt đánh giá tiến độ|Chờ lập Phiếu nhận xét|BM03_PASSED/i.test(fullBodyText)) {
            summary.bm03PassedVisible = true;
            summary.bm03AckCompleted = true;
        }

        // Expand any collapsed sections in DoneWorkItemsSection (e.g., "Hồ sơ lưu chiểu & Tài liệu nộp" or "Đã hoàn thành")
        const doneHeaders = page.locator('.ant-collapse-header, button, [role="button"]').filter({ hasText: /Đã hoàn thành|Hồ sơ lưu chiểu|Báo cáo tốt nghiệp/i });
        const dhCount = await doneHeaders.count();
        for (let i = 0; i < dhCount; i++) {
            const hdr = doneHeaders.nth(i);
            if (await hdr.isVisible().catch(() => false)) {
                await hdr.click().catch(() => {});
                await page.waitForTimeout(400);
            }
        }

        const afterExpandText = await page.locator('body').innerText().catch(() => '');
        if (/23_TaGiaBao_D22CNTT04_BaoCao\.pdf/i.test(afterExpandText)) {
            summary.pdfUploaded = true;
            summary.uploadedFilesVisible.push('23_TaGiaBao_D22CNTT04_BaoCao.pdf');
        }
        if (/23_TaGiaBao_D22CNTT04_BaoCao\.docx/i.test(afterExpandText)) {
            summary.docxUploaded = true;
            summary.uploadedFilesVisible.push('23_TaGiaBao_D22CNTT04_BaoCao.docx');
        }

        // Also check /student/dashboard if files weren't listed in DoneWorkItemsSection
        if (!summary.pdfUploaded || !summary.docxUploaded) {
            await page.goto(`${BASE_URL}/student/dashboard`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(1500);
            await selectHK2SemesterIfPresent(page);
            await page.waitForTimeout(1000);
            tracker.uiFindings.push(...(await auditPageUI(page, 'StudentDashboardVerify')));
            const dashText = await page.locator('body').innerText().catch(() => '');
            if (/23_TaGiaBao_D22CNTT04_BaoCao\.pdf/i.test(dashText) && !summary.uploadedFilesVisible.includes('23_TaGiaBao_D22CNTT04_BaoCao.pdf')) {
                summary.pdfUploaded = true;
                summary.uploadedFilesVisible.push('23_TaGiaBao_D22CNTT04_BaoCao.pdf');
            }
            if (/23_TaGiaBao_D22CNTT04_BaoCao\.docx/i.test(dashText) && !summary.uploadedFilesVisible.includes('23_TaGiaBao_D22CNTT04_BaoCao.docx')) {
                summary.docxUploaded = true;
                summary.uploadedFilesVisible.push('23_TaGiaBao_D22CNTT04_BaoCao.docx');
            }
            summary.dashboardTextSnippet = dashText.slice(0, 1200);
        }

        if (summary.preDefenseSectionVisible) {
            tracker.uiFindings.push(...(await auditPageUI(page, 'StudentPreDefenseSection')));

            const openModalBtn = archiveActions.getByRole('button', { name: /Nộp báo cáo trước bảo vệ|Bổ sung tài liệu ngay/i }).first();
            await openModalBtn.waitFor({ state: 'visible', timeout: 8000 });
            await openModalBtn.click();
            await page.waitForTimeout(800);

            const archiveModal = page.locator('.ant-modal').filter({ hasText: /Nộp & Cập Nhật Hồ Sơ Lưu Chiểu/i }).first();
            await archiveModal.waitFor({ state: 'visible', timeout: 10000 });
            tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveSubmissionModal')));

            // Upload PDF (only if not already uploaded)
            const initialModalText = await archiveModal.innerText().catch(() => '');
            if (!/23_TaGiaBao_D22CNTT04_BaoCao\.pdf/i.test(initialModalText)) {
                const pdfInput = archiveModal.locator('input[type="file"][accept*=".pdf"]').first();
                await pdfInput.setInputFiles(PDF_PATH);
                await archiveModal.locator('text=23_TaGiaBao_D22CNTT04_BaoCao.pdf').waitFor({ state: 'visible', timeout: 20000 }).catch(() => {
                    summary.notes.push('PDF filename not visible in modal within 20s.');
                });
                await page.waitForTimeout(1000);
            } else {
                summary.notes.push('PDF already present in modal.');
            }

            // Upload DOCX (only if not already uploaded)
            const midModalText = await archiveModal.innerText().catch(() => '');
            if (!/23_TaGiaBao_D22CNTT04_BaoCao\.docx/i.test(midModalText)) {
                const docxInput = archiveModal.locator('input[type="file"][accept*=".docx"]').first();
                await docxInput.setInputFiles(DOCX_PATH);
                await archiveModal.locator('text=23_TaGiaBao_D22CNTT04_BaoCao.docx').waitFor({ state: 'visible', timeout: 20000 }).catch(() => {
                    summary.notes.push('DOCX filename not visible in modal within 20s.');
                });
                await page.waitForTimeout(1000);
            } else {
                summary.notes.push('DOCX already present in modal.');
            }

            // Wait for 2 / 2 mục bắt buộc
            await archiveModal.locator('text=2 / 2 mục bắt buộc').waitFor({ state: 'visible', timeout: 15000 }).catch(() => {
                summary.notes.push('Checklist did not show 2 / 2 mục bắt buộc within 15s.');
            });

            const modalText = await archiveModal.innerText().catch(() => '');
            summary.modalTextSnippet = modalText.slice(0, 1200);
            summary.pdfUploaded = /23_TaGiaBao_D22CNTT04_BaoCao\.pdf/i.test(modalText) || /Báo cáo PDF/i.test(modalText);
            summary.docxUploaded = /23_TaGiaBao_D22CNTT04_BaoCao\.docx/i.test(modalText) || /Báo cáo Word/i.test(modalText);
            if (/23_TaGiaBao_D22CNTT04_BaoCao\.pdf/i.test(modalText)) {
                summary.uploadedFilesVisible.push('23_TaGiaBao_D22CNTT04_BaoCao.pdf');
            }
            if (/23_TaGiaBao_D22CNTT04_BaoCao\.docx/i.test(modalText)) {
                summary.uploadedFilesVisible.push('23_TaGiaBao_D22CNTT04_BaoCao.docx');
            }

            // Wait for Hoàn tất nộp hồ sơ button to become enabled
            const finalizeBtn = archiveModal.getByRole('button', { name: /Hoàn tất nộp hồ sơ/i }).first();
            if (await finalizeBtn.isVisible().catch(() => false)) {
                for (let w = 0; w < 15; w++) {
                    if (!(await finalizeBtn.isDisabled().catch(() => true))) break;
                    await page.waitForTimeout(1000);
                }
                const stillDisabled = await finalizeBtn.isDisabled().catch(() => true);
                if (!stillDisabled) {
                    await finalizeBtn.click();
                    summary.finalizeClicked = true;
                    await page.waitForTimeout(2500);

                    const successBanner = archiveModal.locator('text=Đã ghi nhận đủ tài liệu trước bảo vệ').first();
                    summary.finalizeSuccessVisible = await successBanner.isVisible().catch(() => false);
                    if (!summary.finalizeSuccessVisible) {
                        const bodyMsg = await page.locator('.ant-message').innerText().catch(() => '');
                        if (/Đã hoàn tất nộp đủ tài liệu/i.test(bodyMsg)) {
                            summary.finalizeSuccessVisible = true;
                        }
                    }
                    tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveSubmissionModalAfterFinalize')));
                } else {
                    summary.notes.push('Hoàn tất nộp hồ sơ button remained disabled after 15s.');
                }
            } else {
                summary.notes.push('Hoàn tất nộp hồ sơ button was not visible.');
            }
        } else {
            summary.notes.push('StudentArchiveActions not visible on /student/submissions?work=PRE_DEFENSE.');
        }

        summary.finalUrl = page.url();
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/SCRIPT] ${err.message}`);
        summary.error = err.message;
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
        console.log('=== PHASE 4 STUDENT PRE-DEFENSE SUMMARY ===');
        console.log(JSON.stringify({ summary, consoleErrors: tracker.consoleErrors, pageErrors: tracker.pageErrors, httpErrors: tracker.httpErrors, uiFindings: tracker.uiFindings }, null, 2));
        await browser.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

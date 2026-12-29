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

const WORD_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_BaoCao.docx');
const PDF_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_BaoCao.pdf');
const PPTX_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_ThuyetTrinh.pptx');
const DEMO_VIDEO_MP4_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/23_TaGiaBao_D22CNTT04_VideoDemo.mp4');
const DEMO_VIDEO_FALLBACK_HTTPS = 'https://drive.google.com/file/d/23_TaGiaBao_D22CNTT04_VideoDemo_mp4/view';
const SOURCE_CODE_URL = 'https://github.com/tdmu-vcns/datn-tagiabao-e2e';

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
        phase: 'Phase 6 - Step 1: Check Published Grade & Upload Post-Defense Archive',
    });

    const summary = {
        gradeUrl: '',
        grade86Visible: false,
        gradeTextSnippet: '',
        submissionsUrl: '',
        archiveActionsVisible: false,
        modalOpened: false,
        reportPdfUploaded: false,
        reportWordUploaded: false,
        slidePptxUploaded: false,
        demoVideoMp4InputExists: false,
        demoVideoLinkSaved: false,
        sourceCodeUrlSaved: false,
        checklistText: '',
        finalizeClicked: false,
        finalizeSuccessVisible: false,
        resultingStatusText: '',
        notes: [],
    };

    try {
        // 1. Login via UI
        await loginStudentUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentDashboardAfterLogin')));

        // 2. Visit /student/grades and verify 8.6 is visible
        await page.goto(`${BASE_URL}/student/grades`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('h1, h2, .ant-card, .ant-statistic', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1200);

        summary.gradeUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentGradesPage')));

        const gradesBodyText = await page.locator('body').innerText().catch(() => '');
        summary.grade86Visible = /\b8[.,]6\b/.test(gradesBodyText);
        summary.gradeTextSnippet = gradesBodyText.slice(0, 1000);

        // 3. Navigate to /student/submissions?work=SUBMIT_ARCHIVE
        await page.goto(`${BASE_URL}/student/submissions?work=SUBMIT_ARCHIVE`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="student-archive-actions"], .ant-card, h1, h2', { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        await page.waitForTimeout(1500);

        summary.submissionsUrl = page.url();
        tracker.uiFindings.push(...(await auditPageUI(page, 'StudentSubmissionsArchive')));

        const archiveActions = page.locator('[data-testid="student-archive-actions"]').first();
        summary.archiveActionsVisible = await archiveActions.isVisible().catch(() => false);

        if (!summary.archiveActionsVisible) {
            const archiveCard = page
                .locator('button, [role="button"], .ant-card, div')
                .filter({ hasText: /Nộp lưu chiểu|Lưu chiểu sau bảo vệ|Hồ sơ lưu chiểu/i })
                .first();
            if (await archiveCard.isVisible().catch(() => false)) {
                await archiveCard.click();
                await archiveActions.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
                summary.archiveActionsVisible = await archiveActions.isVisible().catch(() => false);
            }
        }

        if (!summary.archiveActionsVisible) {
            throw new Error('StudentArchiveActions not visible on /student/submissions?work=SUBMIT_ARCHIVE');
        }

        // Open ArchiveSubmissionModal via "Cổng nộp 4 tệp chi tiết" or "Bổ sung tài liệu ngay"
        const openModalBtn = archiveActions
            .getByRole('button', { name: /Cổng nộp 4 tệp chi tiết|Bổ sung tài liệu ngay/i })
            .first();
        await openModalBtn.waitFor({ state: 'visible', timeout: 8000 });
        await openModalBtn.click();
        await page.waitForTimeout(800);

        const archiveModal = page.locator('.ant-modal').filter({ hasText: /Nộp & Cập Nhật Hồ Sơ Lưu Chiểu/i }).first();
        await archiveModal.waitFor({ state: 'visible', timeout: 10000 });
        summary.modalOpened = true;
        tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveSubmissionModal')));

        // Wait for dossier to load inside modal
        await archiveModal.locator('text=Báo cáo tốt nghiệp (PDF)').waitFor({ state: 'visible', timeout: 15000 });
        await page.waitForTimeout(800);

        // 4a. Upload REPORT_PDF
        const pdfInput = archiveModal.locator('input[type="file"][accept*=".pdf"]').first();
        await pdfInput.setInputFiles(PDF_PATH);
        await archiveModal.locator('text=23_TaGiaBao_D22CNTT04_BaoCao.pdf').waitFor({ state: 'visible', timeout: 25000 }).catch(() => {
            summary.notes.push('REPORT_PDF filename not visible in modal within 25s.');
        });
        await page.waitForTimeout(1200);
        summary.reportPdfUploaded = /23_TaGiaBao_D22CNTT04_BaoCao\.pdf/i.test(await archiveModal.innerText().catch(() => ''));

        // 4b. Upload REPORT_WORD
        const docxInput = archiveModal.locator('input[type="file"][accept*=".docx"]').first();
        await docxInput.setInputFiles(WORD_PATH);
        await archiveModal.locator('text=23_TaGiaBao_D22CNTT04_BaoCao.docx').waitFor({ state: 'visible', timeout: 25000 }).catch(() => {
            summary.notes.push('REPORT_WORD filename not visible in modal within 25s.');
        });
        await page.waitForTimeout(1200);
        summary.reportWordUploaded = /23_TaGiaBao_D22CNTT04_BaoCao\.docx/i.test(await archiveModal.innerText().catch(() => ''));

        // 4c. Upload SLIDE_PPTX
        const pptxInput = archiveModal.locator('input[type="file"][accept*=".pptx"]').first();
        await pptxInput.setInputFiles(PPTX_PATH);
        await archiveModal.locator('text=23_TaGiaBao_D22CNTT04_ThuyetTrinh.pptx').waitFor({ state: 'visible', timeout: 25000 }).catch(() => {
            summary.notes.push('SLIDE_PPTX filename not visible in modal within 25s.');
        });
        await page.waitForTimeout(1200);
        summary.slidePptxUploaded = /23_TaGiaBao_D22CNTT04_ThuyetTrinh\.pptx/i.test(await archiveModal.innerText().catch(() => ''));

        // 4d. Check DEMO_VIDEO: is there an mp4 file input or only an HTTPS link input?
        const mp4InputCount = await archiveModal.locator('input[type="file"][accept*="mp4"], input[type="file"][accept*="video"]').count();
        summary.demoVideoMp4InputExists = mp4InputCount > 0;
        if (mp4InputCount > 0) {
            await archiveModal.locator('input[type="file"][accept*="mp4"], input[type="file"][accept*="video"]').first().setInputFiles(DEMO_VIDEO_MP4_PATH);
            await page.waitForTimeout(1500);
        } else {
            tracker.uiFindings.push(
                '[UI/LAYOUT] (ArchiveSubmissionModal) DEMO_VIDEO slot only accepts an external HTTPS URL input ("Video Demo sản phẩm (Link HTTPS)"); there is no <input type="file"> to upload a local .mp4 file such as 23_TaGiaBao_D22CNTT04_VideoDemo.mp4.'
            );
            const demoInput = archiveModal.locator('input[placeholder*="youtube.com"], input[placeholder*="drive.google.com"]').first();
            await demoInput.waitFor({ state: 'visible', timeout: 5000 });
            await demoInput.fill(DEMO_VIDEO_FALLBACK_HTTPS);
            const saveVideoBtn = archiveModal.getByRole('button', { name: /Lưu link video|Cập nhật link/i }).first();
            await saveVideoBtn.click();
            await page.waitForTimeout(1800);
            summary.demoVideoLinkSaved = true;
        }

        // 4e. Enter sourceCodeUrl and save
        const sourceInput = archiveModal.locator('input[placeholder*="github.com"]').first();
        await sourceInput.waitFor({ state: 'visible', timeout: 5000 });
        await sourceInput.fill(SOURCE_CODE_URL);
        const saveSourceBtn = archiveModal.getByRole('button', { name: /Lưu đường dẫn mã nguồn|Cập nhật mã nguồn/i }).first();
        await saveSourceBtn.click();
        await page.waitForTimeout(1800);
        summary.sourceCodeUrlSaved = true;

        // Check checklist progress
        const modalTextBeforeFinalize = await archiveModal.innerText().catch(() => '');
        const checklistMatch = modalTextBeforeFinalize.match(/\d+\s*\/\s*\d+\s*mục bắt buộc/i);
        summary.checklistText = checklistMatch ? checklistMatch[0] : '';

        // 4f. Click "Hoàn tất nộp hồ sơ"
        const finalizeBtn = archiveModal.getByRole('button', { name: /Hoàn tất nộp hồ sơ/i }).first();
        await finalizeBtn.waitFor({ state: 'visible', timeout: 8000 });
        for (let w = 0; w < 10; w++) {
            if (!(await finalizeBtn.isDisabled().catch(() => true))) break;
            await page.waitForTimeout(800);
        }
        await finalizeBtn.click();
        summary.finalizeClicked = true;
        await page.waitForTimeout(2500);

        const msgText = await page.locator('.ant-message').innerText().catch(() => '');
        if (/Đã hoàn tất nộp đủ hồ sơ lưu chiểu chính thức/i.test(msgText)) {
            summary.finalizeSuccessVisible = true;
        }

        // 5. Verify archive status after submission
        await page.waitForTimeout(1200);
        const viewStatusBtn = archiveActions.getByRole('button', { name: /Xem tình trạng lưu chiểu/i }).first();
        if (await viewStatusBtn.isVisible().catch(() => false)) {
            await viewStatusBtn.click();
            await page.waitForTimeout(800);
            const statusModal = page.locator('.ant-modal').filter({ hasText: /Tình Trạng Tiếp Nhận Hồ Sơ Lưu Chiểu/i }).first();
            if (await statusModal.isVisible().catch(() => false)) {
                tracker.uiFindings.push(...(await auditPageUI(page, 'ArchiveStatusDetailModal')));
                summary.resultingStatusText = (await statusModal.innerText().catch(() => '')).slice(0, 800);
                const closeBtn = statusModal.getByRole('button', { name: /Đóng/i }).first();
                await closeBtn.click().catch(() => {});
                await page.waitForTimeout(400);
            }
        } else {
            summary.resultingStatusText = (await page.locator('body').innerText().catch(() => '')).slice(0, 800);
        }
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
        console.log('=== PHASE 6 STUDENT ARCHIVE SUMMARY ===');
        console.log(
            JSON.stringify(
                {
                    summary,
                    consoleErrors: tracker.consoleErrors,
                    pageErrors: tracker.pageErrors,
                    httpErrors: tracker.httpErrors,
                    uiFindings: tracker.uiFindings,
                },
                null,
                2
            )
        );
        await browser.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});

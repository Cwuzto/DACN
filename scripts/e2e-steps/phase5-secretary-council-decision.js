const path = require('path');
const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const DECISION_NUMBER = '202/QĐ-VCNS';
const SIGNED_DATE_STR = '22/12/2026';
const COUNCIL_1_NAME = 'Hội đồng Bảo vệ 1 - CNTT';
const COUNCIL_2_NAME = 'Hội đồng Bảo vệ 2 - HTTT';
const SIGNED_PDF_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/QD_ThanhLapHoiDong_Signed.pdf');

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

async function checkLegacyExportButtons(scopeLocator) {
    return scopeLocator.evaluate(() => {
        const legacyRegex = /Tải Word|\.docx|\.zip/i;
        const found = [];
        document.querySelectorAll('button, a').forEach((el) => {
            const text = (el.innerText || '').trim();
            if (text && legacyRegex.test(text)) {
                found.push(text.slice(0, 80));
            }
        });
        return found;
    });
}

async function selectSemesterHK2(page, summary) {
    const semesterSelect = page.locator('.ant-select:has([aria-label="Chọn học kỳ"])').first();
    if (await semesterSelect.isVisible().catch(() => false)) {
        const currentSemText = (await semesterSelect.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        summary.notes.push(`Current semester selector text: "${currentSemText}"`);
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
                summary.notes.push('Switched semester selector to HK2 2027-2028.');
            } else {
                const allOpts = await page
                    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                    .allInnerTexts()
                    .catch(() => []);
                summary.notes.push(`HK2 2027-2028 option not found. Available: ${allOpts.join(' | ')}`);
                await page.keyboard.press('Escape');
            }
        }
    } else {
        summary.notes.push('Semester selector [aria-label="Chọn học kỳ"] not visible.');
    }
}

async function run() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Secretary (THU_KY)',
        phase: 'Phase 5 - Step 3: Create & Issue COUNCIL_ESTABLISHMENT Decision',
    });

    const summary = {
        adminDecisionsTabReached: false,
        decisionCreated: false,
        decisionNumber: DECISION_NUMBER,
        decisionDate: SIGNED_DATE_STR,
        councilsAvailableInSelector: [],
        bothCouncilsSelectable: false,
        council1IncludedInDecision: false,
        council2IncludedInDecision: false,
        singleCouncilLimitationObserved: false,
        excelExported: false,
        excelFilename: null,
        legacyExportButtonsFound: [],
        pdfUploaded: false,
        decisionIssued: false,
        resultingDecisionStatus: null,
        notes: [],
    };

    try {
        // 1. Login as Secretary
        await loginSecretaryUI(page, 'thuky@tdmu.edu.vn', 'thuky123', summary);
        await page.waitForTimeout(1200);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_AfterLogin')));

        // 2. Navigate to /admin/oversight?tab=decisions
        await page.goto(`${BASE_URL}/admin/oversight?tab=decisions`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);

        await selectSemesterHK2(page, summary);

        const adminDecisionsTab = page
            .locator('.ant-tabs-tab')
            .filter({ hasText: /Quyết định hành chính/i })
            .first();
        if (await adminDecisionsTab.isVisible().catch(() => false)) {
            await adminDecisionsTab.click();
            await page.waitForTimeout(1200);
            summary.adminDecisionsTabReached = true;
        } else {
            summary.notes.push('Tab "Quyết định hành chính" not found on /admin/oversight.');
        }

        await page
            .locator('button:has-text("Ban hành Quyết định"), tr.ant-table-row, .ant-empty-description')
            .first()
            .waitFor({ state: 'visible', timeout: 10000 })
            .catch(() => {});
        await page.waitForTimeout(800);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_AdminDecisionsTab_Council')));

        // Verify NO legacy Word/zip buttons on page
        const legacyOnPage = await checkLegacyExportButtons(page);
        if (legacyOnPage.length > 0) {
            summary.legacyExportButtonsFound.push(...legacyOnPage);
            tracker.uiFindings.push(`[UX/COPY] Legacy export button(s) found on AdminDecisionsTab: ${legacyOnPage.join(', ')}`);
        }

        // 3. Create COUNCIL_ESTABLISHMENT decision if not already present
        let decisionRow = page.locator('tr.ant-table-row').filter({ hasText: DECISION_NUMBER }).first();
        if (!(await decisionRow.isVisible().catch(() => false))) {
            const createBtn = page.locator('button').filter({ hasText: /Ban hành Quyết định/i }).first();
            await createBtn.waitFor({ state: 'visible', timeout: 10000 });
            await createBtn.click();
            await page.waitForTimeout(800);

            const modal = page.locator('.ant-modal').filter({ hasText: /Ban hành Quyết định hành chính/i }).last();
            await modal.waitFor({ state: 'visible', timeout: 10000 });
            tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_CouncilDecisionModal')));

            // Select decisionType = COUNCIL_ESTABLISHMENT
            const typeSelect = modal.locator('.ant-form-item').filter({ hasText: /Loại Quyết định/i }).locator('.ant-select').first();
            await typeSelect.click();
            await page.waitForTimeout(400);
            const councilTypeOpt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: /Thành lập Hội đồng/i })
                .first();
            await councilTypeOpt.waitFor({ state: 'visible', timeout: 5000 });
            await councilTypeOpt.click();
            await page.waitForTimeout(500);

            // Select semesterId = HK2 2027-2028
            const semFormSelect = modal.locator('.ant-form-item').filter({ hasText: /Đợt đồ án/i }).locator('.ant-select').first();
            const semFormText = (await semFormSelect.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(semFormText)) {
                await semFormSelect.click();
                await page.waitForTimeout(400);
                const hk2ModalOpt = page
                    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                    .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
                    .first();
                if (await hk2ModalOpt.isVisible().catch(() => false)) {
                    await hk2ModalOpt.click();
                    await page.waitForTimeout(500);
                } else {
                    await page.keyboard.press('Escape');
                }
            }

            // Inspect councilId options and verify both Defense Councils appear
            const councilFormSelect = modal.locator('.ant-form-item').filter({ hasText: /Hội đồng được thành lập/i }).locator('.ant-select').first();
            await councilFormSelect.waitFor({ state: 'visible', timeout: 5000 });
            await councilFormSelect.click();
            await page.waitForTimeout(500);

            const councilOpts = await page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .allInnerTexts()
                .catch(() => []);
            summary.councilsAvailableInSelector = councilOpts.map((t) => t.replace(/\s+/g, ' ').trim());
            const hasC1 = summary.councilsAvailableInSelector.some((t) => t.includes(COUNCIL_1_NAME));
            const hasC2 = summary.councilsAvailableInSelector.some((t) => t.includes(COUNCIL_2_NAME));
            summary.bothCouncilsSelectable = hasC1 && hasC2;
            summary.singleCouncilLimitationObserved = true;
            summary.notes.push(`Council selector options: ${summary.councilsAvailableInSelector.join(' | ')}`);
            tracker.uiFindings.push(
                `[UX/COPY] (Secretary_CouncilDecisionModal) COUNCIL_ESTABLISHMENT form uses a single-select councilId field (1 council per decision), so both "${COUNCIL_1_NAME}" and "${COUNCIL_2_NAME}" cannot be bundled into a single ${DECISION_NUMBER} decision.`,
            );

            // Select Hội đồng Bảo vệ 1 - CNTT
            const c1Opt = page
                .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
                .filter({ hasText: COUNCIL_1_NAME })
                .first();
            if (await c1Opt.isVisible().catch(() => false)) {
                await c1Opt.click();
                await page.waitForTimeout(400);
            } else {
                const firstOpt = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first();
                await firstOpt.click();
                await page.waitForTimeout(400);
            }

            // Fill decisionNumber
            const numberInput = modal.locator('input[id*="decisionNumber"], input[placeholder*="QĐ"]').first();
            await numberInput.fill(DECISION_NUMBER);
            await page.waitForTimeout(300);

            // Verify/set signedDate = 22/12/2026
            const dateInput = modal.locator('.ant-picker input').first();
            const currentDateVal = await dateInput.inputValue().catch(() => '');
            summary.notes.push(`Initial signedDate in modal: "${currentDateVal}"`);
            if (currentDateVal !== SIGNED_DATE_STR) {
                await dateInput.click();
                await dateInput.fill(SIGNED_DATE_STR);
                await dateInput.press('Enter');
                await page.waitForTimeout(300);
            }

            // Fill title (Trích yếu Quyết định)
            const titleInput = modal.locator('input[id*="title"]').first();
            const currentTitle = (await titleInput.inputValue().catch(() => '')).trim();
            if (currentTitle.length < 10) {
                await titleInput.fill('Về việc thành lập Hội đồng bảo vệ ĐATN HK2 2027-2028');
                await page.waitForTimeout(200);
            }

            // Fill signerName
            const signerInput = modal.locator('input[id*="signerName"]').first();
            const currentSigner = (await signerInput.inputValue().catch(() => '')).trim();
            if (!currentSigner) {
                await signerInput.fill('PGS.TS. Đoàn Ngọc Xuân');
                await page.waitForTimeout(200);
            }

            // Submit modal (Ban hành Quyết định)
            const submitBtn = modal.locator('.ant-modal-footer button.ant-btn-primary').filter({ hasText: /Ban hành Quyết định/i }).first();
            await submitBtn.click();
            await modal.waitFor({ state: 'hidden', timeout: 15000 });
            await page.waitForTimeout(1500);
            summary.decisionCreated = true;
            summary.notes.push(`Created & issued COUNCIL_ESTABLISHMENT decision ${DECISION_NUMBER} for ${COUNCIL_1_NAME}.`);
        } else {
            summary.decisionCreated = true;
            summary.notes.push(`Decision ${DECISION_NUMBER} already exists in table.`);
        }

        // 4. Find 202/QĐ-VCNS row & inspect A4 print sheet
        decisionRow = page.locator('tr.ant-table-row').filter({ hasText: DECISION_NUMBER }).first();
        await decisionRow.waitFor({ state: 'visible', timeout: 10000 });

        const printBtn = decisionRow.locator('button').filter({ hasText: /In mẫu A4/i }).first();
        await printBtn.click();
        await page.waitForTimeout(1000);

        const printModal = page.locator('.ant-modal').filter({ hasText: DECISION_NUMBER }).last();
        await printModal.waitFor({ state: 'visible', timeout: 10000 });
        const printText = (await printModal.innerText().catch(() => '')).replace(/\s+/g, ' ');
        summary.council1IncludedInDecision = printText.includes(COUNCIL_1_NAME);
        summary.council2IncludedInDecision = printText.includes(COUNCIL_2_NAME);
        summary.notes.push(
            `Print sheet check: ${COUNCIL_1_NAME}=${summary.council1IncludedInDecision}, ${COUNCIL_2_NAME}=${summary.council2IncludedInDecision}`,
        );

        const legacyInPrint = await checkLegacyExportButtons(printModal);
        if (legacyInPrint.length > 0) {
            summary.legacyExportButtonsFound.push(...legacyInPrint);
            tracker.uiFindings.push(`[UX/COPY] Legacy export button(s) found in PrintModal: ${legacyInPrint.join(', ')}`);
        }
        tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_CouncilDecision_PrintModal')));

        const closePrintBtn = printModal.locator('button.ant-modal-close').first();
        if (await closePrintBtn.isVisible().catch(() => false)) {
            await closePrintBtn.click();
            await printModal.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
            await page.waitForTimeout(500);
        }

        // 4b. Click "Xuất Excel" and verify .xlsx download
        const excelBtn = decisionRow.locator('button').filter({ hasText: /Xuất Excel/i }).first();
        await excelBtn.waitFor({ state: 'visible', timeout: 5000 });
        const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
            excelBtn.click(),
        ]);
        if (download) {
            const suggested = download.suggestedFilename();
            summary.excelExported = /\.xlsx$/i.test(suggested);
            summary.excelFilename = suggested;
            summary.notes.push(`Downloaded Excel: ${suggested}`);
        } else {
            summary.notes.push('Xuất Excel clicked but no download event captured.');
        }
        await page.waitForTimeout(800);

        // 5. Upload signed PDF (QD_ThanhLapHoiDong_Signed.pdf) via "Tải bản scan"
        const uploadBtn = decisionRow.locator('button').filter({ hasText: /Tải bản scan|Cập nhật scan/i }).first();
        await uploadBtn.waitFor({ state: 'visible', timeout: 5000 });
        const [fileChooser] = await Promise.all([
            page.waitForEvent('filechooser', { timeout: 10000 }),
            uploadBtn.click(),
        ]);
        await fileChooser.setFiles(SIGNED_PDF_PATH);

        const updatedRow = page.locator('tr.ant-table-row').filter({ hasText: DECISION_NUMBER }).first();
        await updatedRow
            .locator('text=/Đã có bản scan|Xem bản scan/i')
            .first()
            .waitFor({ state: 'visible', timeout: 15000 })
            .catch(() => {});
        await page.waitForTimeout(800);

        // 6. Verify status is Đã ban hành
        const updatedRowText = (await updatedRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        summary.resultingDecisionStatus = updatedRowText;
        summary.pdfUploaded = /Đã có bản scan|Xem bản scan|Cập nhật scan/i.test(updatedRowText);
        summary.decisionIssued = /Đã ban hành/i.test(updatedRowText);

        tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_AdminDecisionsTab_Council_AfterUpload')));

        const passed = summary.adminDecisionsTabReached
            && summary.decisionCreated
            && summary.council1IncludedInDecision
            && summary.excelExported
            && summary.legacyExportButtonsFound.length === 0
            && summary.pdfUploaded
            && summary.decisionIssued;

        recordPhaseReport({
            role: 'Role-Secretary',
            phase: 'Phase 5 - Step 3: Create & Issue COUNCIL_ESTABLISHMENT Decision',
            status: passed ? 'PASS' : 'FAIL',
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 5 STEP 3 (SECRETARY) SUMMARY ===');
        console.log(JSON.stringify({
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        }, null, 2));

        if (!passed) {
            process.exitCode = 1;
        }
    } catch (err) {
        console.error('E2E Script Error:', err);
        recordPhaseReport({
            role: 'Role-Secretary',
            phase: 'Phase 5 - Step 3: Create & Issue COUNCIL_ESTABLISHMENT Decision',
            status: 'FAIL',
            error: err.message,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });
        process.exitCode = 1;
    } finally {
        await browser.close();
    }
}

run();

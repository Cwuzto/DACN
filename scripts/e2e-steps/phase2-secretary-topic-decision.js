const path = require('path');
const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_MSSV = '2224802010927';
const STUDENT_NAME = 'Tạ Gia Bảo';
const DECISION_NUMBER = '101/QĐ-VCNS';
const SIGNED_PDF_PATH = path.resolve(__dirname, '../../filebaocao/e2e_pack/QD_GiaoDeTai_Signed_RedStamp.pdf');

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
        phase: 'Phase 2 - Step 7: Topic Assignment Decision',
    });

    const summary = {
        dashboardChecked: false,
        dashboardKpis: [],
        decisionQueueReached: false,
        decisionCreated: false,
        decisionNumber: DECISION_NUMBER,
        excelExported: false,
        excelFilename: null,
        legacyExportButtonsFound: [],
        pdfUploaded: false,
        decisionIssued: false,
        issueButtonSeen: null,
        resultingDecisionStatus: null,
        resultingStudentStatus: null,
        notes: [],
    };

    try {
        // 1. Login as Secretary
        await loginSecretaryUI(page, 'thuky@tdmu.edu.vn', 'thuky123', summary);
        await page.waitForTimeout(1500);

        // 2. Check Secretary Dashboard (/lecturer/dashboard)
        if (!page.url().includes('/lecturer/dashboard')) {
            await page.goto(`${BASE_URL}/lecturer/dashboard`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(1500);
        }
        await page.locator('.ant-card, .ant-statistic, h1, h2').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(800);
        summary.dashboardChecked = page.url().includes('/lecturer/dashboard');

        const kpiTexts = await page.locator('.ant-statistic, .ant-card').evaluateAll((els) =>
            els
                .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim())
                .filter((t) => t.length > 0 && t.length < 180)
                .slice(0, 12),
        );
        summary.dashboardKpis = kpiTexts;
        tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_Dashboard')));

        // 3. Navigate to /lecturer/institute -> Quyết định tab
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

        await selectSemesterHK2(page, summary);

        const decisionTab = page.locator('.ant-tabs-tab').filter({ hasText: /Quyết định/i }).first();
        if (await decisionTab.isVisible().catch(() => false)) {
            await decisionTab.click();
            await page.waitForTimeout(1200);
            summary.decisionQueueReached = true;
        } else {
            summary.notes.push('Tab "Quyết định" not found on /lecturer/institute.');
        }

        await page.locator('tr.ant-table-row, .ant-empty-description').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(800);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_DecisionQueue')));

        // Verify no legacy Word/zip buttons on DecisionQueue
        const legacyOnQueue = await checkLegacyExportButtons(page);
        if (legacyOnQueue.length > 0) {
            summary.legacyExportButtonsFound.push(...legacyOnQueue);
            tracker.uiFindings.push(`[UX/COPY] Legacy export button(s) found on DecisionQueue: ${legacyOnQueue.join(', ')}`);
        }

        // 4. Create Topic Assignment Decision for Tạ Gia Bảo (2224802010927)
        const studentRow = page
            .locator('tr.ant-table-row')
            .filter({ hasText: STUDENT_MSSV })
            .first();

        if (await studentRow.isVisible().catch(() => false)) {
            const checkbox = studentRow.locator('input[type="checkbox"]').first();
            if (await checkbox.isVisible().catch(() => false)) {
                await checkbox.check();
                await page.waitForTimeout(400);
            }

            const createBtn = page
                .locator('button')
                .filter({ hasText: /Lập quyết định/i })
                .first();
            await createBtn.waitFor({ state: 'visible', timeout: 8000 });
            await createBtn.click();
            await page.waitForTimeout(1000);

            const editorModal = page.locator('.ant-modal').filter({ hasText: /Quyết định giao đề tài/i }).last();
            await editorModal.waitFor({ state: 'visible', timeout: 10000 });
            tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_DecisionEditorModal')));

            // Check legacy buttons inside editor modal
            const legacyInEditor = await checkLegacyExportButtons(editorModal);
            if (legacyInEditor.length > 0) {
                summary.legacyExportButtonsFound.push(...legacyInEditor);
                tracker.uiFindings.push(`[UX/COPY] Legacy export button(s) found in EditorModal: ${legacyInEditor.join(', ')}`);
            }

            // Fill decision number
            const numberInput = editorModal.locator('input[id*="decisionNumber"], input[placeholder*="QĐ"]').first();
            await numberInput.fill(DECISION_NUMBER);
            await page.waitForTimeout(300);

            // Verify decision date input is populated (defaults to today)
            const dateInput = editorModal.locator('.ant-picker input').first();
            const dateVal = await dateInput.inputValue().catch(() => '');
            summary.notes.push(`Decision date input value: "${dateVal}"`);

            // Test Xuất Excel download inside EditorModal
            const excelBtn = editorModal.locator('button').filter({ hasText: /Xuất Excel/i }).first();
            if (await excelBtn.isVisible().catch(() => false)) {
                const [download] = await Promise.all([
                    page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
                    excelBtn.click(),
                ]);
                if (download) {
                    const suggested = download.suggestedFilename();
                    summary.excelExported = /\.xlsx$/i.test(suggested);
                    summary.excelFilename = suggested;
                    summary.notes.push(`Downloaded Excel from EditorModal: ${suggested}`);
                } else {
                    summary.notes.push('Xuất Excel clicked in EditorModal but no download event captured.');
                }
                await page.waitForTimeout(600);
            }

            // Save as draft first so we can open DetailModal to upload signed PDF & issue
            const saveDraftBtn = editorModal.locator('button').filter({ hasText: /Lưu bản nháp/i }).first();
            await saveDraftBtn.waitFor({ state: 'visible', timeout: 8000 });
            await saveDraftBtn.click();
            await editorModal.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
            await page.waitForTimeout(1500);
            summary.decisionCreated = true;
            summary.notes.push(`Saved draft decision ${DECISION_NUMBER}.`);
        } else {
            summary.notes.push(`Student ${STUDENT_MSSV} not found in eligible table; checking if decision already exists in list.`);
        }

        // 5. Open the decision in TopicDecisionDetailModal
        let decisionRow = page
            .locator('tr.ant-table-row')
            .filter({ hasText: DECISION_NUMBER })
            .first();

        if (!(await decisionRow.isVisible().catch(() => false))) {
            // Fallback: pick first row in the decisions table if decision number differs
            decisionRow = page.locator('tr.ant-table-row').filter({ hasText: /QĐ|Bản nháp|Đã ban hành/i }).first();
        }

        if (await decisionRow.isVisible().catch(() => false)) {
            const viewBtn = decisionRow.locator('button').filter({ hasText: /Xem|Chi tiết|Mở/i }).first();
            if (await viewBtn.isVisible().catch(() => false)) {
                await viewBtn.click();
            } else {
                await decisionRow.click();
            }
            await page.waitForTimeout(1200);

            const detailModal = page.locator('.ant-modal').filter({ hasText: /Chi tiết Quyết định giao đề tài/i }).last();
            await detailModal.waitFor({ state: 'visible', timeout: 10000 });
            tracker.uiFindings.push(...(await auditPageUI(page, 'Secretary_DecisionDetailModal')));

            // Check legacy buttons in detail modal
            const legacyInDetail = await checkLegacyExportButtons(detailModal);
            if (legacyInDetail.length > 0) {
                summary.legacyExportButtonsFound.push(...legacyInDetail);
                tracker.uiFindings.push(`[UX/COPY] Legacy export button(s) found in DetailModal: ${legacyInDetail.join(', ')}`);
            }

            // If Excel wasn't tested yet, test Xuất danh sách Excel in DetailModal
            if (!summary.excelExported) {
                const detailExcelBtn = detailModal.locator('button').filter({ hasText: /Xuất danh sách Excel/i }).first();
                if (await detailExcelBtn.isVisible().catch(() => false)) {
                    const [download] = await Promise.all([
                        page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
                        detailExcelBtn.click(),
                    ]);
                    if (download) {
                        const suggested = download.suggestedFilename();
                        summary.excelExported = /\.xlsx$/i.test(suggested);
                        summary.excelFilename = suggested;
                        summary.notes.push(`Downloaded Excel from DetailModal: ${suggested}`);
                    }
                }
            }

            // Upload signed red-stamp PDF
            const fileInput = detailModal.locator('.ant-upload input[type="file"]').first();
            if ((await fileInput.count()) > 0) {
                await fileInput.setInputFiles(SIGNED_PDF_PATH);
                await page.waitForTimeout(2500);
                const viewScanBtn = detailModal.locator('button').filter({ hasText: /Xem bản scan|Cập nhật bản scan PDF/i }).first();
                await viewScanBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
                summary.pdfUploaded = await viewScanBtn.isVisible().catch(() => false);
                summary.notes.push(`Signed PDF upload result: ${summary.pdfUploaded ? 'Success (scan button visible)' : 'Uncertain'}`);
            } else {
                summary.notes.push('No file input found for uploading signed PDF in DetailModal.');
            }

            // Issue / Publish decision if Secretary has the button
            const publishBtn = detailModal.locator('button').filter({ hasText: /Ban hành Quyết định/i }).first();
            const hasPublishBtn = await publishBtn.isVisible().catch(() => false);
            const isPublishDisabled = hasPublishBtn ? await publishBtn.isDisabled().catch(() => true) : true;
            summary.issueButtonSeen = hasPublishBtn ? (isPublishDisabled ? 'visible-disabled' : 'visible-enabled') : 'not-visible';

            if (hasPublishBtn && !isPublishDisabled) {
                await publishBtn.click();
                await page.waitForTimeout(500);
                const popConfirmOk = page.locator('.ant-popconfirm button').filter({ hasText: /Ban hành ngay|Ban hành/i }).first();
                if (await popConfirmOk.isVisible().catch(() => false)) {
                    await popConfirmOk.click();
                    await page.waitForTimeout(2500);
                    summary.decisionIssued = true;
                    summary.notes.push('Clicked Ban hành Quyết định -> Ban hành ngay.');
                }
            } else {
                summary.notes.push(`Secretary issue button state: ${summary.issueButtonSeen}`);
            }

            // Close detail modal
            const closeBtn = detailModal.locator('button.ant-modal-close').first();
            if (await closeBtn.isVisible().catch(() => false)) {
                await closeBtn.click();
                await page.waitForTimeout(800);
            }
        } else {
            summary.notes.push(`Decision row ${DECISION_NUMBER} not visible in Decisions table.`);
        }

        // 6. Verify resulting status in Decisions table and Student progress/review tab
        await page.waitForTimeout(800);
        const updatedDecisionRow = page
            .locator('tr.ant-table-row')
            .filter({ hasText: DECISION_NUMBER })
            .first();
        if (await updatedDecisionRow.isVisible().catch(() => false)) {
            summary.resultingDecisionStatus = (await updatedDecisionRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        }

        // Also check Thẩm định or Tiến độ tab for Tạ Gia Bảo's status
        const progressTab = page.locator('.ant-tabs-tab').filter({ hasText: /Tiến độ|Sinh viên|Thẩm định/i }).first();
        if (await progressTab.isVisible().catch(() => false)) {
            await progressTab.click();
            await page.waitForTimeout(1200);
            const searchInput = page.locator('input[placeholder*="Tìm" i], input[placeholder*="MSSV" i]').first();
            if (await searchInput.isVisible().catch(() => false)) {
                await searchInput.fill(STUDENT_MSSV);
                await page.waitForTimeout(1000);
            }
            const stuRow = page.locator('tr.ant-table-row').filter({ hasText: STUDENT_MSSV }).first();
            if (await stuRow.isVisible().catch(() => false)) {
                summary.resultingStudentStatus = (await stuRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            }
        }

        recordPhaseReport({
            role: 'Role-Secretary',
            phase: 'Phase 2 - Step 7: Topic Assignment Decision',
            status: summary.decisionCreated && summary.excelExported && summary.pdfUploaded && summary.decisionIssued ? 'PASS' : 'PARTIAL',
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 2 STEP 7 (SECRETARY) SUMMARY ===');
        console.log(JSON.stringify({
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        }, null, 2));
    } catch (err) {
        console.error('E2E Script Error:', err);
        recordPhaseReport({
            role: 'Role-Secretary',
            phase: 'Phase 2 - Step 7: Topic Assignment Decision',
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

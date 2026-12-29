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

async function loginDirectorUI(page, email, password, summary) {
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
        roleName: 'Role-Director (GIAM_DOC_CHUONG_TRINH)',
        phase: 'Phase 2 - Step 8: Issue Topic Assignment Decision',
    });

    const summary = {
        decisionNumber: DECISION_NUMBER,
        decisionsTabReached: false,
        decisionFound: false,
        initialDecisionStatus: null,
        signedPdfPresent: false,
        issueButtonSeen: null,
        decisionIssued: false,
        resultingDecisionStatus: null,
        studentStatusTabChecked: null,
        resultingStudentStatus: null,
        notes: [],
    };

    try {
        // 1. Login as GĐCT HTTT (luanhnt@tdmu.edu.vn / GV004)
        await loginDirectorUI(page, 'luanhnt@tdmu.edu.vn', 'GV004', summary);
        await page.waitForTimeout(1200);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Director_AfterLogin')));

        // 2. Navigate to /lecturer/institute?tab=decisions
        await page.goto(`${BASE_URL}/lecturer/institute?tab=decisions`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);

        await selectSemesterHK2(page, summary);

        // Ensure Quyết định tab is active
        const decisionTab = page.locator('.ant-tabs-tab').filter({ hasText: /Quyết định/i }).first();
        if (await decisionTab.isVisible().catch(() => false)) {
            await decisionTab.click();
            await page.waitForTimeout(1200);
            summary.decisionsTabReached = true;
        } else {
            summary.notes.push('Tab "Quyết định" not found on /lecturer/institute.');
        }

        await page.locator('tr.ant-table-row, .ant-empty-description').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
        await page.waitForTimeout(800);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Director_DecisionsTab')));

        // 3. Find draft decision 101/QĐ-VCNS
        const decisionRow = page
            .locator('tr.ant-table-row')
            .filter({ hasText: DECISION_NUMBER })
            .first();

        if (await decisionRow.isVisible().catch(() => false)) {
            summary.decisionFound = true;
            summary.initialDecisionStatus = (await decisionRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();

            // Check if there is a direct "Ban hành" button on the row or if we open the detail modal
            const rowPublishBtn = decisionRow.locator('button').filter({ hasText: /Ban hành/i }).first();
            if (await rowPublishBtn.isVisible().catch(() => false) && !(await rowPublishBtn.isDisabled().catch(() => true))) {
                summary.issueButtonSeen = 'row-visible-enabled';
                await rowPublishBtn.click();
                await page.waitForTimeout(600);
                const popConfirmOk = page.locator('.ant-popconfirm button, .ant-modal-confirm button').filter({ hasText: /Ban hành ngay|Ban hành|Xác nhận|Đồng ý/i }).first();
                if (await popConfirmOk.isVisible().catch(() => false)) {
                    await popConfirmOk.click();
                    await page.waitForTimeout(2500);
                    summary.decisionIssued = true;
                    summary.notes.push('Issued via row Ban hành button + confirmation.');
                }
            } else {
                // Open detail modal
                const viewBtn = decisionRow.locator('button').filter({ hasText: /Xem|Chi tiết|Mở/i }).first();
                if (await viewBtn.isVisible().catch(() => false)) {
                    await viewBtn.click();
                } else {
                    await decisionRow.click();
                }
                await page.waitForTimeout(1200);

                const detailModal = page.locator('.ant-modal').filter({ hasText: /Quyết định giao đề tài/i }).last();
                await detailModal.waitFor({ state: 'visible', timeout: 10000 });
                tracker.uiFindings.push(...(await auditPageUI(page, 'Director_DecisionDetailModal')));

                const viewScanBtn = detailModal.locator('button').filter({ hasText: /Xem bản scan|Cập nhật bản scan PDF/i }).first();
                summary.signedPdfPresent = await viewScanBtn.isVisible().catch(() => false);

                const publishBtn = detailModal.locator('button').filter({ hasText: /Ban hành Quyết định|Ban hành/i }).first();
                const hasPublishBtn = await publishBtn.isVisible().catch(() => false);
                const isPublishDisabled = hasPublishBtn ? await publishBtn.isDisabled().catch(() => true) : true;
                summary.issueButtonSeen = hasPublishBtn ? (isPublishDisabled ? 'modal-visible-disabled' : 'modal-visible-enabled') : 'not-visible';

                if (hasPublishBtn && !isPublishDisabled) {
                    await publishBtn.click();
                    await page.waitForTimeout(600);
                    const popConfirmOk = page.locator('.ant-popconfirm button, .ant-modal-confirm button').filter({ hasText: /Ban hành ngay|Ban hành|Xác nhận|Đồng ý/i }).first();
                    if (await popConfirmOk.isVisible().catch(() => false)) {
                        await popConfirmOk.click();
                        await page.waitForTimeout(2500);
                        summary.decisionIssued = true;
                        summary.notes.push('Issued via DetailModal Ban hành Quyết định -> Ban hành ngay.');
                    } else {
                        // Maybe it didn't have a popconfirm and issued directly
                        await page.waitForTimeout(2000);
                        const modalTextAfter = (await detailModal.innerText().catch(() => '')).replace(/\s+/g, ' ');
                        if (/Đã ban hành|Đã công bố/i.test(modalTextAfter)) {
                            summary.decisionIssued = true;
                            summary.notes.push('Issued directly on Ban hành button click.');
                        } else {
                            summary.notes.push('Popconfirm not visible after clicking Ban hành Quyết định.');
                        }
                    }
                } else {
                    summary.notes.push(`Issue button not clickable: ${summary.issueButtonSeen}`);
                }

                // Close detail modal if still open
                const closeBtn = detailModal.locator('button.ant-modal-close').first();
                if (await closeBtn.isVisible().catch(() => false)) {
                    await closeBtn.click();
                    await page.waitForTimeout(800);
                }
            }
        } else {
            summary.notes.push(`Decision ${DECISION_NUMBER} not found in Decisions table.`);
        }

        // 4. Verify decision status updated to Đã ban hành / Đã công bố
        await page.waitForTimeout(1000);
        const updatedDecisionRow = page
            .locator('tr.ant-table-row')
            .filter({ hasText: DECISION_NUMBER })
            .first();
        if (await updatedDecisionRow.isVisible().catch(() => false)) {
            summary.resultingDecisionStatus = (await updatedDecisionRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            if (/Đã ban hành|Đã công bố/i.test(summary.resultingDecisionStatus)) {
                summary.decisionIssued = true;
            }
        }

        // 5. Verify Tạ Gia Bảo transitions to DECISION_ISSUED / Đang thực hiện
        const candidateTabs = [/Tiến độ/i, /Sinh viên/i, /Thẩm định/i];
        for (const tabRegex of candidateTabs) {
            const tabEl = page.locator('.ant-tabs-tab').filter({ hasText: tabRegex }).first();
            if (await tabEl.isVisible().catch(() => false)) {
                const tabName = (await tabEl.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
                await tabEl.click();
                await page.waitForTimeout(1200);
                const searchInput = page.locator('input[placeholder*="Tìm" i], input[placeholder*="MSSV" i]').first();
                if (await searchInput.isVisible().catch(() => false)) {
                    await searchInput.fill(STUDENT_MSSV);
                    await page.waitForTimeout(1000);
                }
                const stuRow = page.locator('tr.ant-table-row').filter({ hasText: STUDENT_MSSV }).first();
                if (await stuRow.isVisible().catch(() => false)) {
                    summary.studentStatusTabChecked = tabName;
                    summary.resultingStudentStatus = (await stuRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
                    tracker.uiFindings.push(...(await auditPageUI(page, `Director_StudentCheck_${tabName}`)));
                    break;
                }
            }
        }

        const passed = summary.decisionIssued
            && /Đã ban hành|Đã công bố/i.test(summary.resultingDecisionStatus || '')
            && /Đang thực hiện|Đã ban hành|DECISION_ISSUED/i.test(summary.resultingStudentStatus || '');

        recordPhaseReport({
            role: 'Role-Director',
            phase: 'Phase 2 - Step 8: Issue Topic Assignment Decision',
            status: passed ? 'PASS' : (summary.decisionIssued ? 'PARTIAL' : 'FAIL'),
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });

        console.log('=== PHASE 2 STEP 8 (DIRECTOR) SUMMARY ===');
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
            role: 'Role-Director',
            phase: 'Phase 2 - Step 8: Issue Topic Assignment Decision',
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

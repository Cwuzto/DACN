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

const STUDENT_NAME = 'Tạ Gia Bảo';
const STUDENT_CODE = '2224802010927';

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

async function ensureProgramMode(page, notes) {
    const programModeBtn = page
        .locator('.ant-segmented-item, [role="radio"], button')
        .filter({ hasText: /Điều hành chương trình/i })
        .first();
    if (await programModeBtn.isVisible().catch(() => false)) {
        await programModeBtn.click();
        await page.waitForTimeout(800);
        notes.push('Switched to Điều hành chương trình mode.');
    }
}

async function selectSemesterHK2(page, ariaLabel, notes) {
    const selectLocator = page.locator(`.ant-select:has([aria-label="${ariaLabel}"])`).first();
    if (!(await selectLocator.isVisible().catch(() => false))) {
        notes.push(`Semester selector [aria-label="${ariaLabel}"] not visible.`);
        return null;
    }
    const currentText = (await selectLocator.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (!/HK2.*2027-2028|Học kỳ 2.*2027-2028/i.test(currentText)) {
        await selectLocator.click();
        await page.waitForTimeout(400);
        const hk2Opt = page
            .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
            .filter({ hasText: /HK2.*2027-2028|Học kỳ 2.*2027-2028/i })
            .first();
        if (await hk2Opt.isVisible().catch(() => false)) {
            await hk2Opt.click();
            await page.waitForTimeout(1500);
            const updated = (await selectLocator.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            notes.push(`Switched semester [${ariaLabel}] to "${updated}"`);
            return updated;
        }
        await page.keyboard.press('Escape');
    }
    notes.push(`Semester [${ariaLabel}] already "${currentText}"`);
    return currentText;
}

async function extractStudentRowInfo(page) {
    const row = page.locator('tbody tr').filter({ hasText: STUDENT_CODE }).first();
    if (!(await row.isVisible().catch(() => false))) {
        return null;
    }
    const cells = await row.locator('td').allInnerTexts().catch(() => []);
    const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    return { rowText, cells: cells.map((c) => c.replace(/\s+/g, ' ').trim()) };
}

async function run() {
    const { browser, context, page, tracker } = await launchRoleBrowser({
        roleName: 'Role-Director (GIAM_DOC_CHUONG_TRINH)',
        phase: 'Phase 5 - Step 5: Approve PASSED & Publish Defense Results',
    });

    const summary = {
        directorUsed: null,
        studentFound: false,
        finalRoundedScore: null,
        rowDetailsBeforeApprove: null,
        approvedPassed: false,
        publishedResults: false,
        rowDetailsAfterPublish: null,
        verifiedPublishedStatus: false,
        notes: [],
        uiIssues: [],
    };

    try {
        let activeDirector = null;

        for (const cred of CANDIDATE_DIRECTORS) {
            summary.notes.push(`Trying login as ${cred.email}`);
            await loginDirectorUI(page, cred.email, cred.password, summary.notes);
            await ensureProgramMode(page, summary.notes);

            // 1. Check /admin/grading first to observe student score
            await page.goto(`${BASE_URL}/admin/grading`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(1500);
            await selectSemesterHK2(page, 'Chọn đợt học kỳ', summary.notes);

            const searchInput = page.locator('input[placeholder*="Tìm" i], input[aria-label*="Tìm" i]').first();
            if (await searchInput.isVisible().catch(() => false)) {
                await searchInput.fill(STUDENT_CODE);
                await page.waitForTimeout(800);
            }

            const rowInfo = await extractStudentRowInfo(page);
            if (!rowInfo) {
                summary.notes.push(`${cred.email} cannot see ${STUDENT_NAME} (${STUDENT_CODE}) on /admin/grading.`);
                await logoutViaUI(page, context);
                continue;
            }

            summary.studentFound = true;
            summary.rowDetailsBeforeApprove = rowInfo;
            // Extract score like 8.5, 9.0, etc. from cells
            for (const cell of rowInfo.cells) {
                const match = cell.match(/\b(\d{1,2}\.\d{1,2})\b/);
                if (match && parseFloat(match[1]) <= 10) {
                    summary.finalRoundedScore = match[1];
                    break;
                }
            }
            summary.notes.push(`Found ${STUDENT_NAME} on /admin/grading as ${cred.email}: ${rowInfo.rowText}`);
            summary.uiIssues.push(...(await auditPageUI(page, `grading-before-${cred.label}`)));

            // 2. If not already approved, go to /lecturer/institute?tab=decisions to approve PASSED
            if (!/Đã duyệt đạt|Đã công bố/i.test(rowInfo.rowText)) {
                await page.goto(`${BASE_URL}/lecturer/institute?tab=decisions`, { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(1500);
                await selectSemesterHK2(page, 'Chọn học kỳ', summary.notes);

                summary.uiIssues.push(...(await auditPageUI(page, `institute-decisions-${cred.label}`)));

                // Look for Tạ Gia Bảo row in DecisionQueue
                const decisionRow = page.locator('.ant-table-row, tr').filter({ hasText: STUDENT_NAME }).first();
                const approveBtn = decisionRow.getByRole('button', { name: /Phê duyệt kết quả/i }).first();

                if (!(await approveBtn.isVisible().catch(() => false))) {
                    summary.notes.push(`${cred.email} does not see "Phê duyệt kết quả" button for ${STUDENT_NAME} on /lecturer/institute?tab=decisions.`);
                    await logoutViaUI(page, context);
                    continue;
                }

                await approveBtn.click();
                await page.waitForTimeout(500);

                const modal = page.locator('.ant-modal').filter({ hasText: /Phê duyệt kết quả bảo vệ/i }).last();
                await modal.waitFor({ state: 'visible', timeout: 8000 });

                // Ensure "Đạt" (PASSED) is selected
                const passedRadio = modal.locator('label.ant-radio-wrapper').filter({ hasText: /^Đạt$/i }).first();
                if (await passedRadio.isVisible().catch(() => false)) {
                    await passedRadio.click();
                    await page.waitForTimeout(300);
                }

                const confirmBtn = modal.getByRole('button', { name: /Xác nhận phê duyệt/i }).first();
                await confirmBtn.click();
                await page.waitForTimeout(1800);
                summary.approvedPassed = true;
                summary.notes.push(`Approved PASSED for ${STUDENT_NAME} via /lecturer/institute?tab=decisions as ${cred.email}.`);
            } else {
                summary.approvedPassed = true;
                summary.notes.push(`${STUDENT_NAME} was already approved/published before this run.`);
            }

            activeDirector = cred;
            break;
        }

        if (!activeDirector) {
            throw new Error('Neither candidate director could find and approve Tạ Gia Bảo.');
        }

        summary.directorUsed = activeDirector.email;

        // 3. Navigate back to /admin/grading to publish defense results
        await page.goto(`${BASE_URL}/admin/grading`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        await selectSemesterHK2(page, 'Chọn đợt học kỳ', summary.notes);

        const pubRequests = [];
        page.on('request', (req) => {
            if (req.url().includes('/api/')) {
                pubRequests.push(`${req.method()} ${req.url()}`);
            }
        });

        const publishBtn = page.getByRole('button', { name: /Công bố kết quả học kỳ|Xem trước công bố kết quả/i }).first();
        if (await publishBtn.isVisible().catch(() => false)) {
            const btnText = (await publishBtn.innerText().catch(() => '')).trim();
            summary.notes.push(`Found publish button: "${btnText}"`);
            pubRequests.length = 0;
            await publishBtn.click();
            await page.waitForTimeout(1500);
            summary.notes.push(`URL after 1st click: ${page.url()}`);
            summary.notes.push(`API requests after 1st click: ${JSON.stringify(pubRequests)}`);

            const pubModal = page.locator('.ant-modal-wrap:visible .ant-modal, .ant-modal:visible').filter({ hasText: /Công bố kết quả bảo vệ học kỳ/i }).first();
            if (!(await pubModal.isVisible().catch(() => false))) {
                const wraps = await page.evaluate(() =>
                    Array.from(document.querySelectorAll('.ant-modal-wrap')).map((w) => ({
                        style: w.getAttribute('style'),
                        className: w.className,
                        text: (w.innerText || '').slice(0, 120),
                    }))
                );
                summary.notes.push(`Modal not visible after 1st click. Modal wraps: ${JSON.stringify(wraps)}`);
                await publishBtn.click();
                await page.waitForTimeout(1200);
                if (!(await pubModal.isVisible().catch(() => false))) {
                    const histBtn = page.getByRole('button', { name: /Lịch sử công bố/i }).first();
                    if (await histBtn.isVisible().catch(() => false)) {
                        await histBtn.click();
                        await page.waitForTimeout(800);
                        const histVisible = await page.locator('.ant-modal-wrap:visible .ant-modal').first().isVisible().catch(() => false);
                        summary.notes.push(`Diagnostic: Lịch sử công bố modal visible = ${histVisible}`);
                        if (histVisible) {
                            await page.keyboard.press('Escape');
                            await page.waitForTimeout(400);
                        }
                    }
                }
            }
            await pubModal.waitFor({ state: 'visible', timeout: 10000 });
            await page.waitForTimeout(1000);

            summary.uiIssues.push(...(await auditPageUI(page, `publish-modal-${activeDirector.label}`)));

            // Check if Tạ Gia Bảo is listed in the modal preview table
            const modalHasStudent = await pubModal.locator('tr').filter({ hasText: STUDENT_CODE }).first().isVisible().catch(() => false);
            summary.notes.push(`Publication modal lists ${STUDENT_NAME} (${STUDENT_CODE}): ${modalHasStudent}`);

            const noteInput = pubModal.locator('input[placeholder*="Công bố" i]').first();
            if (await noteInput.isVisible().catch(() => false)) {
                await noteInput.fill('Công bố chính thức kết quả bảo vệ HK2 2027-2028 (E2E Phase 5)');
            }

            const signAndPublishBtn = pubModal.getByRole('button', { name: /Ký.*công bố/i }).first();
            const isDisabled = await signAndPublishBtn.isDisabled().catch(() => true);
            if (!isDisabled) {
                await signAndPublishBtn.click();
                await page.waitForTimeout(2500);
                summary.publishedResults = true;
                summary.notes.push('Clicked "Ký & công bố" successfully.');
            } else {
                summary.notes.push('"Ký & công bố" button is disabled (possibly 0 eligible records or already published).');
                const closeBtn = pubModal.getByRole('button', { name: /Đóng/i }).first();
                if (await closeBtn.isVisible().catch(() => false)) {
                    await closeBtn.click();
                }
            }
        } else {
            summary.notes.push('"Công bố kết quả học kỳ" button not visible (possibly lacks RESULT_PUBLICATION_PUBLISH permission).');
        }

        // 4. Reload /admin/grading and verify Tạ Gia Bảo status is Đã công bố
        await page.goto(`${BASE_URL}/admin/grading`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        await selectSemesterHK2(page, 'Chọn đợt học kỳ', summary.notes);

        const searchInputAfter = page.locator('input[placeholder*="Tìm" i], input[aria-label*="Tìm" i]').first();
        if (await searchInputAfter.isVisible().catch(() => false)) {
            await searchInputAfter.fill(STUDENT_CODE);
            await page.waitForTimeout(800);
        }

        const afterInfo = await extractStudentRowInfo(page);
        summary.rowDetailsAfterPublish = afterInfo;
        if (afterInfo) {
            summary.verifiedPublishedStatus = /Đã công bố/i.test(afterInfo.rowText);
            if (!summary.finalRoundedScore) {
                for (const cell of afterInfo.cells) {
                    const match = cell.match(/\b(\d{1,2}\.\d{1,2})\b/);
                    if (match && parseFloat(match[1]) <= 10) {
                        summary.finalRoundedScore = match[1];
                        break;
                    }
                }
            }
            if (summary.verifiedPublishedStatus) {
                summary.publishedResults = true;
            }
        }

        summary.uiIssues.push(...(await auditPageUI(page, `grading-after-${activeDirector.label}`)));
    } catch (err) {
        summary.notes.push(`ERROR: ${err.message}`);
        tracker.pageErrors.push({ url: page.url(), message: err.message });
    } finally {
        tracker.uiFindings.push(...summary.uiIssues);
        recordPhaseReport({
            roleName: tracker.roleName,
            phase: tracker.phase,
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });
        console.log('=== PHASE 5 STEP 5 SUMMARY ===');
        console.log(JSON.stringify(summary, null, 2));
        console.log(`Console errors: ${tracker.consoleErrors.length}, Page errors: ${tracker.pageErrors.length}, HTTP >=400 errors: ${tracker.httpErrors.length}, UI findings: ${tracker.uiFindings.length}`);
        await browser.close();
    }
}

run().catch((e) => {
    console.error(e);
    process.exit(1);
});

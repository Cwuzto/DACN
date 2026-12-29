const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_MSSV = '2224802010927';
const FINAL_COMMENT =
    'Sinh viên hoàn thành đầy đủ các mốc tiến độ, sản phẩm và báo cáo đạt yêu cầu chuyển sang đánh giá BM04.';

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
        phase: 'Phase 3 - Step 4: Submit BM03 Final Checkpoint (CONTINUE_TO_BM04) & Sign BM03',
    });

    const summary = {
        finalSubmitted: false,
        alreadySubmitted: false,
        advisorSignedWholeBm03: false,
        alreadySignedWholeBm03: false,
        finalTagText: null,
        studentStatusBadge: null,
        wholeBm03SignText: null,
        commentsSaved: null,
        notes: [],
    };

    try {
        // 1. Log in via UI
        await loginAdvisorUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'AdvisorDashboardAfterLogin')));

        // 2. Navigate to /lecturer/students -> select Tạ Gia Bảo -> /lecturer/progress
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

        const bm03CardBtn = page
            .locator('#guidance-form-card-BM03 button, button:has-text("Theo dõi tiến độ"), button:has-text("Mở tiến độ")')
            .first();
        if (await bm03CardBtn.isVisible().catch(() => false)) {
            await bm03CardBtn.click();
            await page.waitForURL('**/lecturer/progress*', { timeout: 15000 }).catch(() => {});
        }

        if (!page.url().includes('/lecturer/progress')) {
            await page.goto(`${BASE_URL}/lecturer/progress`, { waitUntil: 'domcontentloaded' });
        }
        await page.waitForTimeout(1200);

        // Ensure Tạ Gia Bảo is selected
        const headerHasStudent = await page
            .locator('main, #root')
            .first()
            .innerText()
            .then((t) => t.includes(STUDENT_MSSV))
            .catch(() => false);
        if (!headerHasStudent) {
            const studentListItem = page
                .locator('div, li, tr, button')
                .filter({ hasText: STUDENT_MSSV })
                .first();
            if (await studentListItem.isVisible().catch(() => false)) {
                await studentListItem.click();
                await page.waitForTimeout(1000);
            }
        }

        // 3. Locate Final Stage Evaluation node (#bm03-final-stage-node)
        const finalNode = page.locator('#bm03-final-stage-node');
        await finalNode.waitFor({ state: 'visible', timeout: 15000 });
        await finalNode.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        tracker.uiFindings.push(...(await auditPageUI(page, 'ProgressTrackingFinalBefore')));

        const alreadySaved = await finalNode
            .locator('text=Kết luận đã lưu:')
            .isVisible()
            .catch(() => false);

        if (alreadySaved) {
            summary.alreadySubmitted = true;
            summary.finalSubmitted = true;
            summary.notes.push('Final checkpoint was already submitted.');
        } else {
            const saveBtn = finalNode.getByRole('button', { name: /Lưu đánh giá cuối kỳ/i });
            const canSubmit = await saveBtn.isVisible().catch(() => false);

            if (!canSubmit) {
                const nodeText = (await finalNode.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
                tracker.uiFindings.push(`[BLOCKER/API] Final checkpoint form is not open/editable: ${nodeText}`);
                throw new Error(`Final checkpoint form not editable: ${nodeText}`);
            }

            // Select CONTINUE_TO_BM04 ("Đạt yêu cầu - Chuyển sang Phiếu nhận xét")
            const continueRadio = finalNode
                .locator('label')
                .filter({ hasText: /Đạt yêu cầu - Chuyển sang Phiếu nhận xét/i })
                .first();
            await continueRadio.click();
            await page.waitForTimeout(200);

            // Fill evaluation comments
            const textarea = finalNode.locator('textarea').first();
            await textarea.fill(FINAL_COMMENT);
            await page.waitForTimeout(200);

            // Submit via UI
            await saveBtn.click();

            // Wait for saved state ("Kết luận đã lưu:")
            await finalNode.locator('text=Kết luận đã lưu:').waitFor({ state: 'visible', timeout: 15000 });
            await page.waitForTimeout(800);
            summary.finalSubmitted = true;
        }

        // 4. Check if Advisor needs to sign the whole BM03 form ("Ký xác nhận toàn phiếu")
        const alreadySignedText = finalNode.locator('text=GVHD đã ký xác nhận toàn bộ Phiếu theo dõi tiến độ');
        if (await alreadySignedText.isVisible().catch(() => false)) {
            summary.alreadySignedWholeBm03 = true;
            summary.advisorSignedWholeBm03 = true;
            summary.notes.push('Whole BM03 form was already signed by Advisor.');
        } else {
            const signBtn = finalNode.getByRole('button', { name: /Ký xác nhận toàn phiếu/i });
            if (await signBtn.isVisible().catch(() => false)) {
                await signBtn.click();
                await alreadySignedText.waitFor({ state: 'visible', timeout: 15000 });
                await page.waitForTimeout(800);
                summary.advisorSignedWholeBm03 = true;
            } else {
                summary.notes.push('Button "Ký xác nhận toàn phiếu" was not visible after final evaluation.');
            }
        }

        // 5. Verify resulting state
        const finalText = (await finalNode.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        const tagText = (await finalNode.locator('.ant-tag').first().innerText().catch(() => '')).trim();
        summary.finalTagText = tagText || null;
        summary.commentsSaved = finalText.includes(FINAL_COMMENT) ? FINAL_COMMENT : finalText;

        if (await alreadySignedText.isVisible().catch(() => false)) {
            summary.wholeBm03SignText = (await alreadySignedText.innerText().catch(() => '')).trim();
        }

        // Also inspect top/header status tags for Tạ Gia Bảo
        const studentSidebarItem = page
            .locator('.ant-list-item, [role="button"], .student-item, tr, .card')
            .filter({ hasText: STUDENT_MSSV })
            .first();
        if (await studentSidebarItem.isVisible().catch(() => false)) {
            const tags = await studentSidebarItem.locator('.ant-tag').allInnerTexts().catch(() => []);
            summary.studentStatusBadge = tags.join(' | ');
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'ProgressTrackingFinalAfter')));

        if (!/Đạt - Chuyển sang Phiếu nhận xét/i.test(finalText)) {
            throw new Error(`Expected Final node to show "Đạt - Chuyển sang Phiếu nhận xét", got: ${finalText}`);
        }

        console.log('PHASE3_STEP4_SUCCESS', JSON.stringify(summary, null, 2));
    } catch (err) {
        summary.error = err.message;
        console.error('PHASE3_STEP4_FAILED:', err);
        process.exitCode = 1;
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
        await browser.close();
    }
}

main();

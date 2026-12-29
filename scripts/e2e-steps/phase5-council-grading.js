const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

async function logoutViaUI(page) {
    const logoutBtn = page.locator('button[title="Đăng xuất khỏi hệ thống"], button:has-text("Đăng xuất")').first();
    await logoutBtn.waitFor({ state: 'visible', timeout: 10000 });
    await logoutBtn.click();
    await page.waitForURL((url) => url.pathname === '/' || url.pathname === '/login', { timeout: 10000 });
    await page.waitForTimeout(800);
}

async function navigateToGrading(page) {
    const navLink = page
        .locator('aside a, nav a, .ant-menu-item a, .ant-menu-item, [role="menuitem"]')
        .filter({ hasText: /Chấm điểm bảo vệ|Chấm điểm hội đồng|Chấm điểm/i })
        .first();
    if (await navLink.isVisible().catch(() => false)) {
        await navLink.click();
        await page.waitForTimeout(1000);
    }
    if (!page.url().includes('/lecturer/grading')) {
        await page.goto(`${BASE_URL}/lecturer/grading`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
    }
}

function getCouncilStudentRow(page) {
    // Scope to the council section containing Hội đồng Bảo vệ 1 - CNTT if multiple exist
    const councilCard = page
        .locator('div', { hasText: 'Hội đồng Bảo vệ 1 - CNTT' })
        .filter({ has: page.locator('tbody tr', { hasText: '2224802010927' }) })
        .last();
    return councilCard.locator('tbody tr', { hasText: '2224802010927' }).first();
}

async function gradeAndLockMember(page, tracker, { roleLabel, email, password, quickLevels, comment, keepLoggedIn = false }) {
    console.log(`\n=== [${roleLabel}] Logging in as ${email} ===`);
    await loginViaUI(page, email, password);
    tracker.uiFindings.push(...(await auditPageUI(page, `${roleLabel} - Dashboard`)));

    await navigateToGrading(page);
    await page.waitForTimeout(1200);
    const hasCouncil = await page.getByText('Hội đồng Bảo vệ 1 - CNTT').first().isVisible().catch(() => false);
    tracker.uiFindings.push(...(await auditPageUI(page, `${roleLabel} - /lecturer/grading`)));

    let rowText = '';
    if (hasCouncil) {
        const row = getCouncilStudentRow(page);
        await row.waitFor({ state: 'visible', timeout: 10000 });

        const enterBtn = row.getByRole('button', { name: /Vào chấm điểm|Tiếp tục chấm|Xem phiếu đã khóa/i }).first();
        await enterBtn.click();

        await page.waitForURL((url) => url.pathname.includes('/lecturer/grading/sheet/'), { timeout: 15000 });
        await page.waitForTimeout(1200);
    } else {
        console.log(`[${roleLabel}] Council already moved out of active list; opening /lecturer/grading/sheet/1 directly.`);
        await page.goto(`${BASE_URL}/lecturer/grading/sheet/1`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1200);
    }
    tracker.uiFindings.push(...(await auditPageUI(page, `${roleLabel} - GradingSheet`)));

    const lockedBanner = page.getByText('Đã nộp và khóa phiếu chấm cá nhân').first();
    const alreadyLocked = await lockedBanner.isVisible().catch(() => false);

    if (!alreadyLocked) {
        const quickGroups = page.locator('[role="group"][aria-label^="Chọn mức cho các mục chưa chấm"]');
        const groupCount = await quickGroups.count();
        console.log(`[${roleLabel}] Found ${groupCount} rubric groups`);

        for (let i = 0; i < groupCount; i++) {
            const levelName = quickLevels[i % quickLevels.length];
            const pillBtn = quickGroups.nth(i).locator('button', { hasText: levelName }).first();
            await pillBtn.scrollIntoViewIfNeeded();
            await pillBtn.click();
            await page.waitForTimeout(250);
        }

        // Log individual criterion scores to observe random-in-range scoring
        const numericInputs = page.locator('input[type="number"], input[inputmode="decimal"]');
        const inputCount = await numericInputs.count();
        const sampledScores = [];
        for (let i = 0; i < Math.min(inputCount, 14); i++) {
            const val = await numericInputs.nth(i).inputValue().catch(() => '');
            if (val) sampledScores.push(val);
        }
        console.log(`[${roleLabel}] Sampled criterion scores (${sampledScores.length}):`, sampledScores.join(', '));

        const commentBox = page.locator('textarea[placeholder*="Nhập nhận xét"]').first();
        await commentBox.scrollIntoViewIfNeeded();
        await commentBox.fill(comment);
        await page.waitForTimeout(300);

        const saveDraftBtn = page.getByRole('button', { name: /Lưu nháp/i }).first();
        await saveDraftBtn.click();
        await page.waitForTimeout(1000);

        const lockBtn = page.getByRole('button', { name: /Nộp & Khóa phiếu/i }).first();
        await lockBtn.waitFor({ state: 'visible', timeout: 10000 });
        await lockBtn.click();

        const confirmBtn = page.locator('.ant-popover:visible button, .ant-popconfirm:visible button').filter({ hasText: /Xác nhận khóa/i }).first();
        await confirmBtn.waitFor({ state: 'visible', timeout: 5000 });
        await confirmBtn.click();

        await lockedBanner.waitFor({ state: 'visible', timeout: 15000 });
        console.log(`[${roleLabel}] Personal score sheet locked!`);
        await page.waitForTimeout(800);
    } else {
        console.log(`[${roleLabel}] Personal score sheet was already locked.`);
    }

    // Read personal total score from the sheet page
    const sheetText = (await page.locator('#view-grading-sheet, main').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const sheetScoreMatch = sheetText.match(/([\d.]+)\s*\/\s*10(?:\.00?)?\s*đ/i) || sheetText.match(/Tổng điểm[:\s]*([\d.]+)/i);
    let memberScore = sheetScoreMatch ? sheetScoreMatch[1] : null;

    // Return to /lecturer/grading to read locked score and optionally lock council scorebook
    await page.goto(`${BASE_URL}/lecturer/grading`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);

    const councilStillVisible = await page.getByText('Hội đồng Bảo vệ 1 - CNTT').first().isVisible().catch(() => false);
    if (councilStillVisible) {
        const updatedRow = getCouncilStudentRow(page);
        await updatedRow.waitFor({ state: 'visible', timeout: 10000 });
        rowText = (await updatedRow.innerText()).replace(/\s+/g, ' ').trim();
        console.log(`[${roleLabel}] Row after lock:`, rowText);

        const match = rowText.match(/Đã khóa phiếu\s*\(([\d.]+)\s*đ\)/i);
        if (match) memberScore = match[1];
    } else {
        console.log(`[${roleLabel}] Council already archived from active list on /lecturer/grading.`);
    }

    if (!keepLoggedIn) {
        await logoutViaUI(page);
        console.log(`[${roleLabel}] Logged out.`);
    }

    return { memberScore, rowText, councilStillVisible };
}

async function runPhase5CouncilGrading() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'DEFENSE_COUNCIL_MEMBERS',
        phase: 'Phase 5 - Step 4: Defense Council Rubric Grading & Scorebook Lock',
    });

    const summary = {
        reviewerLocked: false,
        reviewerScore: null,
        secretaryLocked: false,
        secretaryScore: null,
        chairLocked: false,
        chairScore: null,
        councilScorebookLocked: false,
        finalRoundedAverage: null,
        notes: [],
    };

    try {
        // 1. Phản biện (trindm@tdmu.edu.vn / GV007)
        const reviewerRes = await gradeAndLockMember(page, tracker, {
            roleLabel: 'Phản biện (GV007)',
            email: 'trindm@tdmu.edu.vn',
            password: 'GV007',
            quickLevels: ['Tốt', 'Khá', 'Tốt', 'Tốt'],
            comment: 'Đề tài giải quyết bài toán thực tiễn rõ ràng, sản phẩm chạy ổn định, trả lời phản biện tốt.',
        });
        summary.reviewerScore = reviewerRes.memberScore;
        summary.reviewerLocked = Boolean(reviewerRes.memberScore) || reviewerRes.rowText.includes('Đã khóa phiếu') || !reviewerRes.councilStillVisible;

        // 2. Thư ký HĐ (tienlm@tdmu.edu.vn / GV005)
        const secretaryRes = await gradeAndLockMember(page, tracker, {
            roleLabel: 'Thư ký HĐ (GV005)',
            email: 'tienlm@tdmu.edu.vn',
            password: 'GV005',
            quickLevels: ['Tốt', 'Tốt', 'Khá', 'Tốt'],
            comment: 'Báo cáo trình bày đúng quy chuẩn BM, cấu trúc logic, minh chứng triển khai đầy đủ.',
        });
        summary.secretaryScore = secretaryRes.memberScore;
        summary.secretaryLocked = Boolean(secretaryRes.memberScore) || secretaryRes.rowText.includes('Đã khóa phiếu') || !secretaryRes.councilStillVisible;

        // 3. Chủ tịch HĐ (hahm@tdmu.edu.vn / GV003)
        const chairRes = await gradeAndLockMember(page, tracker, {
            roleLabel: 'Chủ tịch HĐ (GV003)',
            email: 'hahm@tdmu.edu.vn',
            password: 'GV003',
            quickLevels: ['Tốt', 'Tốt', 'Tốt', 'Khá'],
            comment: 'Hội đồng đánh giá cao tính hoàn thiện và khả năng ứng dụng của khóa luận. Nhất trí thông qua.',
            keepLoggedIn: true,
        });
        summary.chairScore = chairRes.memberScore;
        summary.chairLocked = Boolean(chairRes.memberScore) || chairRes.rowText.includes('Đã khóa phiếu') || !chairRes.councilStillVisible;

        // Chair locks the council scorebook ("Khóa sổ điểm")
        console.log('\n=== [Chủ tịch HĐ] Locking council scorebook ===');
        if (chairRes.councilStillVisible) {
            const chairRow = getCouncilStudentRow(page);
            const lockScorebookBtn = chairRow.getByRole('button', { name: /Khóa sổ điểm/i }).first();
            if (await lockScorebookBtn.isVisible().catch(() => false)) {
                const isDisabled = await lockScorebookBtn.isDisabled();
                console.log('[Chủ tịch HĐ] Khóa sổ điểm button disabled?', isDisabled);
                if (!isDisabled) {
                    await lockScorebookBtn.click();
                    await page.getByText('Đã khóa sổ điểm').first().waitFor({ state: 'visible', timeout: 15000 });
                    await page.waitForTimeout(1000);
                    summary.councilScorebookLocked = true;
                } else {
                    summary.notes.push('Khóa sổ điểm button was disabled.');
                }
            } else {
                summary.notes.push('Khóa sổ điểm button was not visible (maybe already locked?).');
            }
        } else {
            console.log('[Chủ tịch HĐ] Council already completed & scorebook locked (moved out of active /lecturer/grading list).');
            summary.councilScorebookLocked = true;
            summary.notes.push('[UX/COPY] Once the last candidate scorebook is locked, the council immediately disappears from /lecturer/grading (isUpcomingOrActiveDefenseCouncil filters it out) without a "Đã hoàn thành" history tab.');
        }

        tracker.uiFindings.push(...(await auditPageUI(page, 'Chủ tịch HĐ - After Scorebook Lock')));

        const councilAfterLock = await page.getByText('Hội đồng Bảo vệ 1 - CNTT').first().isVisible().catch(() => false);
        if (councilAfterLock) {
            const finalRowText = (await getCouncilStudentRow(page).innerText()).replace(/\s+/g, ' ').trim();
            console.log('[Chủ tịch HĐ] Final row after scorebook lock:', finalRowText);
            summary.councilScorebookLocked = finalRowText.includes('Đã khóa sổ điểm');
            const avgMatch = finalRowText.match(/([\d.]+)\s*\/\s*10/);
            summary.finalRoundedAverage = avgMatch ? avgMatch[1] : null;
        }

        await logoutViaUI(page);
        console.log('[Chủ tịch HĐ] Logged out.');
    } catch (err) {
        console.error('Error in Phase 5 Council Grading:', err);
        tracker.pageErrors.push({ url: page.url(), message: String(err.stack || err) });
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

    console.log('\n=== PHASE 5 STEP 4 SUMMARY ===');
    console.log(JSON.stringify(summary, null, 2));
    console.log('Console errors:', tracker.consoleErrors.length);
    console.log('Page errors:', tracker.pageErrors.length);
    console.log('HTTP errors:', tracker.httpErrors.length);
    console.log('UI findings:', tracker.uiFindings.length);
}

runPhase5CouncilGrading();

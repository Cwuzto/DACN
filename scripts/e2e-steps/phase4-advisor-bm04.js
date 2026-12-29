const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const STUDENT_MSSV = '2224802010927';

const BM04_COMMENTS = {
    thesisFormatScore:
        'Báo cáo tốt nghiệp trình bày đúng quy chuẩn của trường, bố cục các chương rõ ràng, mạch lạc; hình vẽ, bảng biểu và tài liệu tham khảo được trích dẫn đầy đủ, ít lỗi chính tả.',
    researchContentScore:
        'Đề tài hoàn thành đầy đủ các mục tiêu đã đề ra trong đề cương. Sinh viên nắm vững kiến thức chuyên môn, áp dụng hợp lý quy trình phân tích thiết kế hệ thống và công nghệ triển khai.',
    applicabilityScore:
        'Sản phẩm phần mềm hoạt động ổn định, đáp ứng các nghiệp vụ thực tế và có khả năng mở rộng, tích hợp thêm nhiều tính năng mới trong tương lai.',
    attitudeScore:
        'Sinh viên có thái độ học tập nghiêm túc, chủ động nghiên cứu, tham gia đầy đủ các buổi họp định kỳ và tiếp thu, chỉnh sửa kịp thời theo góp ý của giảng viên hướng dẫn.',
    generalNotes:
        'Sinh viên đủ điều kiện để trình bày và bảo vệ đồ án tốt nghiệp trước Hội đồng chấm khóa luận.',
    advisorScore: '8.5',
};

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
        phase: 'Phase 4 - Step 2: Fill & Lock BM04 Pre-Defense Evaluation',
    });

    const summary = {
        bm04ModalOpened: false,
        alreadyLocked: false,
        bm04SubmittedAndLocked: false,
        isLockedConfirmed: false,
        defenseReadyVerified: false,
        progressStatusTag: null,
        studentDetailStatusTag: null,
        notes: [],
    };

    try {
        // 1. Log in via UI
        await loginAdvisorUI(page, summary);
        tracker.uiFindings.push(...(await auditPageUI(page, 'AdvisorDashboardAfterLogin')));

        // 2. Navigate to /lecturer/students -> Tạ Gia Bảo -> /lecturer/progress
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
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerStudentDetailBeforeBM04')));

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

        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerProgressBeforeBM04')));

        // 3. Open BM04 Evaluation Modal
        const openBm04Btn = page.getByRole('button', { name: /Lập nhận xét/i }).first();
        await openBm04Btn.waitFor({ state: 'visible', timeout: 15000 });
        const isDisabled = await openBm04Btn.isDisabled().catch(() => false);
        if (isDisabled) {
            throw new Error('Button "Lập nhận xét" is disabled. Preconditions (BM03 finalization / student ack) may not be met.');
        }

        await openBm04Btn.click();
        await page.waitForTimeout(600);

        const bm04Modal = page
            .locator('.ant-modal')
            .filter({ hasText: /4 Tiêu Chí Đánh Giá Bắt Buộc|Phiếu nhận xét/i })
            .first();
        await bm04Modal.waitFor({ state: 'visible', timeout: 10000 });
        summary.bm04ModalOpened = true;
        tracker.uiFindings.push(...(await auditPageUI(page, 'BM04EvaluationModal')));

        const signAndSubmitBtn = bm04Modal.getByRole('button', { name: /Ký và nộp/i }).first();
        const isAlreadyLocked = await signAndSubmitBtn.isDisabled().catch(() => false);

        if (isAlreadyLocked) {
            summary.alreadyLocked = true;
            summary.bm04SubmittedAndLocked = true;
            summary.isLockedConfirmed = true;
            summary.notes.push('BM04 was already signed and locked.');
            const modalCloseIcon = bm04Modal.locator('.ant-modal-close').first();
            if (await modalCloseIcon.isVisible().catch(() => false)) {
                await modalCloseIcon.click();
                await bm04Modal.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
            }
        } else {
            // Fill 4 mandatory criteria
            await bm04Modal.locator('textarea[id*="thesisFormatScore"]').fill(BM04_COMMENTS.thesisFormatScore);
            await bm04Modal.locator('textarea[id*="researchContentScore"]').fill(BM04_COMMENTS.researchContentScore);
            await bm04Modal.locator('textarea[id*="applicabilityScore"]').fill(BM04_COMMENTS.applicabilityScore);
            await bm04Modal.locator('textarea[id*="attitudeScore"]').fill(BM04_COMMENTS.attitudeScore);

            // Fill advisorScore (required when APPROVE_FOR_DEFENSE)
            const scoreInput = bm04Modal.locator('input[id*="advisorScore"]').first();
            if (await scoreInput.isVisible().catch(() => false)) {
                await scoreInput.fill(BM04_COMMENTS.advisorScore);
            }

            // Select MEETS_PROGRAM_OUTCOMES & APPROVE_FOR_DEFENSE
            const meetsRadio = bm04Modal.locator('input[type="radio"][value="MEETS_PROGRAM_OUTCOMES"]').first();
            if (!(await meetsRadio.isChecked().catch(() => false))) {
                await meetsRadio.check({ force: true });
            }

            const approveRadio = bm04Modal.locator('input[type="radio"][value="APPROVE_FOR_DEFENSE"]').first();
            if (!(await approveRadio.isChecked().catch(() => false))) {
                await approveRadio.check({ force: true });
            }

            // General notes
            const notesInput = bm04Modal.locator('textarea[id*="generalNotes"]').first();
            if (await notesInput.isVisible().catch(() => false)) {
                await notesInput.fill(BM04_COMMENTS.generalNotes);
            }

            // Ensure lecturerSignature is filled
            const sigInput = bm04Modal.locator('input[id*="lecturerSignature"]').first();
            if (await sigInput.isVisible().catch(() => false)) {
                const sigVal = (await sigInput.inputValue().catch(() => '')).trim();
                if (!sigVal) {
                    await sigInput.fill('Võ Quốc Lương');
                }
            }

            // 4. Click "Ký và nộp" and confirm lock in Popconfirm
            await signAndSubmitBtn.click();
            await page.waitForTimeout(400);

            const popconfirm = page
                .locator('.ant-popover, .ant-popconfirm')
                .filter({ hasText: /Xác nhận nộp|Khóa vĩnh viễn/i })
                .first();
            await popconfirm.waitFor({ state: 'visible', timeout: 8000 });
            const confirmOkBtn = popconfirm.getByRole('button', { name: /Đồng ý ký nộp/i }).first();
            await confirmOkBtn.click();

            await bm04Modal.waitFor({ state: 'hidden', timeout: 15000 });
            await page.waitForTimeout(1500);
            summary.bm04SubmittedAndLocked = true;
        }

        // 5. Verify status transition to DEFENSE_READY and isLocked = true
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);

        const statusTag = page
            .locator('span.tag')
            .filter({ hasText: /Đủ điều kiện bảo vệ|Sẵn sàng bảo vệ|Đã duyệt phiếu nhận xét/i })
            .first();
        if (await statusTag.isVisible().catch(() => false)) {
            summary.progressStatusTag = (await statusTag.innerText().catch(() => '')).trim();
            summary.defenseReadyVerified = true;
        }

        // Re-open BM04 modal to verify isLocked = true
        const reopenBtn = page.getByRole('button', { name: /Lập nhận xét/i }).first();
        if (await reopenBtn.isVisible().catch(() => false)) {
            await reopenBtn.click();
            await page.waitForTimeout(600);
            const verifyModal = page
                .locator('.ant-modal')
                .filter({ hasText: /4 Tiêu Chí Đánh Giá Bắt Buộc|Phiếu nhận xét/i })
                .first();
            if (await verifyModal.isVisible().catch(() => false)) {
                const lockedSignBtn = verifyModal.getByRole('button', { name: /Ký và nộp/i }).first();
                const lockedDraftBtn = verifyModal.getByRole('button', { name: /Lưu nháp/i }).first();
                const signDisabled = await lockedSignBtn.isDisabled().catch(() => false);
                const draftDisabled = await lockedDraftBtn.isDisabled().catch(() => false);
                summary.isLockedConfirmed = signDisabled && draftDisabled;
                const cancelBtn = verifyModal.getByRole('button', { name: /Hủy bỏ/i }).first();
                if (await cancelBtn.isDisabled().catch(() => false)) {
                    tracker.uiFindings.push('[UI/LAYOUT] (BM04ModalLockedVerify) "Hủy bỏ" and "Xem & In phiếu" buttons inside BM04EvaluationModal are disabled when isLocked=true because <Form disabled={isLocked}> wraps the footer buttons.');
                }
                tracker.uiFindings.push(...(await auditPageUI(page, 'BM04ModalLockedVerify')));
                const modalCloseIcon = verifyModal.locator('.ant-modal-close').first();
                if (await modalCloseIcon.isVisible().catch(() => false)) {
                    await modalCloseIcon.click();
                    await verifyModal.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
                }
            }
        }

        // Also check /lecturer/students to verify status badge
        await page.goto(`${BASE_URL}/lecturer/students`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1200);
        await selectHK2SemesterIfPresent(page);
        const studentRow = page
            .locator('[role="button"][aria-label*="Tạ Gia Bảo"], tr, .ant-table-row')
            .filter({ hasText: STUDENT_MSSV })
            .first();
        if (await studentRow.isVisible().catch(() => false)) {
            const rowText = (await studentRow.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            summary.studentDetailStatusTag = rowText.slice(0, 180);
            if (/Đủ điều kiện bảo vệ|Sẵn sàng bảo vệ|DEFENSE_READY/i.test(rowText)) {
                summary.defenseReadyVerified = true;
            }
        }
        tracker.uiFindings.push(...(await auditPageUI(page, 'LecturerStudentsAfterBM04')));
    } catch (err) {
        tracker.uiFindings.push(`[BLOCKER/API] Exception in Phase 4 Step 2: ${err.message}`);
        console.error(err);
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
        console.log('=== PHASE 4 STEP 2 SUMMARY ===');
        console.log(JSON.stringify({ summary, tracker }, null, 2));
        await browser.close();
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});

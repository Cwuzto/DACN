const path = require('path');
const dayjs = require(path.resolve(__dirname, '../../frontend/node_modules/dayjs'));
const {
    BASE_URL,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
} = require('../e2e-ui-helper');

const LECTURER_XLSX = path.resolve(__dirname, '../../filebaocao/DanhSach_GiangVien_2HoiDong.xlsx');
const STUDENT_XLSX = path.resolve(__dirname, '../../filebaocao/DanhSach_SinhVien_2HoiDong.xlsx');

async function selectDateInPicker(page, formItemId, formattedValue) {
    const input = page.locator(`#${formItemId}`);
    await input.waitFor({ state: 'visible', timeout: 5000 });
    await input.click({ force: true });
    await input.fill('');
    await input.fill(formattedValue);
    await input.press('Enter');
    await page.waitForTimeout(200);
}

async function runPhase0() {
    const { browser, page, tracker } = await launchRoleBrowser({
        roleName: 'QUAN_TRI_VIEN',
        phase: 'Phase 0 - Admin Setup',
    });

    const summary = {
        login: false,
        lecturerImport: null,
        studentImport: null,
        totalLecturers: null,
        totalStudents: null,
        taGiaBaoFound: false,
        gdctAppointed: false,
        activeRubricVerified: false,
        semesterCreated: null,
        enrolledStudentsCount: null,
        assignedLecturersCount: null,
        notes: [],
    };

    try {
        console.log('=== Step 1: Login as Admin ===');
        page.on('request', (req) => {
            if (req.url().includes('localhost') && req.url().includes('/api/')) {
                console.log('[REQ]', req.method(), req.url());
            }
        });
        page.on('response', (res) => {
            if (res.url().includes('localhost') && res.url().includes('/api/') && res.status() >= 400) {
                console.log('[RES ERR]', res.status(), res.url());
            }
        });
        try {
            await loginViaUI(page, 'admin@tdmu.edu.vn', 'admin123');
        } catch (loginErr) {
            console.warn('loginViaUI timed out, retrying explicit dialog fill/submit...');
            const dlg = page.locator('[aria-label="Đăng nhập Cổng Học vụ"]');
            await dlg.waitFor({ state: 'visible', timeout: 5000 });
            await dlg.locator('input[type="email"]').fill('admin@tdmu.edu.vn');
            await dlg.locator('input[type="password"]').fill('admin123');
            await dlg.locator('button[type="submit"]').click();
            await page.waitForFunction(() => window.location.pathname !== '/', null, { timeout: 15000 });
            await page.waitForTimeout(1000);
        }
        summary.login = true;
        console.log('Logged in. Current URL:', page.url());
        tracker.uiFindings.push(...(await auditPageUI(page, 'Admin Dashboard')));

        console.log('=== Step 2: Navigate to /admin/users ===');
        await page.goto(`${BASE_URL}/admin/users`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Admin Users')));

        // 2a. Import Lecturers
        console.log('=== Step 2a: Import Lecturers Excel ===');
        await page.getByRole('button', { name: /Nhập từ Excel/i }).click();
        await page.waitForTimeout(500);

        const modal = page.locator('[role="dialog"]').last();
        await modal.waitFor({ state: 'visible', timeout: 5000 });

        // Select LECTURER radio button
        await modal.locator('.ant-radio-button-wrapper', { hasText: 'Giảng viên' }).click();
        await page.waitForTimeout(300);

        // Upload Excel file
        const lecFileInput = modal.locator('input[type="file"]');
        await lecFileInput.setInputFiles(LECTURER_XLSX);
        await page.waitForTimeout(1200);

        const lecConfirmBtn = modal.getByRole('button', { name: /Xác nhận Import/i });
        const lecBtnText = await lecConfirmBtn.innerText();
        console.log('Lecturer import button:', lecBtnText);

        await lecConfirmBtn.click();
        // Wait for modal to close or success toast
        await page.waitForTimeout(2500);
        if (await modal.isVisible().catch(() => false)) {
            const closeBtn = modal.locator('.ant-modal-close');
            if (await closeBtn.isVisible().catch(() => false)) {
                await closeBtn.click();
                await page.waitForTimeout(500);
            }
        }
        summary.lecturerImport = lecBtnText.trim();

        // 2b. Import Students
        console.log('=== Step 2b: Import Students Excel ===');
        await page.getByRole('button', { name: /Nhập từ Excel/i }).click();
        await page.waitForTimeout(500);

        const studentModal = page.locator('[role="dialog"]').last();
        await studentModal.waitFor({ state: 'visible', timeout: 5000 });
        await studentModal.locator('.ant-radio-button-wrapper', { hasText: 'Sinh viên' }).click();
        await page.waitForTimeout(300);

        const stuFileInput = studentModal.locator('input[type="file"]');
        await stuFileInput.setInputFiles(STUDENT_XLSX);
        await page.waitForTimeout(1200);

        const stuConfirmBtn = studentModal.getByRole('button', { name: /Xác nhận Import/i });
        const stuBtnText = await stuConfirmBtn.innerText();
        console.log('Student import button:', stuBtnText);

        await stuConfirmBtn.click();
        await page.waitForTimeout(2500);
        if (await studentModal.isVisible().catch(() => false)) {
            const closeBtn = studentModal.locator('.ant-modal-close');
            if (await closeBtn.isVisible().catch(() => false)) {
                await closeBtn.click();
                await page.waitForTimeout(500);
            }
        }
        summary.studentImport = stuBtnText.trim();

        // Verify counts in tabs
        await page.waitForTimeout(1000);
        const lecTab = page.getByRole('button', { name: /^Giảng viên/i }).first();
        await lecTab.click();
        await page.waitForTimeout(800);
        const lecTabText = await lecTab.innerText().catch(() => '');
        const lecPagination = await page.locator('.ant-pagination-total-text').first().innerText().catch(() => '');
        console.log('Lecturer tab:', lecTabText, '| pagination:', lecPagination);
        summary.totalLecturers = lecPagination || lecTabText;

        const stuTab = page.getByRole('button', { name: /^Sinh viên/i }).first();
        await stuTab.click();
        await page.waitForTimeout(800);
        const stuTabText = await stuTab.innerText().catch(() => '');
        const stuPagination = await page.locator('.ant-pagination-total-text').first().innerText().catch(() => '');
        console.log('Student tab:', stuTabText, '| pagination:', stuPagination);
        summary.totalStudents = stuPagination || stuTabText;

        // Search for Tạ Gia Bảo 2224802010927
        const searchInput = page.locator('input[placeholder*="Tìm" i]').first();
        if (await searchInput.isVisible().catch(() => false)) {
            await searchInput.fill('2224802010927');
            await page.waitForTimeout(800);
            const bodyText = await page.locator('tbody').innerText().catch(() => '');
            summary.taGiaBaoFound = bodyText.includes('2224802010927') || bodyText.includes('Tạ Gia Bảo');
            console.log('Tạ Gia Bảo found:', summary.taGiaBaoFound);
            await searchInput.fill('');
            await page.waitForTimeout(400);
        }

        console.log('=== Step 3: Appoint GĐCT Huỳnh Nguyễn Thành Luân for Hệ thống Thông tin ===');
        const gdctSection = page.locator('section[aria-label="Giám đốc chương trình theo bộ môn"]');
        await gdctSection.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);

        // Find card containing "Hệ thống Thông tin"
        const htttCard = gdctSection.locator('div', { hasText: 'Hệ thống Thông tin' }).filter({
            has: page.getByRole('button', { name: /Bổ nhiệm GĐCT|Đổi GĐCT/i }),
        }).last();
        const appointBtn = htttCard.getByRole('button', { name: /Bổ nhiệm GĐCT|Đổi GĐCT/i });
        await appointBtn.click();
        await page.waitForTimeout(500);

        const gdctModal = page.locator('[role="dialog"]').last();
        await gdctModal.waitFor({ state: 'visible', timeout: 5000 });
        const selectBox = gdctModal.locator('.ant-select').first();
        await selectBox.click();
        await page.waitForTimeout(400);

        const selectInput = gdctModal.locator('.ant-select input').first();
        await selectInput.fill('Huỳnh Nguyễn Thành Luân');
        await page.waitForTimeout(400);

        const option = page.locator('.ant-select-item-option', { hasText: 'Huỳnh Nguyễn Thành Luân' }).first();
        await option.click();
        await page.waitForTimeout(300);

        await gdctModal.getByRole('button', { name: /Xác nhận/i }).click();
        await page.waitForTimeout(1500);

        const htttText = await htttCard.innerText().catch(() => '');
        summary.gdctAppointed = htttText.includes('Huỳnh Nguyễn Thành Luân');
        console.log('GĐCT appointed verified:', summary.gdctAppointed);

        console.log('=== Step 4: Verify ACTIVE 10.0-point Rubric ===');
        await page.goto(`${BASE_URL}/admin/rubric-management`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Admin Rubrics')));

        const rubricPageText = await page.locator('main').innerText().catch(() => document.body.innerText);
        const has10Score = rubricPageText.includes('10.00đ') || rubricPageText.includes('Chuẩn 10đ');
        const hasActive = rubricPageText.includes('ACTIVE') || rubricPageText.includes('Đang áp dụng');
        summary.activeRubricVerified = has10Score && hasActive;
        console.log('Active 10.0 rubric verified:', summary.activeRubricVerified, { has10Score, hasActive });

        console.log('=== Step 5: Create New Semester & Enroll All Lecturers and Students ===');
        await page.goto(`${BASE_URL}/admin/project-periods`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1500);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Admin Project Periods')));

        await page.getByRole('button', { name: /Khởi tạo Đợt Đồ án mới|Tạo đợt đầu tiên/i }).first().click();
        await page.waitForTimeout(800);

        const periodModal = page.locator('[role="dialog"]').last();
        await periodModal.waitFor({ state: 'visible', timeout: 5000 });

        // Note: PeriodFormModal auto-generates code & name from projectName + term + academicStartYear
        summary.notes.push(
            'PeriodFormModal does not expose editable Name/Code text inputs; it auto-generates code & label from Loại đồ án (Đồ án Tốt nghiệp) + Học kỳ + Năm học bắt đầu.'
        );

        // Select Term = Học kỳ 2
        await periodModal.locator('.ant-select', { has: page.locator('#project_period_form_term') }).click();
        await page.waitForTimeout(300);
        await page.locator('.ant-select-item-option', { hasText: 'Học kỳ 2' }).last().click();
        await page.waitForTimeout(300);

        // Set Academic Start Year = 2026 (2026-2027)
        const yearInput = periodModal.locator('#project_period_form_academicStartYear');
        await yearInput.click({ force: true });
        await yearInput.fill('2026');
        await yearInput.press('Tab');
        await page.waitForTimeout(300);

        // Select Status = REGISTRATION (Đang đăng ký)
        await periodModal.locator('.ant-select', { has: page.locator('#project_period_form_status') }).click();
        await page.waitForTimeout(300);
        await page.locator('.ant-select-item-option', { hasText: 'Đang đăng ký' }).last().click();
        await page.waitForTimeout(300);

        // Sequential dates
        const today = dayjs().startOf('day');
        await selectDateInPicker(page, 'project_period_form_startDate', today.format('DD/MM/YYYY'));
        await selectDateInPicker(
            page,
            'project_period_form_registrationDeadline',
            today.add(7, 'day').format('DD/MM/YYYY') + ' 23:59'
        );
        await selectDateInPicker(page, 'project_period_form_outlineSubmissionOpenAt', today.add(8, 'day').format('DD/MM/YYYY'));
        await selectDateInPicker(page, 'project_period_form_outlineSubmissionDeadline', today.add(14, 'day').format('DD/MM/YYYY'));
        await selectDateInPicker(page, 'project_period_form_bm03MidtermEvaluationOpenAt', today.add(25, 'day').format('DD/MM/YYYY'));
        await selectDateInPicker(page, 'project_period_form_midtermReportDate', today.add(30, 'day').format('DD/MM/YYYY'));
        await selectDateInPicker(page, 'project_period_form_bm03FinalizationOpenAt', today.add(60, 'day').format('DD/MM/YYYY'));
        await selectDateInPicker(page, 'project_period_form_defenseDate', today.add(75, 'day').format('DD/MM/YYYY'));
        await selectDateInPicker(page, 'project_period_form_endDate', today.add(90, 'day').format('DD/MM/YYYY'));

        // Submit form
        const savePeriodBtn = periodModal.getByRole('button', { name: /Lưu và khởi tạo/i });
        await savePeriodBtn.click();
        await page.waitForTimeout(2500);

        // Find the newly created 2026-2027 HK2 period card and open it
        const newPeriodCard = page.locator('[role="button"][aria-label*="Mở chi tiết đợt"]').filter({
            hasText: '2026-2027',
        }).filter({
            hasText: 'Học kỳ 2',
        }).first();
        await newPeriodCard.waitFor({ state: 'visible', timeout: 8000 });
        await newPeriodCard.click();
        await page.waitForTimeout(1500);
        summary.semesterCreated = page.url();
        console.log('Opened semester detail URL:', summary.semesterCreated);
        tracker.uiFindings.push(...(await auditPageUI(page, 'Admin Project Period Detail')));

        // Go to Điều phối SV & GVHD tab
        const coordTab = page.locator('.ant-tabs-tab', { hasText: 'Điều phối SV' }).first();
        await coordTab.click();
        await page.waitForTimeout(1200);

        // Enroll ALL students via "Gán sinh viên vào đợt" -> "Chọn tất cả" -> "Gán hàng loạt"
        const openAssignBtn = page.getByRole('button', { name: /Gán sinh viên vào đợt/i }).first();
        if (await openAssignBtn.isVisible().catch(() => false)) {
            await openAssignBtn.click();
            await page.waitForTimeout(500);
        }

        const selectAllStuBtn = page.getByRole('button', { name: /Chọn tất cả/i }).first();
        if (await selectAllStuBtn.isEnabled().catch(() => false)) {
            await selectAllStuBtn.click();
            await page.waitForTimeout(500);
            const bulkAssignBtn = page.getByRole('button', { name: /Gán hàng loạt \(\d+\)/i }).first();
            console.log('Clicking:', await bulkAssignBtn.innerText());
            await bulkAssignBtn.click();
            await page.waitForTimeout(2500);
        } else {
            console.log('No available students to select via Chọn tất cả.');
        }

        const stuEnrolledTotal = await page.locator('.ant-pagination-total-text').first().innerText().catch(() => '');
        summary.enrolledStudentsCount = stuEnrolledTotal;
        console.log('Enrolled students total:', summary.enrolledStudentsCount);

        // Switch to Giảng viên hướng dẫn sub-tab
        const lecAssignTab = page.locator('.ant-tabs-tab', { hasText: 'Giảng viên hướng dẫn' }).first();
        await lecAssignTab.click();
        await page.waitForTimeout(1000);

        const bulkLecBtn = page.getByRole('button', { name: /Gán hàng loạt từ danh sách/i }).first();
        if (await bulkLecBtn.isVisible().catch(() => false)) {
            await bulkLecBtn.click();
            await page.waitForTimeout(800);

            const lecBulkModal = page.locator('[role="dialog"]').last();
            await lecBulkModal.waitFor({ state: 'visible', timeout: 5000 });

            // Check select all in modal table or "Chọn tất cả" button
            const modalSelectAllBtn = lecBulkModal.getByRole('button', { name: /Chọn tất cả/i }).first();
            const headerCheckbox = lecBulkModal.locator('thead .ant-checkbox-input').first();
            if (await modalSelectAllBtn.isVisible().catch(() => false)) {
                await modalSelectAllBtn.click();
            } else if (await headerCheckbox.isVisible().catch(() => false)) {
                await headerCheckbox.click();
            }
            await page.waitForTimeout(500);

            const confirmBulkLecBtn = lecBulkModal.getByRole('button', { name: /Xác nhận gán/i }).last();
            await confirmBulkLecBtn.click();
            await page.waitForTimeout(2500);
        }

        const lecAssignedTotal = await page.locator('.ant-pagination-total-text').last().innerText().catch(() => '');
        summary.assignedLecturersCount = lecAssignedTotal;
        console.log('Assigned lecturers total:', summary.assignedLecturersCount);

        console.log('=== PHASE 0 SUMMARY ===');
        console.log(JSON.stringify(summary, null, 2));
    } finally {
        recordPhaseReport({
            role: 'Role-Admin',
            phase: 'Phase 0',
            summary,
            consoleErrors: tracker.consoleErrors,
            pageErrors: tracker.pageErrors,
            httpErrors: tracker.httpErrors,
            uiFindings: tracker.uiFindings,
        });
        await browser.close();
    }
}

runPhase0().catch((err) => {
    console.error('Phase 0 failed:', err);
    process.exit(1);
});

import { test, expect } from '@playwright/test';
import {
    FIXTURE_PATHS,
    attachHealthMonitor,
    loadTgbContext,
    loginViaUI,
} from './helpers/domainUiHelpers.js';

test.describe.serial('E2E UI-only trên doanvcns-tdmu.tech — Tạ Gia Bảo (2224802010927)', () => {
    let ctxData;

    test.beforeAll(() => {
        ctxData = loadTgbContext();
    });

    test('Chặng 1: Sinh viên Tạ Gia Bảo xem BM03 & nộp Pre-Defense (PDF + Word thật)', async ({ browser }) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        const monitor = attachHealthMonitor(page, 'Chặng1-SV');

        try {
            const { student } = ctxData.accounts;
            await loginViaUI(page, student.email, student.password);
            await page.goto('/student/submissions', { waitUntil: 'networkidle' });

            const openPreDefenseBtn = page.getByRole('button', { name: /Nộp báo cáo trước bảo vệ/i }).first();
            await openPreDefenseBtn.waitFor({ state: 'visible', timeout: 25_000 });
            await openPreDefenseBtn.click();

            const modal = page.locator('.ant-modal-content').filter({ hasText: 'Kho Lưu Chiểu Số' }).last();
            await modal.waitFor({ state: 'visible', timeout: 20_000 });

            // Kiểm tra mở PDF BM03 thật không lỗi 404/401
            const bm03Btn = modal.getByRole('button', { name: /Tải phiếu tiến độ/i });
            await expect(bm03Btn).toBeVisible({ timeout: 15_000 });
            const [popup] = await Promise.all([
                context.waitForEvent('page', { timeout: 20_000 }),
                bm03Btn.click(),
            ]);
            await popup.waitForLoadState('domcontentloaded', { timeout: 20_000 }).catch(() => {});
            expect(popup.url()).toContain('supabase');
            await popup.close();

            // Upload thật baocao.pdf và baocao.docx vào slot REPORT_PDF & REPORT_WORD
            const pdfCard = modal.locator('div.rounded-xl').filter({ hasText: 'Báo cáo tốt nghiệp (PDF)' }).first();
            const pdfInput = pdfCard.locator('input[type="file"]');
            await pdfInput.setInputFiles(FIXTURE_PATHS.baocaoPdf);
            await expect(pdfCard.getByText(/v\d+/)).toBeVisible({ timeout: 45_000 });

            const wordCard = modal.locator('div.rounded-xl').filter({ hasText: 'Báo cáo tốt nghiệp (Word)' }).first();
            const wordInput = wordCard.locator('input[type="file"]');
            await wordInput.setInputFiles(FIXTURE_PATHS.baocaoDocx);
            await expect(wordCard.getByText(/v\d+/)).toBeVisible({ timeout: 45_000 });

            // Hoàn tất nộp hồ sơ trước bảo vệ
            const finalizeBtn = modal.getByRole('button', { name: /Hoàn tất nộp hồ sơ/i });
            await expect(finalizeBtn).toBeEnabled({ timeout: 15_000 });
            await finalizeBtn.click();
            await expect(modal.getByText(/Đã hoàn tất nộp đủ tài liệu bắt buộc trước bảo vệ|Đã nộp/i).first()).toBeVisible({ timeout: 20_000 });

            const closeBtn = modal.getByRole('button', { name: /^Đóng$/i });
            await closeBtn.click();
            monitor.assertClean('Chặng 1 - SV Pre-Defense');
        } finally {
            await context.close();
        }
    });

    test('Chặng 2: GVHD Võ Quốc Lương lập & ký số BM04 cho Tạ Gia Bảo', async ({ browser }) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        const monitor = attachHealthMonitor(page, 'Chặng2-GVHD');

        try {
            const { mentor, student } = ctxData.accounts;
            await loginViaUI(page, mentor.email, mentor.password);
            await page.goto('/lecturer/progress', { waitUntil: 'networkidle' });

            const searchInput = page.getByPlaceholder('Tìm sinh viên, MSSV, đề tài...');
            await searchInput.waitFor({ state: 'visible', timeout: 20_000 });
            await searchInput.fill(student.code);

            const studentItem = page.locator('.student-item, [role="button"], li, div').filter({ hasText: student.code }).first();
            await studentItem.waitFor({ state: 'visible', timeout: 15_000 });
            await studentItem.click();

            // Chuyển sang tab 2: Phiếu nhận xét & Lưu chiểu
            const tab2 = page.getByText(/2\. Phiếu nhận xét & Lưu chiểu/i).first();
            await tab2.click();

            const openBm04Btn = page.getByRole('button', { name: /Xem nhận xét|Lập phiếu nhận xét/i }).first();
            await openBm04Btn.waitFor({ state: 'visible', timeout: 15_000 });
            await openBm04Btn.click();

            const bm04Modal = page.locator('.ant-modal-content').filter({ hasText: '4 Tiêu Chí Đánh Giá Bắt Buộc' }).last();
            await bm04Modal.waitFor({ state: 'visible', timeout: 15_000 });

            await bm04Modal.getByPlaceholder(/Nhận xét bố cục/i).fill('Bố cục báo cáo rõ ràng, đúng quy chuẩn trình bày của Viện Công nghệ Số.');
            await bm04Modal.getByPlaceholder(/Đánh giá mức độ hoàn thành/i).fill('Hoàn thành đầy đủ các chức năng quản lý quy trình đồ án trên nền tảng ReactJS và NodeJS.');
            await bm04Modal.getByPlaceholder(/Đánh giá khả năng áp dụng/i).fill('Sản phẩm có tính ứng dụng thực tế cao, triển khai vận hành được ngay tại Viện.');
            await bm04Modal.getByPlaceholder(/Nhận xét tính chủ động/i).fill('Sinh viên làm việc nghiêm túc, chủ động báo cáo tiến độ đúng hạn.');

            const scoreInput = bm04Modal.getByPlaceholder(/VD:\s*8\.50/i);
            await scoreInput.fill('9');

            const sigInput = bm04Modal.getByPlaceholder(/Nhập đầy đủ học hàm/i);
            await sigInput.fill(mentor.fullName);

            await bm04Modal.getByRole('button', { name: /Ký và nộp/i }).click();
            const confirmOk = page.locator('.ant-popconfirm:visible').getByRole('button', { name: /Đồng ý ký nộp/i });
            await confirmOk.waitFor({ state: 'visible', timeout: 10_000 });
            await confirmOk.click();

            await bm04Modal.waitFor({ state: 'hidden', timeout: 30_000 });
            monitor.assertClean('Chặng 2 - GVHD BM04');
        } finally {
            await context.close();
        }
    });

    test('Chặng 3: Admin công bố DS đủ ĐK, gán Tạ Gia Bảo vào HĐ 02 & công bố lịch bảo vệ', async ({ browser }) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        const monitor = attachHealthMonitor(page, 'Chặng3-Admin');

        try {
            const { admin, student } = ctxData.accounts;
            await loginViaUI(page, admin.email, admin.password);

            // 1. Công bố DS SV đủ điều kiện bảo vệ
            await page.goto(`/admin/defense-councils?semesterId=${ctxData.semesterId}`, { waitUntil: 'networkidle' });
            const publishListBtn = page.getByRole('button', { name: /Công bố DS bảo vệ/i });
            await publishListBtn.waitFor({ state: 'visible', timeout: 20_000 });
            await publishListBtn.click();

            const confirmPublishList = page.locator('.ant-popconfirm:visible').getByRole('button', { name: /^Công bố$/i });
            await confirmPublishList.waitFor({ state: 'visible', timeout: 10_000 });
            await confirmPublishList.click();
            await expect(page.getByText(/Đã công bố DS đủ ĐK|Đã công bố/i).first()).toBeVisible({ timeout: 20_000 });

            // 2. Mở chi tiết Hội đồng bảo vệ 02
            await page.goto(`/admin/defense-councils/${ctxData.council2Id}`, { waitUntil: 'networkidle' });
            await expect(page.getByRole('heading', { name: /Hội đồng bảo vệ 02/i })).toBeVisible({ timeout: 20_000 });

            // 3. Gán Tạ Gia Bảo vào HĐ 02
            const assignBtn = page.getByRole('button', { name: /Gán thêm Sinh viên/i });
            await assignBtn.waitFor({ state: 'visible', timeout: 15_000 });
            await assignBtn.click();

            const assignModal = page.locator('.ant-modal-content').filter({ hasText: 'Gán thêm Sinh viên' }).last();
            await assignModal.waitFor({ state: 'visible', timeout: 15_000 });
            const selectBox = assignModal.locator('.ant-select').first();
            await selectBox.click();

            const option = page.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: student.code }).first();
            await option.waitFor({ state: 'visible', timeout: 15_000 });
            await option.click();
            await assignModal.locator('.ant-modal-title').click(); // Đóng dropdown

            await assignModal.locator('.ant-modal-footer .ant-btn-primary').click();
            await assignModal.waitFor({ state: 'hidden', timeout: 25_000 });
            await expect(page.getByText(student.code).first()).toBeVisible({ timeout: 15_000 });

            // 4. Xác nhận phân công & Công bố lịch bảo vệ
            const confirmAssignBtn = page.getByRole('button', { name: /Xác nhận phân công/i });
            await confirmAssignBtn.waitFor({ state: 'visible', timeout: 15_000 });
            await confirmAssignBtn.click();

            const publishScheduleBtn = page.getByRole('button', { name: /Công bố lịch bảo vệ/i });
            await publishScheduleBtn.waitFor({ state: 'visible', timeout: 25_000 });
            await publishScheduleBtn.click();

            await expect(page.getByText(/Đã công bố lịch bảo vệ/i).first()).toBeVisible({ timeout: 25_000 });
            monitor.assertClean('Chặng 3 - Admin Council 02');
        } finally {
            await context.close();
        }
    });

    test('Chặng 4: Ngày bảo vệ — 3 thành viên HĐ 02 chấm Rubric & Chủ tịch khóa sổ điểm', async ({ browser }) => {
        const { council2Members, student } = ctxData.accounts;
        const memberLevelByRole = {
            CHAIRMAN: 'Xuất sắc',
            SECRETARY: 'Tốt',
            REVIEWER: 'Xuất sắc',
        };

        // 3 thành viên lần lượt chấm và khóa phiếu cá nhân
        for (const member of council2Members) {
            const context = await browser.newContext();
            const page = await context.newPage();
            const monitor = attachHealthMonitor(page, `Chặng4-${member.roleInCouncil}`);

            try {
                await loginViaUI(page, member.email, member.password);
                await page.goto('/lecturer/grading', { waitUntil: 'networkidle' });

                const row = page.locator('tr').filter({ hasText: student.code }).first();
                await row.waitFor({ state: 'visible', timeout: 25_000 });
                await row.getByRole('button', { name: /Vào chấm điểm|Tiếp tục chấm/i }).click();

                await page.waitForURL(new RegExp(`/lecturer/grading/sheet/${ctxData.registrationId}`), { timeout: 20_000 });
                await page.locator('[data-testid="rubric-progress-text"]').waitFor({ state: 'visible', timeout: 25_000 });

                const levelLabel = memberLevelByRole[member.roleInCouncil] || 'Xuất sắc';
                const quickFillBtns = page.locator(`button[aria-label^="Điền mục chưa chấm mức ${levelLabel}"]`);
                const groupCount = await quickFillBtns.count();
                expect(groupCount).toBeGreaterThan(0);

                for (let i = 0; i < groupCount; i += 1) {
                    await quickFillBtns.nth(i).click();
                }

                // Lưu nháp trước rồi Nộp & Khóa phiếu
                const saveBtn = page.getByRole('button', { name: /Lưu nháp/i }).first();
                await saveBtn.click();
                await expect(page.getByText(/Đã lưu nháp phiếu chấm/i).first()).toBeVisible({ timeout: 15_000 });

                const lockBtn = page.getByRole('button', { name: /Nộp & Khóa phiếu/i }).first();
                await expect(lockBtn).toBeEnabled({ timeout: 15_000 });
                await lockBtn.click();

                const confirmLock = page.locator('.ant-popconfirm:visible').getByRole('button', { name: /Xác nhận khóa/i });
                await confirmLock.waitFor({ state: 'visible', timeout: 10_000 });
                await confirmLock.click();

                await expect(page.getByText(/Đã nộp và khóa phiếu chấm cá nhân/i).first()).toBeVisible({ timeout: 25_000 });
                monitor.assertClean(`Chặng 4 - ${member.roleInCouncil} chấm phiếu`);
            } finally {
                await context.close();
            }
        }

        // Chủ tịch HĐ 02 quay lại /lecturer/grading bấm Khóa sổ điểm
        const chairman = council2Members.find((m) => m.roleInCouncil === 'CHAIRMAN');
        const chairCtx = await browser.newContext();
        const chairPage = await chairCtx.newPage();
        const chairMonitor = attachHealthMonitor(chairPage, 'Chặng4-Chairman-Lock');

        try {
            await loginViaUI(chairPage, chairman.email, chairman.password);
            await chairPage.goto('/lecturer/grading', { waitUntil: 'networkidle' });

            const row = chairPage.locator('tr').filter({ hasText: student.code }).first();
            await row.waitFor({ state: 'visible', timeout: 25_000 });

            const lockBookBtn = row.getByRole('button', { name: /Khóa sổ điểm/i });
            await expect(lockBookBtn).toBeEnabled({ timeout: 15_000 });
            await lockBookBtn.click();

            await expect(chairPage.getByText(/Đã khóa sổ điểm Hội đồng thành công/i).first()).toBeVisible({ timeout: 25_000 });
            chairMonitor.assertClean('Chặng 4 - Chủ tịch khóa sổ');
        } finally {
            await chairCtx.close();
        }
    });

    test('Chặng 5: Giám đốc chương trình phê duyệt & công bố kết quả + SV Tạ Gia Bảo xem điểm', async ({ browser }) => {
        const { director, student } = ctxData.accounts;

        // 1. Giám đốc chương trình phê duyệt tại /lecturer/institute?tab=decisions & công bố tại /admin/grading
        const dirCtx = await browser.newContext();
        const dirPage = await dirCtx.newPage();
        const dirMonitor = attachHealthMonitor(dirPage, 'Chặng5-Director');

        try {
            await loginViaUI(dirPage, director.email, director.password);
            await dirPage.goto('/lecturer/institute?tab=decisions', { waitUntil: 'networkidle' });

            const targetCardOrRow = dirPage.locator('tr, .ant-card, .ant-list-item').filter({ hasText: student.code }).filter({ hasText: /Phê duyệt kết quả/i }).first();
            await targetCardOrRow.waitFor({ state: 'visible', timeout: 25_000 });
            await targetCardOrRow.getByRole('button', { name: /Phê duyệt kết quả/i }).click();

            const approveModal = dirPage.locator('.ant-modal-content').filter({ hasText: 'Phê duyệt kết quả bảo vệ' }).last();
            await approveModal.waitFor({ state: 'visible', timeout: 15_000 });
            await approveModal.getByRole('radio', { name: /^Đạt$/i }).check().catch(async () => {
                await approveModal.getByText(/^Đạt$/i).click();
            });
            await approveModal.getByRole('button', { name: /Xác nhận phê duyệt/i }).click();
            await approveModal.waitFor({ state: 'hidden', timeout: 25_000 });

            // Công bố kết quả học kỳ
            await dirPage.goto(`/admin/grading?semesterId=${ctxData.semesterId}`, { waitUntil: 'networkidle' });
            const openPubModalBtn = dirPage.getByRole('button', { name: /Công bố kết quả học kỳ/i });
            await openPubModalBtn.waitFor({ state: 'visible', timeout: 20_000 });
            await openPubModalBtn.click();

            const pubModal = dirPage.locator('.ant-modal-content').filter({ hasText: 'Danh sách hồ sơ đủ điều kiện công bố' }).last();
            await pubModal.waitFor({ state: 'visible', timeout: 20_000 });
            await expect(pubModal.getByText(student.code).first()).toBeVisible({ timeout: 15_000 });

            const publishSubmitBtn = pubModal.getByRole('button', { name: /Ký & công bố/i });
            await expect(publishSubmitBtn).toBeEnabled({ timeout: 15_000 });
            await publishSubmitBtn.click();
            await pubModal.waitFor({ state: 'hidden', timeout: 30_000 });

            dirMonitor.assertClean('Chặng 5 - Giám đốc chương trình phê duyệt & công bố');
        } finally {
            await dirCtx.close();
        }

        // 2. Sinh viên kiểm tra điểm chính thức tại /student/grades
        const stuCtx = await browser.newContext();
        const stuPage = await stuCtx.newPage();
        const stuMonitor = attachHealthMonitor(stuPage, 'Chặng5-SV-Grades');

        try {
            await loginViaUI(stuPage, student.email, student.password);
            await stuPage.goto('/student/grades', { waitUntil: 'networkidle' });
            await expect(stuPage.getByText(/Đã công bố|Đạt/i).first()).toBeVisible({ timeout: 20_000 });
            stuMonitor.assertClean('Chặng 5 - SV xem điểm');
        } finally {
            await stuCtx.close();
        }
    });

    test('Chặng 6: Lưu chiểu 4 tài liệu, duyệt 2 vòng, ký Giấy xác nhận hoàn thành (COMPLETED)', async ({ browser }) => {
        const { student, mentor, director } = ctxData.accounts;

        // 1. SV nộp đủ 4 tài liệu qua Cổng nộp 4 tệp chi tiết
        const stuCtx = await browser.newContext();
        const stuPage = await stuCtx.newPage();
        const stuMonitor = attachHealthMonitor(stuPage, 'Chặng6-SV-Archive');

        try {
            await loginViaUI(stuPage, student.email, student.password);
            await stuPage.goto('/student/submissions', { waitUntil: 'networkidle' });

            const openPortalBtn = stuPage.getByRole('button', { name: /Cổng nộp 4 tệp chi tiết/i }).first();
            await openPortalBtn.waitFor({ state: 'visible', timeout: 25_000 });
            await openPortalBtn.click();

            const modal = stuPage.locator('.ant-modal-content').filter({ hasText: 'Kho Lưu Chiểu Số' }).last();
            await modal.waitFor({ state: 'visible', timeout: 20_000 });

            // Upload Slide (dùng baocao.pdf vì backend/FE cho phép .pdf trong SLIDE_PPTX)
            const slideCard = modal.locator('div.rounded-xl').filter({ hasText: 'Slide thuyết trình' }).first();
            await slideCard.locator('input[type="file"]').setInputFiles(FIXTURE_PATHS.baocaoPdf);
            await expect(slideCard.getByText(/v\d+/)).toBeVisible({ timeout: 45_000 });

            // Lưu link Video Demo công khai (từ filebaocao/upload/video.mp4 trên bucket cong-khai)
            const videoCard = modal.locator('div.rounded-xl').filter({ hasText: 'Video Demo sản phẩm' }).first();
            await videoCard.locator('input').fill(ctxData.publicVideoUrl);
            await videoCard.getByRole('button', { name: /Lưu link video|Cập nhật link/i }).click();
            await expect(videoCard.getByText(/v\d+/)).toBeVisible({ timeout: 20_000 });

            // Lưu đường dẫn Mã nguồn
            const sourceCard = modal.locator('div.rounded-xl').filter({ hasText: 'Mã nguồn' }).first();
            await sourceCard.locator('input').fill('https://github.com/Cwuzto/DACN');
            await sourceCard.getByRole('button', { name: /Lưu đường dẫn mã nguồn|Cập nhật mã nguồn/i }).click();

            // Hoàn tất nộp hồ sơ lưu chiểu chính thức
            const finalizeBtn = modal.getByRole('button', { name: /Hoàn tất nộp hồ sơ/i });
            await expect(finalizeBtn).toBeEnabled({ timeout: 20_000 });
            await finalizeBtn.click();
            await modal.waitFor({ state: 'hidden', timeout: 25_000 });

            stuMonitor.assertClean('Chặng 6 - SV nộp 4 tệp lưu chiểu');
        } finally {
            await stuCtx.close();
        }

        // 2. GVHD duyệt lưu chiểu vòng 1 tại /lecturer/progress
        const mentorCtx = await browser.newContext();
        const mentorPage = await mentorCtx.newPage();
        const mentorMonitor = attachHealthMonitor(mentorPage, 'Chặng6-GVHD-Review');

        try {
            await loginViaUI(mentorPage, mentor.email, mentor.password);
            await mentorPage.goto('/lecturer/progress', { waitUntil: 'networkidle' });

            const searchInput = mentorPage.getByPlaceholder('Tìm sinh viên, MSSV, đề tài...');
            await searchInput.fill(student.code);
            await mentorPage.locator('.student-item, [role="button"], li, div').filter({ hasText: student.code }).first().click();

            await mentorPage.getByText(/2\. Phiếu nhận xét & Lưu chiểu/i).first().click();
            await mentorPage.getByPlaceholder(/Ghi nhận xét về báo cáo chỉnh sửa/i).fill('Hồ sơ lưu chiểu đầy đủ 4 thành phần đúng chuẩn, đồng ý nghiệm thu.');
            const approveMentorBtn = mentorPage.getByRole('button', { name: /Phê duyệt chuyên môn/i });
            await approveMentorBtn.waitFor({ state: 'visible', timeout: 15_000 });
            await approveMentorBtn.click();

            await expect(mentorPage.getByText(/ĐÃ DUYỆT CHUYÊN MÔN/i).first()).toBeVisible({ timeout: 25_000 });
            mentorMonitor.assertClean('Chặng 6 - GVHD duyệt lưu chiểu');
        } finally {
            await mentorCtx.close();
        }

        // 3. Giám đốc chương trình duyệt vòng 2 & Ký số Giấy xác nhận tại /admin/oversight
        const dirCtx = await browser.newContext();
        const dirPage = await dirCtx.newPage();
        const dirMonitor = attachHealthMonitor(dirPage, 'Chặng6-Director-Clearance');

        try {
            await loginViaUI(dirPage, director.email, director.password);
            await dirPage.goto('/admin/oversight', { waitUntil: 'networkidle' });

            const archiveTab = dirPage.getByRole('tab', { name: /Kho Hồ Sơ Lưu Chiểu Toàn Khóa/i });
            await archiveTab.waitFor({ state: 'visible', timeout: 20_000 });
            await archiveTab.click();

            const archiveSearch = dirPage.getByPlaceholder(/Tìm theo tên đề tài, mã, sinh viên, GVHD/i);
            await archiveSearch.waitFor({ state: 'visible', timeout: 15_000 });
            await archiveSearch.fill(student.code);

            const row = dirPage.locator('tr').filter({ hasText: student.code }).first();
            await row.waitFor({ state: 'visible', timeout: 20_000 });

            // Duyệt thủ tục (vòng 2)
            const staffApproveBtn = row.getByRole('button', { name: /Duyệt thủ tục/i });
            await staffApproveBtn.waitFor({ state: 'visible', timeout: 15_000 });
            await staffApproveBtn.click();

            // Đợi nút Giám đốc chương trình ký xuất hiện và ký số Giấy xác nhận
            const signBtn = row.getByRole('button', { name: /Giám đốc chương trình ký|Ký Giấy xác nhận/i });
            await signBtn.waitFor({ state: 'visible', timeout: 25_000 });
            await signBtn.click();

            const confirmSign = dirPage.locator('.ant-popconfirm:visible').getByRole('button', { name: /^Ký số$/i });
            await confirmSign.waitFor({ state: 'visible', timeout: 10_000 });
            await confirmSign.click();

            await expect(row.getByRole('button', { name: /Xem Giấy xác nhận/i })).toBeVisible({ timeout: 30_000 });
            dirMonitor.assertClean('Chặng 6 - Giám đốc chương trình duyệt & ký Giấy xác nhận');
        } finally {
            await dirCtx.close();
        }

        // 4. SV xác nhận hoàn tất & mở Giấy xác nhận hoàn thành
        const finalStuCtx = await browser.newContext();
        const finalStuPage = await finalStuCtx.newPage();
        const finalStuMonitor = attachHealthMonitor(finalStuPage, 'Chặng6-SV-Completed');

        try {
            await loginViaUI(finalStuPage, student.email, student.password);
            await finalStuPage.goto('/student/submissions', { waitUntil: 'networkidle' });

            const certBtn = finalStuPage.getByRole('button', { name: /Xem giấy xác nhận hoàn thành/i }).first();
            await certBtn.waitFor({ state: 'visible', timeout: 20_000 });
            await certBtn.click();

            await expect(finalStuPage.locator('.ant-modal-content').filter({ hasText: /Giấy Xác Nhận/i }).last()).toBeVisible({ timeout: 20_000 });
            finalStuMonitor.assertClean('Chặng 6 - SV xem Giấy xác nhận');
        } finally {
            await finalStuCtx.close();
        }
    });
});

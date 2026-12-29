import { test, expect, chromium } from '@playwright/test';
import {
    attachHealthMonitor,
    loadTgbContext,
    loginViaUI,
} from './helpers/domainUiHelpers.js';

const BASE_URL = process.env.E2E_BASE_URL || 'https://doanvcns-tdmu.tech';
const HEADLESS = process.env.E2E_HEADLESS === '1';
const IS_MOBILE_UI = process.env.E2E_MOBILE === '1';
const SLOW_MO = Number(process.env.E2E_SLOW_MO ?? (HEADLESS ? 0 : 280));
const KEEP_OPEN_MS = Number(process.env.E2E_KEEP_OPEN_MS ?? (HEADLESS ? 0 : 4000));
const SCREEN_WIDTH = Number(process.env.E2E_SCREEN_WIDTH || 1920);
const SCREEN_HEIGHT = Number(process.env.E2E_SCREEN_HEIGHT || 1040);

const ROLE_GRADING_PLAN = {
    CHAIRMAN: {
        label: 'Chủ tịch HĐ 02',
        rubricLevel: 'Tốt',
        comment: 'Đề tài hoàn thiện tốt, kiến trúc rõ ràng và bám sát mục tiêu đề ra.',
        columnIndex: 0,
    },
    SECRETARY: {
        label: 'Thư ký HĐ 02',
        rubricLevel: 'Khá',
        comment: 'Báo cáo trình bày mạch lạc, cần bổ sung thêm kịch bản kiểm thử biên.',
        columnIndex: 1,
    },
    REVIEWER: {
        label: 'Phản biện HĐ 02',
        rubricLevel: 'Tốt',
        comment: 'Sản phẩm chạy ổn định, đáp ứng tốt yêu cầu thực tiễn và trả lời phản biện rõ ràng.',
        columnIndex: 2,
    },
};

async function openGradingPageViaUI(page) {
    const mobileMenuBtn = page.locator('button[aria-label="Mở menu điều hướng"]');
    if (await mobileMenuBtn.isVisible().catch(() => false)) {
        await mobileMenuBtn.click();
    }

    const gradingMenuItem = page.getByText('Phiếu chấm bảo vệ', { exact: true }).last();
    await gradingMenuItem.waitFor({ state: 'visible', timeout: 20_000 });
    await gradingMenuItem.click();
    await page.waitForURL(/\/lecturer\/grading/, { timeout: 25_000 });
}

function getCandidateLocator(page, studentCode) {
    const desktopRow = page.locator('tr').filter({ hasText: studentCode }).first();
    const mobileCard = page.locator('div.rounded-xl').filter({ hasText: studentCode }).first();
    return { desktopRow, mobileCard };
}

async function waitCandidateContainer(page, studentCode) {
    const { desktopRow, mobileCard } = getCandidateLocator(page, studentCode);
    await expect
        .poll(
            async () =>
                (await desktopRow.isVisible().catch(() => false)) ||
                (await mobileCard.isVisible().catch(() => false)),
            { timeout: 25_000 },
        )
        .toBe(true);

    if (await desktopRow.isVisible().catch(() => false)) {
        return desktopRow;
    }
    return mobileCard;
}

test.describe('Demo trực tiếp 3 cửa sổ Chrome Giảng viên đồng thời — HĐ 02 (doanvcns-tdmu.tech)', () => {
    test('3 thành viên HĐ 02 tương tác 100% UI Chrome, xem PDF, chấm & khóa phiếu song song không xung đột', async () => {
        const ctxData = loadTgbContext();
        const { council2Members, student } = ctxData.accounts;

        const orderedRoles = ['CHAIRMAN', 'SECRETARY', 'REVIEWER'];
        const members = orderedRoles.map((role) => {
            const found = council2Members.find((m) => m.roleInCouncil === role);
            if (!found) {
                throw new Error(`Không tìm thấy thành viên ${role} của Hội đồng 02 trong tgb-context.json`);
            }
            return found;
        });

        const winWidth = IS_MOBILE_UI ? 460 : Math.floor(SCREEN_WIDTH / 3);
        const winHeight = IS_MOBILE_UI ? Math.min(940, SCREEN_HEIGHT) : SCREEN_HEIGHT;

        const sessions = await Promise.all(
            members.map(async (member) => {
                const plan = ROLE_GRADING_PLAN[member.roleInCouncil];
                const winX = plan.columnIndex * (IS_MOBILE_UI ? 470 : winWidth);

                const browserInstance = await chromium.launch({
                    channel: 'chrome',
                    headless: HEADLESS,
                    slowMo: SLOW_MO,
                    args: [
                        `--window-position=${winX},0`,
                        `--window-size=${winWidth},${winHeight}`,
                        '--no-first-run',
                        '--no-default-browser-check',
                    ],
                });

                const context = await browserInstance.newContext({
                    baseURL: BASE_URL,
                    viewport: IS_MOBILE_UI ? { width: 390, height: 844 } : null,
                    deviceScaleFactor: IS_MOBILE_UI ? 2 : undefined,
                    isMobile: IS_MOBILE_UI,
                    hasTouch: IS_MOBILE_UI,
                });
                const page = await context.newPage();
                await page.bringToFront();
                const monitor = attachHealthMonitor(page, `3GV-${member.roleInCouncil}`);
                return { member, plan, browserInstance, context, page, monitor };
            }),
        );

        try {
            // Bước 1: 3 GV đăng nhập & điều hướng thuần UI qua menu "Phiếu chấm bảo vệ" -> vào chấm Tạ Gia Bảo
            await Promise.all(
                sessions.map(async ({ member, page }) => {
                    await loginViaUI(page, member.email, member.password);
                    await openGradingPageViaUI(page);

                    const candidateBox = await waitCandidateContainer(page, student.code);
                    await candidateBox
                        .getByRole('button', { name: /Vào chấm điểm|Tiếp tục chấm|Vào chấm|Tiếp tục/i })
                        .first()
                        .click();

                    await page.waitForURL(/\/lecturer\/grading\/sheet\/\d+/, { timeout: 35_000 });
                    await page.locator('textarea[placeholder*="Nhập nhận xét"]').first().waitFor({ state: 'visible', timeout: 40_000 });
                }),
            );

            // Bước 2: Song song mở Drawer kiểm tra tài liệu số (PDF hiển thị trên UI iframe) & chấm điểm Rubric + nhận xét
            await Promise.all(
                sessions.map(async ({ page, plan }) => {
                    const desktopDossierBtn = page.getByRole('button', { name: /Tài liệu & Nhận xét/i }).first();
                    const mobileDossierBtn = page.getByRole('button', { name: /Hồ sơ/i }).first();

                    if (await desktopDossierBtn.isVisible().catch(() => false)) {
                        await desktopDossierBtn.click();
                    } else {
                        await mobileDossierBtn.click();
                    }

                    const drawer = page.locator('[role="dialog"]').filter({ hasText: 'Hồ sơ Tài liệu & Nhận xét GVHD' }).last();
                    await drawer.waitFor({ state: 'visible', timeout: 15_000 });

                    const filesTab = drawer.getByRole('tab', { name: /Tài liệu số/i });
                    await filesTab.click();

                    const pdfRow = drawer.locator('div.p-3', { hasText: 'Báo cáo toàn văn (PDF)' }).first();
                    await pdfRow.waitFor({ state: 'visible', timeout: 15_000 });

                    await pdfRow.getByRole('button', { name: /\bXem$/i }).click();

                    const previewDialog = page.locator('[role="dialog"]').filter({ has: page.locator('iframe') }).last();
                    await previewDialog.waitFor({ state: 'visible', timeout: 20_000 });
                    const iframeSrc = await previewDialog.locator('iframe').first().getAttribute('src');
                    expect(iframeSrc).toBeTruthy();

                    const previewClose = previewDialog.getByRole('button', { name: /Close|Đóng/i }).first();
                    if (await previewClose.isVisible().catch(() => false)) {
                        await previewClose.click();
                    } else {
                        await page.keyboard.press('Escape');
                    }
                    await previewDialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});

                    const drawerClose = drawer.getByRole('button', { name: /Close|Đóng/i }).first();
                    if (await drawerClose.isVisible().catch(() => false)) {
                        await drawerClose.click();
                    } else {
                        await page.keyboard.press('Escape');
                    }
                    await drawer.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});

                    // Điền nhanh điểm từng nhóm Rubric theo mức tương ứng của từng vai trò
                    const quickFillBtns = page.locator(`button[aria-label^="Điền mục chưa chấm mức ${plan.rubricLevel}"]`);
                    const groupCount = await quickFillBtns.count();
                    expect(groupCount).toBeGreaterThan(0);

                    for (let i = 0; i < groupCount; i += 1) {
                        await quickFillBtns.nth(i).click();
                    }

                    const commentInput = page.locator('textarea[placeholder*="Nhập nhận xét"]').first();
                    await commentInput.fill(plan.comment);
                }),
            );

            // Bước 2b: Đồng thời bấm "Lưu nháp" trên cả 3 cửa sổ -> kiểm tra không xung đột
            await Promise.all(
                sessions.map(async ({ page }) => {
                    const saveBtn = page.getByRole('button', { name: /Lưu nháp/i }).first();
                    await expect(saveBtn).toBeEnabled({ timeout: 15_000 });
                    await saveBtn.click();
                    await expect(page.getByText(/Đã lưu nháp phiếu chấm/i).first()).toBeVisible({ timeout: 25_000 });
                }),
            );

            // Bước 3: Mở Popconfirm xác nhận trên cả 3 cửa sổ, sau đó đồng thời bấm "Xác nhận khóa" cùng lúc
            const confirmButtons = await Promise.all(
                sessions.map(async ({ page }) => {
                    const lockBtn = page.getByRole('button', { name: /Nộp & Khóa phiếu/i }).first();
                    await expect(lockBtn).toBeEnabled({ timeout: 15_000 });
                    await lockBtn.click();

                    const confirmLock = page.locator('.ant-popconfirm:visible').getByRole('button', { name: /Xác nhận khóa/i }).last();
                    await confirmLock.waitFor({ state: 'visible', timeout: 10_000 });
                    return confirmLock;
                }),
            );

            await Promise.all(
                sessions.map(async ({ page }, idx) => {
                    await confirmButtons[idx].click();
                    await expect(page.getByText(/Đã nộp và khóa phiếu chấm cá nhân/i).first()).toBeVisible({ timeout: 30_000 });
                }),
            );

            // Bước 4: Cửa sổ Chủ tịch HĐ 02 xuất PDF & quay lại danh sách bằng nút UI "Quay lại" -> Khóa sổ điểm
            const chairSession = sessions.find((s) => s.member.roleInCouncil === 'CHAIRMAN');
            const { page: chairPage, context: chairContext } = chairSession;

            await chairPage.waitForLoadState('networkidle').catch(() => {});
            await chairPage.locator('.ant-message-notice').first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
            await chairPage.waitForTimeout(500);

            const openedPopups = [];
            chairContext.on('page', (popup) => openedPopups.push(popup));

            const desktopExportBtn = chairPage.getByRole('button', { name: /^Xuất PDF$/i }).first();
            if (await desktopExportBtn.isVisible().catch(() => false)) {
                await desktopExportBtn.click();
            } else {
                const moreBtn = chairPage.locator('button[aria-label="Mở menu câu hỏi AI, in hoặc xuất PDF"]');
                await moreBtn.waitFor({ state: 'visible', timeout: 15_000 });
                await moreBtn.click();
                const exportMenuItem = chairPage.locator('.ant-dropdown-menu-item', { hasText: 'Xuất PDF' }).last();
                await exportMenuItem.waitFor({ state: 'visible', timeout: 10_000 });
                await exportMenuItem.click();
            }

            await expect(chairPage.getByText(/Đã xuất PDF phiếu chấm/i).first()).toBeVisible({ timeout: 30_000 });
            for (const popup of openedPopups) {
                await popup.close().catch(() => {});
            }

            // Bấm nút "Quay lại" trên UI để về /lecturer/grading (không dùng page.goto)
            const backBtn = chairPage
                .locator('#view-grading-sheet button')
                .filter({ has: chairPage.locator('.anticon-arrow-left') })
                .first();
            await backBtn.waitFor({ state: 'visible', timeout: 15_000 });
            await backBtn.click();
            await chairPage.waitForURL(/\/lecturer\/grading/, { timeout: 25_000 });

            const chairBox = await waitCandidateContainer(chairPage, student.code);

            // Trên desktop luôn hiện 3 chip CT/TK/PB; trên mobile nếu backend đã tính sẵn điểm tổng kết tạm thời sẽ hiện "TK: X.XX / 10"
            const hasChips = await chairBox.getByText('TK', { exact: true }).first().isVisible().catch(() => false);
            if (hasChips) {
                await expect(chairBox.getByText('CT', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
                await expect(chairBox.getByText('TK', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
                await expect(chairBox.getByText('PB', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
            } else {
                await expect(chairBox.getByText(/TK:\s*\d+(\.\d+)?\s*\/\s*10/i).first()).toBeVisible({ timeout: 15_000 });
            }

            const lockBookBtn = chairBox.getByRole('button', { name: /Khóa sổ điểm|Khóa sổ/i }).first();
            await expect(lockBookBtn).toBeEnabled({ timeout: 15_000 });
            await lockBookBtn.click();

            await expect(chairPage.getByText(/Đã khóa sổ điểm Hội đồng thành công/i).first()).toBeVisible({ timeout: 25_000 });

            // Xác nhận 0 lỗi console / pageerror / HTTP >= 400 trên cả 3 cửa sổ
            for (const { monitor, member } of sessions) {
                monitor.assertClean(`3GV-${member.roleInCouncil}`);
            }

            if (KEEP_OPEN_MS > 0) {
                await chairPage.waitForTimeout(KEEP_OPEN_MS);
            }
        } catch (err) {
            for (const { monitor, member } of sessions) {
                const e = monitor.getErrors();
                if (e.pageErrors.length || e.httpErrors.length || e.consoleErrors.length) {
                    console.error(`[RUNTIME ERRORS - ${member.roleInCouncil}]`, JSON.stringify(e, null, 2));
                }
            }
            throw err;
        } finally {
            await Promise.allSettled(sessions.map(({ browserInstance }) => browserInstance.close()));
        }
    });
});

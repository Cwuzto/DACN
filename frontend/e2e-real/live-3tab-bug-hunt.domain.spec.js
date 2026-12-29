import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, chromium } from '@playwright/test';
import { loadTgbContext } from './helpers/domainUiHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(FRONTEND_ROOT, 'test-results', 'live-3tab-bug-hunt');
const SCREENSHOT_DIR = path.join(OUTPUT_DIR, 'screenshots');

const BASE_URL = process.env.E2E_BASE_URL || 'https://doanvcns-tdmu.tech';
const HEADLESS = process.env.E2E_HEADLESS === '1';
const SLOW_MO = Number(process.env.E2E_SLOW_MO ?? (HEADLESS ? 0 : 250));
const KEEP_OPEN_MS = Number(process.env.E2E_KEEP_OPEN_MS ?? (HEADLESS ? 0 : 5000));
const SCREEN_WIDTH = Number(process.env.E2E_SCREEN_WIDTH || 1920);
const SCREEN_HEIGHT = Number(process.env.E2E_SCREEN_HEIGHT || 1040);

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function safeSlug(text) {
    return String(text || 'step')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
}

function createBugCollector(page, windowLabel, allFindings) {
    let currentStep = 'init';
    const seenKeys = new Set();
    const stepLog = [];

    const record = async (kind, severity, message, extra = {}) => {
        const dedupeKey = `${windowLabel}|${currentStep}|${kind}|${message.slice(0, 140)}`;
        if (seenKeys.has(dedupeKey)) return;
        seenKeys.add(dedupeKey);

        let screenshotPath = null;
        if (extra.captureScreenshot !== false) {
            const filename = `${safeSlug(windowLabel)}__${safeSlug(currentStep)}__${safeSlug(kind)}__${Date.now()}.png`;
            const fullPath = path.join(SCREENSHOT_DIR, filename);
            try {
                await page.screenshot({ path: fullPath, fullPage: false, timeout: 8000 });
                screenshotPath = path.relative(FRONTEND_ROOT, fullPath).replace(/\\/g, '/');
            } catch {
                screenshotPath = null;
            }
        }

        const entry = {
            timestamp: new Date().toISOString(),
            window: windowLabel,
            step: currentStep,
            url: (() => {
                try {
                    return page.url();
                } catch {
                    return '';
                }
            })(),
            kind,
            severity,
            message,
            screenshot: screenshotPath,
            ...(extra.details ? { details: extra.details } : {}),
        };
        allFindings.push(entry);
        // Log gọn ra terminal để dễ theo dõi khi đang chạy
        const icon = severity === 'P0' ? '🔴' : severity === 'P1' ? '🟠' : '🟡';
        console.log(`${icon} [${windowLabel}] (${severity}/${kind}) @ ${currentStep}: ${message}`);
    };

    page.on('pageerror', (err) => {
        record('PAGEERROR', 'P0', err?.message || String(err));
    });

    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            const text = msg.text();
            if (text.includes('favicon.ico')) return;
            const sev = /TypeError|ReferenceError|Cannot read|Uncaught|Hydration/i.test(text) ? 'P0' : 'P2';
            record('CONSOLE_ERROR', sev, text);
        }
    });

    page.on('response', (res) => {
        const status = res.status();
        const url = res.url();
        if (status >= 400 && !url.includes('favicon.ico')) {
            const method = res.request().method();
            const isExpectedAuthCheck = status === 401 && url.includes('/auth/me') && currentStep.includes('portal');
            if (isExpectedAuthCheck) return;
            const sev = status >= 500 ? 'P0' : status === 404 || status === 403 ? 'P1' : 'P2';
            record('HTTP_ERROR', sev, `HTTP ${status} ${method} ${url}`);
        }
    });

    return {
        setStep(stepName) {
            currentStep = stepName;
            stepLog.push({ step: stepName, at: new Date().toISOString() });
            console.log(`▶ [${windowLabel}] ${stepName}`);
        },
        record,
        getStepLog() {
            return stepLog;
        },
        async runStep(stepName, fn) {
            this.setStep(stepName);
            try {
                await fn();
            } catch (err) {
                await record('STEP_EXCEPTION', 'P1', err?.message || String(err));
            }
        },
        async saveCheckpoint(name) {
            const filename = `checkpoint__${safeSlug(windowLabel)}__${safeSlug(name)}.png`;
            const fullPath = path.join(SCREENSHOT_DIR, filename);
            try {
                await page.screenshot({ path: fullPath, fullPage: false, timeout: 8000 });
            } catch {
                // ignore
            }
        },
        async auditPageHealth(routeLabel) {
            await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
            await page.waitForTimeout(700);

            const bodyText = await page.evaluate(() => (document.body?.innerText || '').trim()).catch(() => '');
            if (!bodyText || bodyText.length < 20) {
                await record('BLANK_PAGE', 'P0', `Trang trắng hoặc gần như rỗng tại ${routeLabel}`);
                return;
            }
            if (/Đã xảy ra lỗi không mong muốn|RouteError|ChunkLoadError|Failed to fetch dynamically imported module/i.test(bodyText)) {
                await record('ROUTE_ERROR_UI', 'P0', `Phát hiện giao diện báo lỗi crash tại ${routeLabel}`);
            }
            if (/Không tìm thấy trang|404\s*-\s*Không tìm thấy|Bạn không có quyền truy cập/i.test(bodyText)) {
                await record('ACCESS_OR_404_UI', 'P1', `Hiển thị thông báo 404 hoặc không có quyền truy cập tại ${routeLabel}`);
            }
            // Kiểm tra nút có ký tự emoji thô (vi phạm rule UI)
            const hasBadSpin = await page.locator('.ant-spin-spinning').count().catch(() => 0);
            if (hasBadSpin > 0) {
                await page.waitForTimeout(3500);
                const stillSpinning = await page.locator('.ant-spin-spinning').count().catch(() => 0);
                if (stillSpinning > 0) {
                    await record('STUCK_SPINNER', 'P1', `Spinner vẫn quay sau >4s tại ${routeLabel}`);
                }
            }
            // Kiểm tra lỗi React/Ant Design cảnh báo bảng rỗng do lỗi API
            const hasErrorAlert = await page.locator('.ant-alert-error, .ant-result-error, .ant-result-500, .ant-result-403').count().catch(() => 0);
            if (hasErrorAlert > 0) {
                const errText = await page
                    .locator('.ant-alert-error, .ant-result-error, .ant-result-500, .ant-result-403')
                    .first()
                    .innerText()
                    .catch(() => '');
                await record('UI_ERROR_BANNER', 'P1', `Banner lỗi hiển thị tại ${routeLabel}: ${errText.replace(/\s+/g, ' ').slice(0, 180)}`);
            }
            // Kiểm tra overflow ngang ở viewport desktop
            const overflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth - window.innerWidth;
            }).catch(() => 0);
            if (overflow > 40) {
                await record('HORIZONTAL_OVERFLOW', 'P2', `Tràn lề ngang ${overflow}px tại ${routeLabel}`, { captureScreenshot: false });
            }
        },
    };
}

async function loginFromCurrentOrHome(page, collector, email, password, expectedPathRegex) {
    await collector.runStep(`login-ui-${email.split('@')[0]}`, async () => {
        if (!page.url().includes(BASE_URL)) {
            await page.goto('/?login=true', { waitUntil: 'domcontentloaded' });
        } else if (!(await page.locator('input[type="email"]').first().isVisible().catch(() => false))) {
            await page.goto('/?login=true', { waitUntil: 'domcontentloaded' });
        }

        const emailInput = page.locator('input[type="email"]').first();
        await emailInput.waitFor({ state: 'visible', timeout: 25_000 });
        await emailInput.fill(email);

        const passwordInput = page.locator('input[type="password"]').first();
        await passwordInput.fill(password);

        const submitBtn = page.locator('button[type="submit"]').first();
        await submitBtn.click();

        await emailInput.waitFor({ state: 'hidden', timeout: 30_000 });
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
        await page.waitForTimeout(800);

        if (expectedPathRegex && !expectedPathRegex.test(page.url())) {
            await collector.record('LOGIN_REDIRECT_MISMATCH', 'P1', `Đăng nhập xong nhưng URL là ${page.url()} (kỳ vọng ${expectedPathRegex})`);
        }
    });
}

async function logoutViaUI(page, collector) {
    await collector.runStep('logout-ui', async () => {
        const mobileMenuBtn = page.locator('button[aria-label="Mở menu điều hướng"]');
        if (await mobileMenuBtn.isVisible().catch(() => false)) {
            await mobileMenuBtn.click();
            await page.waitForTimeout(300);
        }

        const logoutBtn = page.locator('button[title="Đăng xuất khỏi hệ thống"]:visible, button:has-text("Đăng xuất"):visible').first();
        await logoutBtn.waitFor({ state: 'visible', timeout: 15_000 });
        await logoutBtn.click();

        // Xử lý modal/popconfirm xác nhận nếu có
        await page.waitForTimeout(500);
        const confirmBtn = page.locator('.ant-modal-confirm button.ant-btn-primary, .ant-popover button.ant-btn-primary').first();
        if (await confirmBtn.isVisible().catch(() => false)) {
            await confirmBtn.click();
        }
        await page.waitForTimeout(1000);
    });
}

async function closeTopOverlay(page) {
    for (let i = 0; i < 3; i += 1) {
        const closeBtn = page.locator('.ant-modal-wrap:visible .ant-modal-close, .ant-drawer-open .ant-drawer-close').last();
        if (await closeBtn.isVisible().catch(() => false)) {
            await closeBtn.click().catch(() => {});
            await page.waitForTimeout(350);
        } else {
            await page.keyboard.press('Escape').catch(() => {});
            await page.waitForTimeout(250);
        }
    }
}

async function verifyIframeDialog(page, collector, label) {
    const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('iframe') }).last();
    await dialog.waitFor({ state: 'visible', timeout: 20_000 });
    const iframe = dialog.locator('iframe').first();
    const src = await iframe.getAttribute('src');
    if (!src) {
        await collector.record('PDF_IFRAME_EMPTY', 'P1', `Modal xem trước ${label} có iframe nhưng src rỗng`);
    } else if (/^javascript:|^data:text\/html/i.test(src)) {
        await collector.record('UNSAFE_IFRAME_SRC', 'P0', `Modal ${label} chứa iframe src không an toàn: ${src}`);
    } else {
        await page.waitForTimeout(1800);
        await collector.saveCheckpoint(`pdf-${label}`);
    }
    await closeTopOverlay(page);
}

async function launchColumnWindow(columnIndex, winWidth, winHeight) {
    const winX = columnIndex * winWidth;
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
        viewport: null,
        deviceScaleFactor: undefined,
    });
    const page = await context.newPage();
    await page.bringToFront();
    return { browserInstance, context, page };
}

test.describe('Kiểm thử E2E 3 cửa sổ Chrome trực tiếp (100% UI) — doanvcns-tdmu.tech', () => {
    test('Quét lỗi toàn hệ thống song song: Admin | GVHD/Giám đốc chương trình | Portal & Sinh viên', async () => {
        test.setTimeout(600_000);

        const ctxData = loadTgbContext();
        const { admin, mentor, director, student } = ctxData.accounts;

        const allFindings = [];
        const startedAt = new Date().toISOString();
        const winWidth = Math.floor(SCREEN_WIDTH / 3);
        const winHeight = SCREEN_HEIGHT;

        const [wAdmin, wLecturer, wStudent] = await Promise.all([
            launchColumnWindow(0, winWidth, winHeight),
            launchColumnWindow(1, winWidth, winHeight),
            launchColumnWindow(2, winWidth, winHeight),
        ]);

        const cAdmin = createBugCollector(wAdmin.page, 'W1-ADMIN', allFindings);
        const cLecturer = createBugCollector(wLecturer.page, 'W2-LECTURER', allFindings);
        const cStudent = createBugCollector(wStudent.page, 'W3-STUDENT', allFindings);

        try {
            // =========================================================================
            // CHẶNG 0: Portal công khai (W3) + Đăng nhập 3 vai trò thuần UI song song
            // =========================================================================
            await Promise.all([
                (async () => {
                    await cAdmin.runStep('admin-open-login', async () => {
                        await wAdmin.page.goto('/?login=true', { waitUntil: 'domcontentloaded' });
                    });
                    await loginFromCurrentOrHome(wAdmin.page, cAdmin, admin.email, admin.password, /\/admin/);
                    await cAdmin.saveCheckpoint('dashboard');
                })(),

                (async () => {
                    await cLecturer.runStep('lecturer-open-login', async () => {
                        await wLecturer.page.goto('/?login=true', { waitUntil: 'domcontentloaded' });
                    });
                    await loginFromCurrentOrHome(wLecturer.page, cLecturer, mentor.email, mentor.password, /\/lecturer/);
                    await cLecturer.saveCheckpoint('dashboard');
                })(),

                (async () => {
                    await cStudent.runStep('portal-hero-and-announcements', async () => {
                        await wStudent.page.goto('/', { waitUntil: 'domcontentloaded' });
                        await wStudent.page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
                        await wStudent.page.waitForTimeout(800);
                        await cStudent.auditPageHealth('Portal /');
                        await cStudent.saveCheckpoint('portal-hero');

                        const ctaBtn = wStudent.page.getByRole('button', { name: /Xem thông báo mới nhất/i })
                            .or(wStudent.page.getByRole('link', { name: /Xem thông báo mới nhất/i }))
                            .first();
                        if (await ctaBtn.isVisible().catch(() => false)) {
                            await ctaBtn.click();
                            await wStudent.page.waitForTimeout(900);
                            const currentUrl = wStudent.page.url();
                            const inView = await wStudent.page.evaluate(() => {
                                const el = document.querySelector('#announcements');
                                if (!el) return { exists: false, top: null };
                                const rect = el.getBoundingClientRect();
                                return { exists: true, top: Math.round(rect.top) };
                            }).catch(() => ({ exists: false, top: null }));

                            if (!inView.exists && !currentUrl.includes('#announcements')) {
                                await cStudent.record('PORTAL_CTA_BROKEN', 'P1', `Bấm "Xem thông báo mới nhất" nhưng không thấy #announcements và URL là ${currentUrl}`);
                            } else if (inView.exists && inView.top > windowHeightSafe()) {
                                await cStudent.record('PORTAL_CTA_NO_SCROLL', 'P2', `Bấm "Xem thông báo mới nhất" nhưng #announcements vẫn nằm ngoài viewport (top=${inView.top}px)`);
                            }
                            await cStudent.saveCheckpoint('portal-after-cta');
                        } else {
                            await cStudent.record('PORTAL_CTA_MISSING', 'P2', 'Không tìm thấy nút "Xem thông báo mới nhất" trên PortalHero');
                        }

                        // Mở đăng nhập từ nút trên Portal UI
                        const loginTrigger = wStudent.page.getByRole('button', { name: /Đăng nhập/i }).first();
                        if (await loginTrigger.isVisible().catch(() => false)) {
                            await loginTrigger.click();
                            await wStudent.page.waitForTimeout(400);
                        } else {
                            await wStudent.page.goto('/?login=true', { waitUntil: 'domcontentloaded' });
                        }
                    });
                    await loginFromCurrentOrHome(wStudent.page, cStudent, student.email, student.password, /\/student/);
                    await cStudent.saveCheckpoint('dashboard');
                })(),
            ]);

            // =========================================================================
            // CHẶNG 1 + 2: Quét toàn bộ menu/màn hình & kiểm thử chuyên sâu Đợt A–D song song
            // =========================================================================
            await Promise.all([
                // ---------------- CỬA SỔ 1: ADMIN ----------------
                (async () => {
                    const p = wAdmin.page;
                    const adminRoutes = [
                        '/admin/dashboard',
                        '/admin/project-periods',
                        '/admin/project-enrollments',
                        '/admin/topics',
                        '/admin/outline-councils',
                        '/admin/defense-councils',
                        '/admin/grading',
                        '/admin/reports',
                        '/admin/portal',
                        '/admin/permissions',
                        '/admin/rubric-management',
                        '/admin/users',
                        '/admin/master-data',
                        '/admin/audit-logs',
                    ];

                    for (const route of adminRoutes) {
                        await cAdmin.runStep(`admin-route-${route}`, async () => {
                            await p.goto(route, { waitUntil: 'domcontentloaded' });
                            await cAdmin.auditPageHealth(route);

                            if (route === '/admin/permissions') {
                                await cAdmin.saveCheckpoint('admin-permissions');
                                // Kiểm tra hiển thị 2 nhóm quyền THU_KY và GIAM_DOC_CHUONG_TRINH
                                for (const roleLabel of ['Thư ký', 'Giám đốc chương trình']) {
                                    const item = p.getByText(roleLabel, { exact: false }).first();
                                    if (await item.isVisible().catch(() => false)) {
                                        await item.click().catch(() => {});
                                        await p.waitForTimeout(600);
                                        const text = await p.evaluate(() => document.body.innerText || '').catch(() => '');
                                        if (!text.includes('Xem giám sát') && !text.includes('VIEW_PROJECT_OVERSIGHT')) {
                                            await cAdmin.record('RBAC_CHECK_NOTE', 'P2', `Không thấy nhãn VIEW_PROJECT_OVERSIGHT rõ ràng khi xem nhóm ${roleLabel} (cần kiểm tra DB seed thủ công)`, { captureScreenshot: false });
                                        }
                                    }
                                }
                            }

                            if (route === '/admin/defense-councils') {
                                await cAdmin.saveCheckpoint('admin-defense-councils');
                                // Thử mở chi tiết hội đồng đầu tiên
                                const detailBtn = p.locator('a[href*="/admin/defense-councils/"], button:has-text("Chi tiết")').first();
                                if (await detailBtn.isVisible().catch(() => false)) {
                                    await detailBtn.click();
                                    await p.waitForTimeout(1000);
                                    await cAdmin.auditPageHealth('defense-council-detail');
                                    await cAdmin.saveCheckpoint('defense-council-detail');
                                }
                            }

                            if (route === '/admin/grading') {
                                await cAdmin.saveCheckpoint('admin-grading');
                            }
                        });
                    }

                    // Kiểm thử chuyên sâu /admin/oversight (Đợt A–D, an toàn dữ liệu)
                    await cAdmin.runStep('admin-oversight-deep-check', async () => {
                        await p.goto('/admin/oversight', { waitUntil: 'domcontentloaded' });
                        await cAdmin.auditPageHealth('/admin/oversight');
                        await cAdmin.saveCheckpoint('oversight-overview');

                        // Tab Kho Hồ Sơ Lưu Chiểu Toàn Khóa
                        const archiveTab = p.getByRole('tab', { name: /Kho Hồ Sơ Lưu Chiểu/i }).first();
                        if (await archiveTab.isVisible().catch(() => false)) {
                            await archiveTab.click();
                            await p.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
                            await p.waitForTimeout(900);
                            await cAdmin.auditPageHealth('oversight:ARCHIVE_REPOSITORY');
                            await cAdmin.saveCheckpoint('oversight-archive');

                            // Kiểm tra nút Nhắc nộp hàng loạt (chỉ kiểm tra hiển thị, KHÔNG gửi thật)
                            const remindBtn = p.getByRole('button', { name: /Nhắc nộp hàng loạt/i }).first();
                            const remindVisible = await remindBtn.isVisible().catch(() => false);
                            if (!remindVisible) {
                                await cAdmin.record('ARCHIVE_BULK_REMIND_MISSING', 'P2', 'Không thấy nút "Nhắc nộp hàng loạt" ở tab Kho Lưu Chiểu (kiểm tra quyền canManageArchiveWindow)');
                            }

                            // Mở modal Tải chung ZIP -> kiểm tra bộ lọc -> đóng (KHÔNG xuất thật)
                            const zipBtn = p.getByRole('button', { name: /Tải chung ZIP/i }).first();
                            if (await zipBtn.isVisible().catch(() => false)) {
                                await zipBtn.click();
                                await p.waitForTimeout(700);
                                await cAdmin.saveCheckpoint('oversight-zip-modal');
                                await closeTopOverlay(p);
                            }

                            // Mở Drawer chi tiết 1 sinh viên -> thử nút Xem trước PDF inline
                            const detailRowBtn = p.locator('tbody tr button').first();
                            if (await detailRowBtn.isVisible().catch(() => false)) {
                                await detailRowBtn.click();
                                await p.waitForTimeout(1000);
                                const drawer = p.locator('.ant-drawer-open').last();
                                if (await drawer.isVisible().catch(() => false)) {
                                    await cAdmin.saveCheckpoint('oversight-archive-drawer');
                                    const previewBtn = drawer.getByRole('button', { name: /Xem trước/i }).first();
                                    if (await previewBtn.isVisible().catch(() => false)) {
                                        await previewBtn.click();
                                        await verifyIframeDialog(p, cAdmin, 'admin-archive-inline');
                                    }
                                    await closeTopOverlay(p);
                                }
                            }
                        } else {
                            await cAdmin.record('TAB_MISSING', 'P1', 'Không tìm thấy tab "Kho Hồ Sơ Lưu Chiểu" trên /admin/oversight');
                        }

                        // Tab Hàng Đợi Thẩm Định + các sub-tab
                        const queueTab = p.getByRole('tab', { name: /Hàng Đợi Thẩm Định/i }).first();
                        if (await queueTab.isVisible().catch(() => false)) {
                            await queueTab.click();
                            await p.waitForTimeout(800);
                            const subTabs = [
                                /Gia hạn hạn nộp cá nhân/i,
                                /Đơn rút \/ bảo lưu sau QĐ/i,
                                /Vắng bảo vệ có phép/i,
                                /Phúc khảo điểm bảo vệ/i,
                            ];
                            for (const rx of subTabs) {
                                const sub = p.getByRole('tab', { name: rx }).first();
                                if (await sub.isVisible().catch(() => false)) {
                                    await sub.click();
                                    await p.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
                                    await p.waitForTimeout(700);
                                    await cAdmin.auditPageHealth(`oversight-subtab:${rx}`);
                                } else {
                                    await cAdmin.record('SUBTAB_MISSING', 'P1', `Không thấy sub-tab ${rx} trong Hàng Đợi Thẩm Định`);
                                }
                            }
                            await cAdmin.saveCheckpoint('oversight-grade-appeals');
                        }

                        // Tab Quyết định hành chính
                        const decisionTab = p.getByRole('tab', { name: /Quyết định hành chính/i }).first();
                        if (await decisionTab.isVisible().catch(() => false)) {
                            await decisionTab.click();
                            await p.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
                            await p.waitForTimeout(900);
                            await cAdmin.auditPageHealth('oversight:ADMINISTRATIVE_DECISIONS');
                            await cAdmin.saveCheckpoint('oversight-decisions');

                            // Kiểm tra Xem bản scan nếu có QĐ đã upload PDF
                            const viewScanBtn = p.getByRole('button', { name: /Xem bản scan/i }).first();
                            if (await viewScanBtn.isVisible().catch(() => false)) {
                                await viewScanBtn.click();
                                await verifyIframeDialog(p, cAdmin, 'decision-scan-pdf');
                            }

                            // Mở modal Ban hành Quyết định -> bấm Tự sinh số -> KHÔNG lưu -> đóng
                            const issueBtn = p.getByRole('button', { name: /Ban hành Quyết định/i }).first();
                            if (await issueBtn.isVisible().catch(() => false)) {
                                await issueBtn.click();
                                await p.waitForTimeout(600);
                                const autoNumBtn = p.getByRole('button', { name: /Tự sinh số/i }).first();
                                if (await autoNumBtn.isVisible().catch(() => false)) {
                                    await autoNumBtn.click();
                                    await p.waitForTimeout(900);
                                    await cAdmin.saveCheckpoint('decision-auto-number');
                                    const numInput = p.locator('.ant-modal-content:visible input').first();
                                    const generatedVal = await numInput.inputValue().catch(() => '');
                                    if (!generatedVal) {
                                        await cAdmin.record('AUTO_NUMBER_EMPTY', 'P1', 'Bấm "Tự sinh số" nhưng ô số quyết định vẫn rỗng');
                                    }
                                } else {
                                    await cAdmin.record('AUTO_NUMBER_BTN_MISSING', 'P1', 'Không thấy nút "Tự sinh số" trong modal Ban hành Quyết định');
                                }
                                await closeTopOverlay(p);
                            }
                        } else {
                            await cAdmin.record('TAB_MISSING', 'P1', 'Không tìm thấy tab "Quyết định hành chính" trên /admin/oversight');
                        }
                    });
                })(),

                // ---------------- CỬA SỔ 2: GIẢNG VIÊN → GIÁM ĐỐC CHƯƠNG TRÌNH ----------------
                (async () => {
                    const p = wLecturer.page;
                    const lecturerRoutes = [
                        '/lecturer/dashboard',
                        '/lecturer/topics',
                        '/lecturer/students',
                        '/lecturer/approvals',
                        '/lecturer/outline-evaluations',
                        '/lecturer/progress',
                        '/lecturer/grading',
                        '/lecturer/notifications',
                        '/lecturer/profile',
                    ];

                    for (const route of lecturerRoutes) {
                        await cLecturer.runStep(`lecturer-route-${route}`, async () => {
                            await p.goto(route, { waitUntil: 'domcontentloaded' });
                            await cLecturer.auditPageHealth(route);

                            if (route === '/lecturer/progress') {
                                const searchInput = p.getByPlaceholder(/Tìm sinh viên|MSSV/i).first();
                                if (await searchInput.isVisible().catch(() => false)) {
                                    await searchInput.fill(student.code);
                                    await p.waitForTimeout(800);
                                }
                                await cLecturer.saveCheckpoint('lecturer-progress-tgb');
                            }

                            if (route === '/lecturer/grading') {
                                await cLecturer.saveCheckpoint('lecturer-grading-list');
                                const gradeBtn = p.getByRole('button', { name: /Vào chấm điểm|Tiếp tục chấm|Xem phiếu|Vào chấm|Tiếp tục/i }).first();
                                if (await gradeBtn.isVisible().catch(() => false)) {
                                    await gradeBtn.click();
                                    await p.waitForURL(/\/lecturer\/grading\/sheet\/\d+/, { timeout: 25_000 }).catch(() => {});
                                    await p.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => {});
                                    await p.waitForTimeout(900);
                                    await cLecturer.auditPageHealth('lecturer-grading-sheet');
                                    await cLecturer.saveCheckpoint('lecturer-grading-sheet');

                                    // Mở Drawer tài liệu -> xem trước PDF inline (KHÔNG lưu/khóa)
                                    const dossierBtn = p.getByRole('button', { name: /Tài liệu & Nhận xét|Hồ sơ/i }).first();
                                    if (await dossierBtn.isVisible().catch(() => false)) {
                                        await dossierBtn.click();
                                        await p.waitForTimeout(700);
                                        const drawer = p.locator('[role="dialog"]').last();
                                        const filesTab = drawer.getByRole('tab', { name: /Tài liệu số/i }).first();
                                        if (await filesTab.isVisible().catch(() => false)) {
                                            await filesTab.click();
                                            await p.waitForTimeout(600);
                                        }
                                        const viewPdfBtn = drawer.getByRole('button', { name: /\bXem$|Xem trước/i }).first();
                                        if (await viewPdfBtn.isVisible().catch(() => false)) {
                                            await viewPdfBtn.click();
                                            await verifyIframeDialog(p, cLecturer, 'lecturer-sheet-pdf');
                                        }
                                        await closeTopOverlay(p);
                                    }
                                }
                            }
                        });
                    }

                    // Đổi sang tài khoản Giám đốc chương trình qua UI
                    if (director?.email && director?.password) {
                        await logoutViaUI(p, cLecturer);
                        await loginFromCurrentOrHome(p, cLecturer, director.email, director.password, /\/lecturer/);

                        await cLecturer.runStep('director-institute-hub', async () => {
                            await p.goto('/lecturer/institute', { waitUntil: 'domcontentloaded' });
                            await cLecturer.auditPageHealth('/lecturer/institute');
                            await cLecturer.saveCheckpoint('director-institute');

                            // Duyệt qua các tab cấp 1 trong /lecturer/institute
                            const tabCount = await p.locator('.ant-tabs-top > .ant-tabs-nav [role="tab"]').count().catch(() => 0);
                            for (let i = 0; i < Math.min(tabCount, 8); i += 1) {
                                const tab = p.locator('.ant-tabs-top > .ant-tabs-nav [role="tab"]').nth(i);
                                const tabName = (await tab.innerText().catch(() => `tab-${i}`)).replace(/\s+/g, ' ').trim();
                                await tab.click().catch(() => {});
                                await p.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
                                await p.waitForTimeout(700);
                                await cLecturer.auditPageHealth(`/lecturer/institute [${tabName}]`);
                            }
                        });

                        // Thử truy cập /admin/oversight & /admin/defense-councils bằng quyền Giám đốc chương trình (kiểm tra Đợt C RBAC)
                        for (const route of ['/admin/oversight', '/admin/defense-councils', '/admin/grading']) {
                            await cLecturer.runStep(`director-rbac-${route}`, async () => {
                                await p.goto(route, { waitUntil: 'domcontentloaded' });
                                await cLecturer.auditPageHealth(`director:${route}`);
                            });
                        }
                    }
                })(),

                // ---------------- CỬA SỔ 3: SINH VIÊN ----------------
                (async () => {
                    const p = wStudent.page;
                    const studentRoutes = [
                        '/student/dashboard',
                        '/student/topics',
                        '/student/submissions',
                        '/student/grades',
                        '/student/notifications',
                        '/student/profile',
                    ];

                    for (const route of studentRoutes) {
                        await cStudent.runStep(`student-route-${route}`, async () => {
                            await p.goto(route, { waitUntil: 'domcontentloaded' });
                            await cStudent.auditPageHealth(route);

                            if (route === '/student/topics') {
                                await cStudent.saveCheckpoint('student-topics');
                            }

                            if (route === '/student/submissions') {
                                await cStudent.saveCheckpoint('student-submissions');
                                // Kiểm tra nút mở Kho lưu chiểu số nếu có
                                const archiveBtn = p.getByRole('button', { name: /Nộp báo cáo|Kho Lưu Chiểu|Xem hồ sơ|Báo cáo sau bảo vệ|Báo cáo trước bảo vệ/i }).first();
                                if (await archiveBtn.isVisible().catch(() => false)) {
                                    await archiveBtn.click();
                                    await p.waitForTimeout(900);
                                    await cStudent.saveCheckpoint('student-archive-modal');
                                    const modal = p.locator('.ant-modal-content:visible').last();
                                    const previewBtn = modal.getByRole('button', { name: /Xem trước/i }).first();
                                    if (await previewBtn.isVisible().catch(() => false)) {
                                        await previewBtn.click();
                                        await verifyIframeDialog(p, cStudent, 'student-archive-pdf');
                                    }
                                    await closeTopOverlay(p);
                                }
                            }

                            if (route === '/student/grades') {
                                await cStudent.saveCheckpoint('student-grades');
                                const text = await p.evaluate(() => document.body.innerText || '').catch(() => '');
                                if (!/phúc khảo|khiếu nại/i.test(text)) {
                                    await cStudent.record('STUDENT_APPEAL_UI_CHECK', 'P2', 'Không thấy nút/mục Phúc khảo điểm trên trang /student/grades (đối chiếu với luồng Phúc khảo ở Admin)', { captureScreenshot: false });
                                }
                            }

                            if (route === '/student/notifications') {
                                await cStudent.saveCheckpoint('student-notifications');
                                // Kiểm tra còn link chết /student/work-hub hay không
                                const deadLinks = await p.evaluate(() => {
                                    return Array.from(document.querySelectorAll('a[href]'))
                                        .map((a) => a.getAttribute('href') || '')
                                        .filter((href) => href.includes('/student/work-hub'));
                                }).catch(() => []);
                                if (deadLinks.length > 0) {
                                    await cStudent.record('DEAD_LINK_WORK_HUB', 'P1', `Phát hiện ${deadLinks.length} liên kết chết trỏ tới /student/work-hub`);
                                }
                            }
                        });
                    }

                    // Kiểm tra thử đường dẫn /student/work-hub cũ xem có xử lý fallback hay 404
                    await cStudent.runStep('student-check-legacy-work-hub', async () => {
                        await p.goto('/student/work-hub', { waitUntil: 'domcontentloaded' });
                        await p.waitForTimeout(800);
                        const finalUrl = p.url();
                        if (!finalUrl.includes('/student/submissions')) {
                            await cStudent.record('LEGACY_ROUTE_NO_REDIRECT', 'P2', `Truy cập /student/work-hub chuyển tới ${finalUrl} thay vì /student/submissions`, { captureScreenshot: false });
                        }
                    });
                })(),
            ]);

            if (KEEP_OPEN_MS > 0) {
                console.log(`⏳ Giữ 3 cửa sổ mở ${Math.round(KEEP_OPEN_MS / 1000)}s để quan sát kết quả...`);
                await new Promise((resolve) => setTimeout(resolve, KEEP_OPEN_MS));
            }
        } finally {
            const summary = {
                baseUrl: BASE_URL,
                startedAt,
                finishedAt: new Date().toISOString(),
                totalFindings: allFindings.length,
                bySeverity: {
                    P0: allFindings.filter((f) => f.severity === 'P0').length,
                    P1: allFindings.filter((f) => f.severity === 'P1').length,
                    P2: allFindings.filter((f) => f.severity === 'P2').length,
                },
                byWindow: {
                    'W1-ADMIN': allFindings.filter((f) => f.window === 'W1-ADMIN').length,
                    'W2-LECTURER': allFindings.filter((f) => f.window === 'W2-LECTURER').length,
                    'W3-STUDENT': allFindings.filter((f) => f.window === 'W3-STUDENT').length,
                },
                stepsExecuted: {
                    'W1-ADMIN': cAdmin.getStepLog().length,
                    'W2-LECTURER': cLecturer.getStepLog().length,
                    'W3-STUDENT': cStudent.getStepLog().length,
                },
                findings: allFindings,
            };

            const reportPath = path.join(OUTPUT_DIR, 'report.json');
            fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2), 'utf8');
            console.log('\n=== TỔNG KẾT KIỂM THỬ 3 CỬA SỔ CHROME ===');
            console.log(`Báo cáo JSON: ${reportPath}`);
            console.log(`Tổng phát hiện: ${summary.totalFindings} (P0=${summary.bySeverity.P0}, P1=${summary.bySeverity.P1}, P2=${summary.bySeverity.P2})`);
            console.log(`Theo cửa sổ: W1-ADMIN=${summary.byWindow['W1-ADMIN']} | W2-LECTURER=${summary.byWindow['W2-LECTURER']} | W3-STUDENT=${summary.byWindow['W3-STUDENT']}`);

            await Promise.all([
                wAdmin.browserInstance.close().catch(() => {}),
                wLecturer.browserInstance.close().catch(() => {}),
                wStudent.browserInstance.close().catch(() => {}),
            ]);
        }
    });
});

function windowHeightSafe() {
    return SCREEN_HEIGHT;
}

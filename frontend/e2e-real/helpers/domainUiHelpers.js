import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

export const FIXTURE_PATHS = {
    baocaoPdf: path.join(REPO_ROOT, 'filebaocao/upload/baocao.pdf'),
    baocaoDocx: path.join(REPO_ROOT, 'filebaocao/upload/baocao.docx'),
    bm03Pdf: path.join(REPO_ROOT, 'filebaocao/upload/bm03.pdf'),
    videoMp4: path.join(REPO_ROOT, 'filebaocao/upload/video.mp4'),
};

export function loadTgbContext() {
    const contextPath = path.join(REPO_ROOT, 'backend/tests/e2e/.generated/tgb-context.json');
    if (!fs.existsSync(contextPath)) {
        throw new Error(`Không tìm thấy tgb-context.json tại ${contextPath}. Hãy chạy npm --prefix backend run e2e:tgb:prepare trước.`);
    }
    return JSON.parse(fs.readFileSync(contextPath, 'utf8'));
}

export function attachHealthMonitor(page, label = 'page') {
    const errors = {
        consoleErrors: [],
        pageErrors: [],
        httpErrors: [],
    };

    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            const text = msg.text();
            // Bỏ qua lỗi favicon nếu có
            if (text.includes('favicon.ico')) return;
            errors.consoleErrors.push(`[${label}] console.error: ${text}`);
        }
    });

    page.on('pageerror', (err) => {
        errors.pageErrors.push(`[${label}] pageerror: ${err?.message || String(err)}`);
    });

    page.on('response', (res) => {
        const status = res.status();
        const url = res.url();
        if (status >= 400 && !url.includes('favicon.ico')) {
            errors.httpErrors.push(`[${label}] HTTP ${status} ${res.request().method()} ${url}`);
        }
    });

    return {
        assertClean(stepName) {
            const all = [
                ...errors.pageErrors,
                ...errors.httpErrors,
                ...errors.consoleErrors,
            ];
            if (all.length > 0) {
                throw new Error(`Phát hiện lỗi runtime tại "${stepName}":\n${all.join('\n')}`);
            }
        },
        reset() {
            errors.consoleErrors.length = 0;
            errors.pageErrors.length = 0;
            errors.httpErrors.length = 0;
        },
        getErrors() {
            return errors;
        },
    };
}

export async function loginViaUI(page, email, password) {
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    const emailInput = page.locator('input[type="email"]');
    await emailInput.waitFor({ state: 'visible', timeout: 25_000 });
    await emailInput.fill(email);

    const passwordInput = page.locator('input[type="password"]');
    await passwordInput.fill(password);

    const submitBtn = page.locator('button[type="submit"]').first();
    await submitBtn.click();

    await emailInput.waitFor({ state: 'hidden', timeout: 25_000 });
    await page.waitForLoadState('networkidle').catch(() => {});
}

export async function selectAntOptionIfNeeded(page, selectLocator, optionText) {
    const text = await selectLocator.innerText().catch(() => '');
    if (text.includes(optionText)) return;
    await selectLocator.click();
    const option = page.locator('.ant-select-dropdown:visible .ant-select-item-option', { hasText: optionText }).first();
    await option.waitFor({ state: 'visible', timeout: 15_000 });
    await option.click();
}


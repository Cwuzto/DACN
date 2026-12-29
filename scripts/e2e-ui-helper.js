const fs = require('fs');
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../frontend/node_modules/@playwright/test'));

const BASE_URL = 'http://localhost:5173';
const FINDINGS_PATH = path.resolve(__dirname, '../filebaocao/e2e_pack/e2e-findings.json');

async function launchRoleBrowser({ roleName, phase }) {
    const browser = await chromium.launch({
        headless: false,
        slowMo: 80,
        args: ['--start-maximized'],
    });
    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        acceptDownloads: true,
    });
    const page = await context.newPage();

    const tracker = {
        roleName,
        phase,
        consoleErrors: [],
        pageErrors: [],
        httpErrors: [],
        uiFindings: [],
    };

    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            tracker.consoleErrors.push({
                url: page.url(),
                text: msg.text(),
            });
        }
    });

    page.on('pageerror', (err) => {
        tracker.pageErrors.push({
            url: page.url(),
            message: err.message,
        });
    });

    page.on('response', async (res) => {
        const status = res.status();
        const url = res.url();
        if (status >= 400 && !url.includes('favicon.ico')) {
            let bodySnippet = '';
            try {
                bodySnippet = (await res.text()).slice(0, 300);
            } catch {
                // ignore
            }
            tracker.httpErrors.push({
                pageUrl: page.url(),
                apiUrl: url,
                status,
                bodySnippet,
            });
        }
    });

    return { browser, context, page, tracker };
}

async function loginViaUI(page, email, password) {
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    // If login modal isn't open yet, click "Đăng nhập" button in header/hero
    const modal = page.locator('[aria-label="Đăng nhập Cổng Học vụ"], .ant-modal').first();
    if (!(await modal.isVisible().catch(() => false))) {
        const loginBtn = page.getByRole('button', { name: /Đăng nhập/i }).first();
        if (await loginBtn.isVisible().catch(() => false)) {
            await loginBtn.click();
            await page.waitForTimeout(400);
        }
    }

    const emailInput = page.locator('[aria-label="Đăng nhập Cổng Học vụ"] input[type="email"], [aria-label="Đăng nhập Cổng Học vụ"] input[id*="email" i], .ant-modal input[type="email"]').first();
    const pwdInput = page.locator('[aria-label="Đăng nhập Cổng Học vụ"] input[type="password"], .ant-modal input[type="password"]').first();

    await emailInput.waitFor({ state: 'visible', timeout: 10000 });
    await emailInput.fill(email);
    await pwdInput.fill(password);

    const submitBtn = page.locator('[aria-label="Đăng nhập Cổng Học vụ"] button[type="submit"], .ant-modal button[type="submit"]').first();
    await submitBtn.click();

    // Wait for URL to navigate away from homepage into a role dashboard
    await page.waitForURL((url) => url.pathname !== '/', { timeout: 15000 });
    await page.waitForTimeout(1000);
}

async function auditPageUI(page, label) {
    const issues = [];
    const result = await page.evaluate(() => {
        const doc = document.documentElement;
        const hasHorizontalOverflow = doc.scrollWidth > window.innerWidth + 2;

        // Check buttons for raw emoji / raw graphic arrows per AGENTS.md rule 6
        const rawSymbolRegex = /[\u{1F300}-\u{1FAFF}\u2190-\u21FF\u2700-\u27BF]/u;
        const badButtons = [];
        document.querySelectorAll('button').forEach((btn) => {
            const text = (btn.innerText || '').trim();
            if (text && rawSymbolRegex.test(text)) {
                badButtons.push(text.slice(0, 80));
            }
        });

        const brokenImages = [];
        document.querySelectorAll('img').forEach((img) => {
            if (img.complete && img.naturalWidth === 0) {
                brokenImages.push(img.src || img.alt || 'unnamed-img');
            }
        });

        return {
            url: window.location.href,
            hasHorizontalOverflow,
            scrollWidth: doc.scrollWidth,
            innerWidth: window.innerWidth,
            badButtons,
            brokenImages,
        };
    });

    if (result.hasHorizontalOverflow) {
        issues.push(`[UI/LAYOUT] (${label}) Horizontal overflow at ${result.url}: scrollWidth=${result.scrollWidth} > innerWidth=${result.innerWidth}`);
    }
    for (const b of result.badButtons) {
        issues.push(`[UI/LAYOUT] (${label}) Raw symbol/emoji in button text at ${result.url}: "${b}"`);
    }
    for (const img of result.brokenImages) {
        issues.push(`[UI/LAYOUT] (${label}) Broken image at ${result.url}: ${img}`);
    }
    return issues;
}

function recordPhaseReport(reportObj) {
    let existing = [];
    if (fs.existsSync(FINDINGS_PATH)) {
        try {
            existing = JSON.parse(fs.readFileSync(FINDINGS_PATH, 'utf8'));
            if (!Array.isArray(existing)) existing = [];
        } catch {
            existing = [];
        }
    }
    existing.push({
        timestamp: new Date().toISOString(),
        ...reportObj,
    });
    fs.writeFileSync(FINDINGS_PATH, JSON.stringify(existing, null, 2), 'utf8');
}

module.exports = {
    BASE_URL,
    FINDINGS_PATH,
    launchRoleBrowser,
    loginViaUI,
    auditPageUI,
    recordPhaseReport,
};


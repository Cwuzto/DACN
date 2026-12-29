import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './e2e-real',
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: 0,
    workers: 1,
    timeout: 240_000,
    expect: {
        timeout: 25_000,
    },
    use: {
        baseURL: process.env.E2E_BASE_URL || 'https://doanvcns-tdmu.tech',
        viewport: { width: 1440, height: 900 },
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'on',
        actionTimeout: 20_000,
        navigationTimeout: 45_000,
    },
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
    ],
});


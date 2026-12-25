import { defineConfig, devices } from '@playwright/test';

const siteDirectory = process.env.SEATWATCH_SITE_DIR || 'public';
const port = Number(process.env.SEATWATCH_TEST_PORT ?? 4173);

export default defineConfig({
    testDir: './test',
    fullyParallel: true,
    projects: [
        {
            name: 'chromium',
            testMatch: ['browser-smoke.spec.mjs', 'design-audit.spec.mjs', 'reduced-motion.spec.mjs', 'publish-gap.spec.mjs'],
            use: {
                browserName: 'chromium',
                launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
                    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {},
            },
        },
        {
            name: 'iphone',
            testMatch: ['iphone.spec.mjs', 'publish-gap.spec.mjs'],
            use: devices['iPhone 14'],
        },
    ],
    forbidOnly: Boolean(process.env.CI),
    retries: 0,
    reporter: [
        ['line'],
        ['html', { outputFolder: '../output/playwright/report', open: 'never' }],
    ],
    outputDir: '../output/playwright/test-results',
    use: {
        baseURL: `http://127.0.0.1:${port}`,
        headless: true,
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
    },
    webServer: {
        command: `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${JSON.stringify(siteDirectory)}`,
        port,
        reuseExistingServer: !process.env.CI,
    },
});

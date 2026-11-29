import {defineConfig, devices} from '@playwright/test';

// Only the explicit isolated-preview mode may use HTTP in CI. It fixes the
// target to loopback and cannot substitute a remote HTTP site for production.
const localPreview = process.env.LOCAL_PREVIEW === 'true';
const previewURL = 'http://127.0.0.1:4173';
const baseURL = localPreview ? previewURL : process.env.SITE_URL || (process.env.CI ? '' : previewURL);
if (!baseURL) throw new Error('SITE_URL is required in CI; production browser checks are not configured.');
const url = new URL(baseURL);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
if (url.username || url.password || url.search || url.hash ||
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:' && (!process.env.CI || localPreview)))) {
  throw new Error('SITE_URL must be an HTTPS site URL without credentials, query, or fragment.');
}

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.spec.mjs',
  outputDir: './test-results/browser',
  timeout: 60_000,
  expect: {timeout: 15_000},
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 1,
  webServer: localPreview ? {
    command: 'python3 scripts/preview.py',
    url: previewURL,
    timeout: 30_000,
    reuseExistingServer: false,
    stdout: 'pipe',
    stderr: 'pipe',
  } : undefined,
  reporter: [
    ['list'],
    ['html', {outputFolder: 'playwright-report', open: 'never'}],
    ['json', {outputFile: 'test-results/browser-report.json'}],
    ['junit', {outputFile: 'test-results/browser-junit.xml'}],
  ],
  use: {
    baseURL,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    ignoreHTTPSErrors: false,
    trace: 'retain-on-failure',
    screenshot: {mode: 'only-on-failure', fullPage: true},
    video: 'off',
  },
  projects: [
    {name: 'desktop-chromium', use: {...devices['Desktop Chrome'], viewport: {width: 1440, height: 1000}}},
    {name: 'mobile-chromium', use: {...devices['iPhone 13'], browserName: 'chromium', deviceScaleFactor: 1}},
  ],
});

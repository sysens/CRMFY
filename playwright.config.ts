import { defineConfig, devices } from '@playwright/test';

/**
 * CRMFY E2E Test Configuration
 * @see https://playwright.dev/docs/test-configuration
 */
const isSmokeRun = process.env.PLAYWRIGHT_SMOKE === '1';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : 'html',

  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  projects: isSmokeRun
    ? [
        {
          name: 'chromium',
          testIgnore: /.*\.setup\.ts/,
          use: { ...devices['Desktop Chrome'] },
        },
      ]
    : [
        {
          name: 'setup',
          testMatch: /.*\.setup\.ts/,
        },
        {
          name: 'chromium',
          dependencies: ['setup'],
          testIgnore: /.*\.setup\.ts/,
          use: { ...devices['Desktop Chrome'] },
        },
        {
          name: 'firefox',
          dependencies: ['setup'],
          testIgnore: /.*\.setup\.ts/,
          use: { ...devices['Desktop Firefox'] },
        },
      ],

  /* Run local dev server before starting tests */
  webServer: {
    command: 'bun run build && bun run start -- --port 3000',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 300 * 1000,
    env: {
      ...process.env,
      NEXT_DIST_DIR: '.next-e2e',
      DISABLE_SENTRY_BUILD: process.env.DISABLE_SENTRY_BUILD || (isSmokeRun ? '1' : '0'),
    },
  },
});

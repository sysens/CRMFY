import { loadEnvConfig } from '@next/env';
import { defineConfig, devices } from '@playwright/test';

loadEnvConfig(process.cwd());

function buildE2EDatabaseUrl(baseUrl?: string): string {
  const fallbackUrl = 'postgresql://postgres:postgres@127.0.0.1:5432/postgres?schema=public'
  const resolved = new URL(baseUrl || fallbackUrl)
  resolved.searchParams.set('schema', 'e2e')
  return resolved.toString()
}

/**
 * CRMFY E2E Test Configuration
 * @see https://playwright.dev/docs/test-configuration
 */
const isSmokeRun = process.env.PLAYWRIGHT_SMOKE === '1';
const runCrossBrowser = process.env.CI === 'true' && process.env.PLAYWRIGHT_CROSS_BROWSER === '1';
const defaultE2EDistDir =
  process.env.NEXT_DIST_DIR ||
  `.next-e2e-${process.env.GITHUB_RUN_ID || 'local'}-${process.pid}`;
const defaultE2ERateLimitNamespace =
  process.env.E2E_RATE_LIMIT_NAMESPACE ||
  `${process.env.GITHUB_RUN_ID || 'local'}-${process.pid}-${Date.now()}`;
const defaultDatabaseUrl = buildE2EDatabaseUrl(process.env.E2E_DATABASE_URL || process.env.DATABASE_URL);
const defaultRedisUrl = 'redis://127.0.0.1:6379';
const defaultSecrets = {
  APP_URL: 'http://127.0.0.1:3000',
  NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
  DATABASE_URL: defaultDatabaseUrl,
  DIRECT_URL: defaultDatabaseUrl,
  REDIS_URL: defaultRedisUrl,
  SESSION_SECRET: '0123456789abcdef0123456789abcdef',
  INTERNAL_SECRET: 'test_internal_secret',
  CRON_SECRET: 'test_cron_secret',
  TELEGRAM_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  NEXT_PUBLIC_PUSHER_KEY: 'test-pusher-key',
  NEXT_PUBLIC_PUSHER_CLUSTER: 'mt1',
  PUSHER_APP_ID: 'test-app-id',
  PUSHER_SECRET: 'test-pusher-secret',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'Anonymed1@',
  E2E_TEST_MODE: '1',
  E2E_RATE_LIMIT_NAMESPACE: defaultE2ERateLimitNamespace,
  DISABLE_SENTRY_BUILD: process.env.DISABLE_SENTRY_BUILD || (isSmokeRun ? '1' : '0'),
  NEXT_DIST_DIR: defaultE2EDistDir,
};

const defaultWebServerTimeoutMs = Number.parseInt(
  process.env.PLAYWRIGHT_WEB_SERVER_TIMEOUT_MS || "",
  10,
)
const webServerTimeoutMs =
  Number.isFinite(defaultWebServerTimeoutMs) && defaultWebServerTimeoutMs > 0
    ? defaultWebServerTimeoutMs
    : 10 * 60 * 1000

const webServerEnv = {
  ...process.env,
  ...defaultSecrets,
  SENTRY_DSN: '',
  NEXT_PUBLIC_SENTRY_DSN: '',
  SENTRY_AUTH_TOKEN: '',
  SENTRY_ORG: '',
  SENTRY_PROJECT: '',
  DATABASE_URL:
    process.env.E2E_DATABASE_URL ||
    buildE2EDatabaseUrl(process.env.DATABASE_URL || defaultSecrets.DATABASE_URL),
  DIRECT_URL:
    process.env.E2E_DIRECT_URL ||
    buildE2EDatabaseUrl(
      process.env.DIRECT_URL ||
        process.env.E2E_DATABASE_URL ||
        process.env.DATABASE_URL ||
        defaultSecrets.DIRECT_URL,
    ),
  REDIS_URL: process.env.E2E_REDIS_URL || process.env.REDIS_URL || defaultSecrets.REDIS_URL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || defaultSecrets.ADMIN_PASSWORD,
  DISABLE_SENTRY_BUILD: process.env.DISABLE_SENTRY_BUILD || defaultSecrets.DISABLE_SENTRY_BUILD,
  E2E_TEST_MODE: process.env.E2E_TEST_MODE || defaultSecrets.E2E_TEST_MODE,
  E2E_MIGRATE_ON_BOOT:
    process.env.E2E_MIGRATE_ON_BOOT || (!isSmokeRun ? '1' : '0'),
  NEXT_DIST_DIR: process.env.NEXT_DIST_DIR || defaultSecrets.NEXT_DIST_DIR,
};

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: process.env.CI ? 60_000 : 30_000,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : 'html',

  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    actionTimeout: process.env.CI ? 15_000 : 10_000,
    navigationTimeout: process.env.CI ? 30_000 : 15_000,
  },

  projects: [
    {
      name: 'chromium',
      testIgnore: isSmokeRun
        ? [/.*\.setup\.ts/]
        : [/.*\.setup\.ts/, /.*auth\.spec\.ts/],
      use: {
        ...devices['Desktop Chrome'],
        ...(isSmokeRun ? {} : { storageState: 'e2e/.auth/user.json' }),
      },
    },
    ...(runCrossBrowser && !isSmokeRun
      ? [
          {
            name: 'firefox',
            testIgnore: [/.*\.setup\.ts/, /.*auth\.spec\.ts/],
            use: {
              ...devices['Desktop Firefox'],
              storageState: 'e2e/.auth/user.json',
            },
          },
        ]
      : []),
  ],

  /* Run local dev server before starting tests */
  webServer: {
    command: 'bun run scripts/run-e2e-web-server.ts',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: process.env.CI !== 'true',
    timeout: webServerTimeoutMs,
    env: webServerEnv,
  },
});

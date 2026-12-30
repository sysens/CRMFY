import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    // Keep `include` only here: a root `include` is merged into every project and would run files twice.
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['lib/**/*.test.ts', 'app/**/*.test.ts', 'scripts/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: ['components/**/*.test.ts', 'components/**/*.test.tsx', 'app/**/*.test.tsx'],
        },
      },
    ],
    exclude: [
      'node_modules/**',
      '.next/**',
      '.next-e2e/**',
      '.next-e2e*/**',
      '.next-e2e-local-*/**',
      '.next-build*/**',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      reportsDirectory: './coverage',
      include: [
        'app/api/auth/**/*.ts',
        'app/api/contacts/bulk/message/**/*.ts',
        'app/api/docs/**/*.ts',
        'app/api/health/**/*.ts',
        'app/api/inbox/conversations/[id]/messages/**/*.ts',
        'app/api/public/webforms/**/*.ts',
        'app/api/realtime/notifications/**/*.ts',
        'app/api/search/**/*.ts',
        'app/api/admin/metrics/**/*.ts',
        'lib/server/auth/**/*.ts',
        'lib/server/channel-account-resolution.ts',
        'lib/server/rate-limit.ts',
        'lib/server/storage.ts',
        'lib/server/webforms/**/*.ts',
      ],
      exclude: [
        'node_modules/**',
        '.next/**',
        '.next-e2e/**',
        '.next-e2e*/**',
        '.next-e2e-local-*/**',
        '.next-build*/**',
        'coverage/**',
        'app/**/page.tsx',
        'app/**/layout.tsx',
        'app/robots.ts',
        'app/sitemap.ts',
        'components/**',
        '**/*.d.ts',
        '**/*.config.ts',
        '**/types/**',
        'e2e/**',
        'lib/client/**',
        'lib/server/cache/**',
        'lib/server/db/**',
        'lib/server/services/**',
        'lib/server/telegram/**',
        'lib/swagger/**',
        'scripts/**',
        'telegram-service/**',
        'workers/**',
      ],
      thresholds: {
        // Gate the currently unit-tested API/security surface and ratchet upward over time.
        lines: 65,
        functions: 60,
        branches: 75,
        statements: 65,
      },
    },
  },
  resolve: {
    // telegram-service o'z node_modules'iga ega bo'lsa ham testlar bitta nusxani ishlatsin (vi.mock ham shunga tayanadi).
    dedupe: ['telegram', 'big-integer', '@aws-sdk/client-s3'],
    alias: {
      '@': path.resolve(import.meta.dirname, './'),
    },
  },
})

import js from '@eslint/js'
import { FlatCompat } from '@eslint/eslintrc'
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
  allConfig: js.configs.all,
})

export default [
  ...nextCoreWebVitals,
  ...compat.config({
    root: true,
    env: {
      browser: true,
      es2021: true,
      node: true,
    },
    extends: [
      'eslint:recommended',
      'plugin:@typescript-eslint/recommended',
      'plugin:react/recommended',
      'plugin:react-hooks/recommended',
    ],
    parser: '@typescript-eslint/parser',
    parserOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      ecmaFeatures: {
        jsx: true,
      },
    },
    plugins: ['@typescript-eslint', 'react', 'react-hooks'],
    settings: {
      react: {
        version: 'detect',
      },
    },
    rules: {
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
      'react-hooks/set-state-in-effect': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-empty-object-type': 'off',
      'no-console': [
        'warn',
        {
          allow: ['warn', 'error'],
        },
      ],
    },
    overrides: [
      {
        files: [
          'components/GradualBlur.tsx',
          'components/LogoLoop.tsx',
          'components/MagicBento.tsx',
          'components/ScrollStack.tsx',
          'lib/services/pdf/pdf-parser.service.ts',
          'lib/server/logger.ts',
          'lib/server/multi-level-cache.ts',
          'lib/server/telegram-chat-validator.ts',
          'lib/server/telegram-retry.ts',
        ],
        rules: {
          '@typescript-eslint/no-explicit-any': 'off',
          '@typescript-eslint/no-require-imports': 'off',
        },
      },
      {
        files: ['scripts/**/*.{js,jsx,ts,tsx,mjs}', 'randevu-optimized.ts'],
        rules: {
          'no-console': 'off',
        },
      },
    ],
    ignorePatterns: [
      'node_modules',
      '.next',
      '.next-e2e*',
      '.next-e2e-local-*',
      'dist',
      '.next-build*',
      'coverage',
      'coverage/**',
      'playwright-report',
      'test-results',
      '*.config.js',
      '*.config.ts',
      '*.config.mjs',
    ],
  }),
]

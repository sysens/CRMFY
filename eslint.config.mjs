import globals from 'globals'
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'

export default [
  {
    ignores: [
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
      // Ko'chirilgan kutubxona (MIT): github.com/bilalgursen/liquid-glass, 64e81488. Farqi: dom-snapshot.ts'da 2 ta regex (/s → [\s\S], target ES2017)
      'components/liquid-glass/**',
      '*.config.js',
      '*.config.ts',
      '*.config.mjs',
    ],
  },
  ...nextCoreWebVitals,
  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        Bun: 'readonly',
      },
    },
    rules: {
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
      'no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-console': [
        'warn',
        {
          allow: ['warn', 'error'],
        },
      ],
    },
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
    },
  },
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
      'no-unused-vars': 'off',
    },
  },
  {
    files: ['scripts/**/*.{js,jsx,ts,tsx,mjs}'],
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: [
      'components/reui/filters.tsx',
      'components/ui/save-toggle.tsx',
    ],
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
]

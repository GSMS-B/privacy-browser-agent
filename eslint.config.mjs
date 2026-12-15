import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.output/**',
      '**/.wxt/**',
      '**/coverage/**',
      'spikes/**/ext/vendor/**',
      'spikes/**/ext/models/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['spikes/**/ext/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        chrome: 'readonly',
        document: 'readonly',
        window: 'readonly',
        navigator: 'readonly',
        performance: 'readonly',
        fetch: 'readonly',
        console: 'readonly',
      },
    },
  },
  {
    files: ['spikes/**/scripts/*.mjs', 'eval/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        Buffer: 'readonly',
      },
    },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        module: 'readonly',
        require: 'readonly',
        __dirname: 'readonly',
      },
    },
  },
  {
    files: ['packages/core/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message: 'packages/core must not use browser APIs.',
        },
        {
          name: 'document',
          message: 'packages/core must not use browser APIs.',
        },
        {
          name: 'navigator',
          message: 'packages/core must not use browser APIs.',
        },
        {
          name: 'chrome',
          message: 'packages/core must not use Chrome extension APIs.',
        },
        {
          name: 'browser',
          message: 'packages/core must not use browser extension APIs.',
        },
        {
          name: 'localStorage',
          message: 'packages/core must not use browser storage APIs.',
        },
        {
          name: 'sessionStorage',
          message: 'packages/core must not use browser storage APIs.',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'wxt',
              message: 'packages/core must not depend on WXT or extension APIs.',
            },
            {
              name: 'webextension-polyfill',
              message: 'packages/core must not depend on browser extension polyfills.',
            },
          ],
        },
      ],
    },
  },
);

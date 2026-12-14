/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Packages must not have circular dependencies.',
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: 'no-core-to-other-packages',
      severity: 'error',
      comment: 'packages/core is pure logic and must not depend on any other workspace package.',
      from: {
        path: '^packages/core/',
      },
      to: {
        path: '^packages/(?!core/)',
      },
    },
    {
      name: 'no-core-browser-deps',
      severity: 'error',
      comment: 'packages/core must not depend on browser or ML runtime packages.',
      from: {
        path: '^packages/core/',
      },
      to: {
        path: 'node_modules/(wxt|webextension-polyfill|onnxruntime-web|playwright)',
      },
    },
    {
      name: 'no-cross-package-deep-imports',
      severity: 'error',
      comment: 'Rule 5: packages may import other packages only through src/index.ts.',
      from: {
        path: '^packages/([^/]+)/',
      },
      to: {
        path: '^packages/(?!$1/)[^/]+/',
        pathNot: '^packages/[^/]+/src/index\\.ts$',
      },
    },
    {
      name: 'no-imports-from-spikes',
      severity: 'error',
      comment: 'Throwaway spikes must never be imported by product packages.',
      from: {
        path: '^packages/',
      },
      to: {
        path: '^spikes/',
      },
    },
  ],
  options: {
    doNotFollow: {
      path: 'node_modules',
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.base.json',
    },
  },
};

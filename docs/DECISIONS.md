# Architecture and Tooling Decisions

Format: Context, Choice, Alternatives, Consequences.

## D1: TypeScript in strict mode for the extension and core packages
- **Context:** The extension runs in Chromium MV3 and processes untrusted DOM and structured LLM outputs.
- **Choice:** TypeScript `5.9.3` with `strict: true` (plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`). Pinned below `6.1.0` for `typescript-eslint` compatibility.
- **Alternatives:** Plain JS (no static boundary checks); TypeScript `7.x` (not yet supported by `typescript-eslint@8.75.0` peer dependency range `>=4.8.4 <6.1.0`).
- **Consequences:** Catches type drift at build time; requires explicit types at module boundaries alongside Zod runtime validation.

## D2: WXT for Manifest V3 extension bundling
- **Context:** We need a Manifest V3 build supporting service worker, side panel, options page, and offscreen document without hand-maintaining Vite multi-entry glue.
- **Choice:** `wxt@0.21.5` (actively maintained, MIT license, built on Vite).
- **Alternatives:** Custom Vite multi-entry config; hand-rolled Webpack.
- **Consequences:** Cleaner MV3 entrypoint conventions (`src/entrypoints/`) and automatic manifest generation; easy to swap to raw Vite later if needed.

## D3: dependency-cruiser + ESLint for module boundaries
- **Context:** Rule 5 requires packages to import each other only via their root `index.ts` entry and forbids browser APIs in `packages/core`.
- **Choice:** `dependency-cruiser@18.9.1` (`pnpm check:boundaries`) plus ESLint `no-restricted-globals` / `no-restricted-imports` in `packages/core`.
- **Alternatives:** Manual review only (error-prone); `eslint-plugin-boundaries` alone.
- **Consequences:** Automated failure in `pnpm check` whenever a deep cross-package import, circular dependency, `spikes/` import, or browser API leaks into `core`.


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

## D4: Semantic PII placeholder classes and fail-closed cloud blocking (Phase 3.1)
- **Context:** Grouping passwords, CVVs, API tokens, expiry dates, and addresses into `[SECRET_n]` / `[VALUE_n]` leaves future LLM action planners unable to tell `[CARD_1]` apart from `[CARD_EXPIRY_1]` or `[PASSWORD_1]` from `[CVV_1]`. Meanwhile, structure-only fallback on detector failure stripped roles/labels on cloud sends.
- **Choice:** Distinct semantic placeholder classes (`PASSWORD`, `CVV`, `CARD_EXPIRY`, `TOKEN`, `NAME`, `ADDRESS`, etc., prioritizing explicit field cues like `"CVV"` ahead of generic `type="password"`), fail-closed blocking on `CLOUD_*` / untrusted LAN failures by default (with structure-only only behind opt-in `allowDegradedMode`), and a local-only Session Vault inspector UI.
- **Alternatives:** Coarser buckets (`SECRET`/`VALUE`) or running a generative local LLM per capture (`400+ MB`, multi-second latency). Tiny ONNX vision/NER models remain deferred to Phases 8 and 10 if evaluation warrants them.
- **Consequences:** Downstream planner prompts stay unambiguous without sacrificing laptop performance; unlabelled free-text names in navbars remain an explicit known gap until Phase 10 evaluation.

## D5: Fresh pixel-buffer redaction on captures and overlays (Phase 3.2)
- **Context:** Drawing black rectangles via canvas stroke/fill paths or CSS overlays risks anti-aliasing remnants or accidental `.raw` preview exposure.
- **Choice:** Overwrite physical DPR/zoom/scroll-aligned rectangles directly in a copied `Uint8ClampedArray` pixel buffer (`rgb(0,0,0)`, alpha `255`), render to a clean canvas for `screenshot.redacted.png` / `overlay.redacted.png`, and default the side panel Overlay tab to the redacted view.
- **Alternatives:** Canvas `fillRect` alone; CSS-only masking in UI.
- **Consequences:** Guaranteed zero original pixel bytes inside DOM-redacted rectangles across DPI scales and 150% zoom; `<canvas>`/`<img>` pixel content waits for Phase 8 ML redaction.


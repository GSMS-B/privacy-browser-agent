# SPEC: @privacy-agent/extension

## Purpose

Chrome Manifest V3 extension packaging the background service worker, side panel UI, options UI, and offscreen ML runtime host.

## Public API

### Phase 0

- MV3 entrypoints under `src/entrypoints/`: `background.ts`, `sidepanel/index.html`, `options/index.html`, `offscreen/index.html`.
- `src/index.ts`: `EXTENSION_PACKAGE`.

### Phase 1 (Page Reading)

- **Programmatic capture:** On `"Capture page"` click in the side panel, the background service worker injects a script into the active tab's frames (`chrome.scripting.executeScript`, `allFrames: true`) using `activeTab` + `scripting` permissions, awaits DOM stability, captures per-frame snapshots, merges and compresses them via `@privacy-agent/core`, and returns a Zod-validated `CapturePageResponse`.
- **Typed messaging:** All side-panel <-> background messages use Zod schemas from `@privacy-agent/core` with unique `requestId` and an explicit timeout (`5000 ms` default).
- **Side panel UI:** Shows `"Capture page"` button, element count, estimated tokens, snapshot hash, element list (`id`, `role`, `name`), and `"Download snapshot.json"` button.
- **DEV-ONLY accessibility tree capture:** Guarded by `DEV_DEBUGGER=true` build flag so `"debugger"` permission is **absent** in normal production builds (`pnpm build`). When enabled (`build:dev`), side panel shows `"Capture browser accessibility tree"` calling `chrome.debugger` `Accessibility.getFullAXTree` and downloading `axtree.json`.

### Phase 2 (Screenshots & Debug View)

- **Visible tab screenshot:** `background.ts` captures the active window with `chrome.tabs.captureVisibleTab({ format: 'png' })`, measures DOM/screenshot timings, and includes `screenshotDataUrl` + `timings` in `CapturePageResponse`.
- **Overlay renderer (`src/lib/overlay.ts`):** Draws numbered boxes (`element.id`) over the screenshot using `@privacy-agent/core` coordinate math (aligning `devicePixelRatio`, zoom, and scroll offset), color-coded by `source`/`interactive`, and exports PNG data URL / Blob.
- **Side panel UI:** Displays `dom_quality` metrics (`DOM %`, `<canvas>` count, `"Likely canvas page"` flag) and renders the `overlay.png` preview.
- **DEV-ONLY debug export:** In `devdebugger` builds (`build:dev`, adding `"downloads"` permission), `"Export debug bundle"` uses `chrome.downloads` to write `agent-debug/<timestamp>/{snapshot.json,screenshot.png,overlay.png,meta.json}` into Chrome's Downloads folder. Normal `pnpm build` excludes `"downloads"` and `"debugger"`.

### Phase 3 & 3.1 (Shield: Session Vault, Hardening & Before/After Preview)

- **Session Vault (`src/lib/vault.ts`):** Service-worker-only wrapper over `chrome.storage.session` storing `placeholder -> realValue` mappings, never logged and explicitly wiped via `CLEAR_VAULT` (and at task end so counters reset per task).
- **Privacy gate integration (`background.ts`):** Runs `@privacy-agent/core` policy gate + fail-closed detection + URL/title sanitization + redaction on every captured snapshot. Blocks cloud sends with explicit error on detector failure unless `allowDegradedMode` is enabled.
- **Side panel & Options UI:** Policy preview selector (`Direct` includes `"Secrets only (default)"` vs `"Off"`), `"Allow degraded structure-only mode"` toggle, custom PII regex patterns in Options/Sidepanel, collapsible **Session Vault** local inspector (`GET_VAULT` with reveal toggle + clear, so users can see active `[PLACEHOLDER] -> value` mappings before clearing), **"Before vs After"** comparison, exact outbound payload view, **`.raw` / `.sanitized` downloads** (`snapshot.raw.json`, `snapshot.sanitized.json`, `overlay.raw.png`) with raw-PII warning, and **Clear vault** button.

### Phase 3.2 (Redacted Screenshots)

- **Screenshot redactor (`src/lib/screenshot-redactor.ts`):** `redactScreenshot(screenshotDataUrl, snapshot, policyDecision, findings)` paints solid black `#000000` rectangles on a new HTML/OffscreenCanvas over DOM-derived sensitive bboxes (`cssBboxToScreenshotBbox`) and re-encodes a fresh PNG with zero original pixels inside masked boxes. Exports `screenshot.redacted.png` and `overlay.redacted.png` alongside raw captures.

### Phase 4 (Providers & Options UI)

- **Encrypted Local Key Store (`src/lib/provider-store.ts`):** Stores provider configs locally in `chrome.storage.local` (never `sync`, never exposed to content scripts or traces). API keys are encrypted via Web Crypto `AES-GCM` (`256`-bit non-extractable `CryptoKey` held in extension-origin IndexedDB) and stripped (`PublicProviderConfig` with `hasKey` only) before crossing into any UI message.
- **Service-Worker-Only Network Execution (`background.ts`):** Handles `LIST_PROVIDERS`, `SAVE_PROVIDER`, `DELETE_PROVIDER`, `TEST_PROVIDER_CONNECTION` (`GET /models`), and `TEST_PROVIDER_MODEL` (`3`-prompt JSON action & ID eval) using `@privacy-agent/core`'s single `OpenAICompatibleAdapter`.
- **Options Page (`src/entrypoints/options/`):** Add/edit/reorder providers from verified presets (`lmstudio`, `ollama`, `llamacpp`, `vllm`, `groq`, `openrouter`, `cerebras`, `gemini`, `nvidia_nim`, or `custom`), optional **Trust this LAN host** checkbox, never-echoed key input, **"Test connection"**, **"Test model"** (3-prompt score breakdown), runtime `chrome.runtime.id`-bound **CORS instructions** for Ollama (`OLLAMA_ORIGINS`) and LM Studio, and explicit **"Request localhost permission"** button using `optional_host_permissions`.

## Invariants

- Manifest V3 (`manifest_version: 3`).
- Normal production build permissions strictly limited to `sidePanel`, `storage`, `scripting`, `activeTab`, `offscreen` (no `debugger`, no mandatory `host_permissions`; `optional_host_permissions` strictly limited to `http://localhost/*`, `http://127.0.0.1/*`, `http://[::1]/*` requested at runtime only when the user enables localhost providers).
- Imports from workspace packages only via each package's root `index.ts`.
- All cross-context messages validated with Zod and bounded by timeouts.

## Errors

- Timeout, restricted URL (`chrome://`), or invalid Zod message payload surfaces an explicit error message in the side panel and never hangs.
- `chrome.debugger` always detaches in a `finally` block even on CDP error.

## Acceptance tests

- `pnpm build` outputs MV3 manifest without `debugger` permission.
- `pnpm --filter @privacy-agent/extension build:dev` outputs MV3 manifest with `debugger` permission for dev comparison.
- Manual Chrome checks pass on Wikipedia, a login page, a long form, and GitHub.
- Options page unit & integration checks pass against a local mock OpenAI server cleanly with zero keys leaked into storage snapshots or traces.

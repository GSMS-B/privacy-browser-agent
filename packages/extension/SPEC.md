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

### Phase 3 (Shield: Session Vault & Before/After Preview)

- **Session Vault (`src/lib/vault.ts`):** Service-worker-only wrapper over `chrome.storage.session` storing `placeholder -> realValue` mappings, never logged and explicitly wiped via `CLEAR_VAULT` (and at task end).
- **Privacy gate integration (`background.ts`):** Runs `@privacy-agent/core` policy gate + fail-closed detection + redaction on every captured snapshot, writes masked values to the session Vault, and returns both raw (`snapshot`) and sanitized (`sanitizedObs`, `policyDecision`, `findingsSummary`) data to the local side panel.
- **Side panel UI:** Shows a destination/policy preview selector (e.g. Cloud Free/Strict, Cloud Paid/Balanced, Localhost/Direct, Simulate Fail-Closed), **"Before vs After"** comparison of elements, exact outbound LLM payload (`promptText` + `SanitizedObs` JSON) that WOULD be sent, and a **Clear vault** button.

## Invariants

- Manifest V3 (`manifest_version: 3`).
- Normal production build permissions strictly limited to `sidePanel`, `storage`, `scripting`, `activeTab`, `offscreen` (no `debugger`, no `host_permissions`).
- Imports from workspace packages only via each package's root `index.ts`.
- All cross-context messages validated with Zod and bounded by timeouts.

## Errors

- Timeout, restricted URL (`chrome://`), or invalid Zod message payload surfaces an explicit error message in the side panel and never hangs.
- `chrome.debugger` always detaches in a `finally` block even on CDP error.

## Acceptance tests

- `pnpm build` outputs MV3 manifest without `debugger` permission.
- `pnpm --filter @privacy-agent/extension build:dev` outputs MV3 manifest with `debugger` permission for dev comparison.
- Manual Chrome checks pass on Wikipedia, a login page, a long form, and GitHub.

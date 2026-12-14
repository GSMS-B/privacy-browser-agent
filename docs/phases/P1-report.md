# Phase 1 Report: Eyes (Page Reading Only)

## What was built
Phase 1 adds DOM and accessibility-oriented page reading (no screenshots, no AI/LLM calls, and no privacy redaction yet):

1. **`packages/core` (contracts + pure snapshot logic, zero browser APIs):**
   - `src/contracts/snapshot.ts`: Zod schemas and parsers for `BBox`, `ElementState`, `Element`, `FrameInfo`, `Viewport`, `PageSnapshot`, `SnapshotDiff`, `CapturePageRequest`/`Response`, and `CaptureAxTreeRequest`/`Response`.
   - `src/snapshot/tokens.ts`: Token estimation (`~chars / 4`) and compact LLM prompt serialization (`formatSnapshotForPrompt`, `estimatePromptTokens` ~9–12 tokens/element).
   - `src/snapshot/hash.ts`: Deterministic pure-JS dual-32-bit FNV-1a snapshot hash (excludes `timestamp`).
   - `src/snapshot/compress.ts`: Viewport-first prioritization (form controls/buttons ahead of links) and compact prompt token-budget compression (`2,000` token default).
   - `src/snapshot/diff.ts`: Element-level diff (`added`, `changed`, `removedIds`, `unchangedCount`) keyed by fingerprint.
   - `src/snapshot/merge.ts`: Merges multi-frame snapshots into one `PageSnapshot` with unique `e1..eN` IDs.

2. **`packages/perception-dom` (DOM snapshotter + stability wait):**
   - `src/build-snapshot.ts`: Extracts interactive (`a[href]`, `button`, `input`, `select`, `textarea`, ARIA interactive roles, `contenteditable`) and informative (`h1..h6`, `img[alt]`, leaf text blocks, status/alert) elements with roles, accessible names (`aria-labelledby` -> `aria-label` -> `label[for]` / wrapping `label` -> `alt` -> `title` -> `placeholder` -> visible text), states, values, bounding boxes, visibility, stable IDs (`e1`, `e2`, ...), and structural fingerprints.
   - `src/visibility.ts`: Style, size, visually-hidden clip (`sr-only`), and center-point occlusion (`document.elementFromPoint`) checks (shadow-DOM-host safe, and allows custom-styled `opacity: 0` checkboxes/radios).
   - `src/accessible-name.ts`: Strips hidden subtrees (`display: none`, `visibility: hidden`, `opacity: 0`, `[hidden]`, `aria-hidden="true"`, zero-clip) while reading descendant `<img alt>` and `<svg aria-label|title>` for icon buttons/links.
   - `src/role-state.ts`: Semantic role/state/value extraction plus non-native `[tabindex >= 0]` and leaf `cursor: pointer` interactive cards.
   - Traverses open shadow DOM, closed shadow roots (via `chrome.dom.openOrClosedShadowRoot` when available), and accessible same-origin iframes.
   - `src/stability.ts`: `waitForDomStability` MutationObserver quiet-window wait for SPAs and dynamic pages.

3. **`fixtures/` (HTML test fixtures):**
   - `login.html`, `multi-field-form.html`, `iframe.html` + `iframe-inner.html`, `shadow-dom.html`, `hidden-text.html`, `dynamic-content.html`.

4. **`packages/extension` (MV3 programmatic capture + side panel):**
   - `src/entrypoints/page-reader.ts`: Unlisted script injected programmatically via `chrome.scripting.executeScript({ allFrames: true })` ONLY when **Capture page** is clicked (no static `<all_urls>` content script, no host permissions).
   - `src/entrypoints/background.ts` + `src/lib/messaging.ts`: Zod-validated typed messages with `requestId` and timeout, multi-frame merge, viewport-first token compression, and diff against the previous snapshot on that tab.
   - `src/entrypoints/sidepanel/`: **Capture page** button, element count, estimated tokens, frame count + hash, diff summary, searchable element list (`id`, `role`, `name`), and **Download snapshot.json**.
   - **DEV-ONLY accessibility tree comparison:** Built only with `pnpm --filter @privacy-agent/extension build:dev` (`--mode devdebugger`), which adds `debugger` permission and reveals **Capture browser accessibility tree** (`chrome.debugger` `Accessibility.getFullAXTree` -> downloads `axtree.json`). Normal `pnpm build` omits `debugger` completely.

## Files changed / created
- `packages/core/SPEC.md`, `packages/core/src/index.ts`, `packages/core/src/contracts/{snapshot.ts,snapshot.test.ts}`, `packages/core/src/snapshot/{tokens.ts,hash.ts,compress.ts,diff.ts,merge.ts,snapshot.test.ts}`
- `packages/perception-dom/SPEC.md`, `packages/perception-dom/package.json`, `packages/perception-dom/src/{index.ts,env.d.ts,build-snapshot.ts,visibility.ts,accessible-name.ts,role-state.ts,stability.ts,snapshot.test.ts}`
- `packages/extension/SPEC.md`, `packages/extension/package.json`, `packages/extension/wxt.config.ts`, `packages/extension/src/env.d.ts`, `packages/extension/src/lib/{messaging.ts,tab-guard.ts,tab-guard.test.ts}`, `packages/extension/src/entrypoints/page-reader.ts`, `packages/extension/src/entrypoints/background.ts`, `packages/extension/src/entrypoints/sidepanel/{index.html,main.ts}`
- `fixtures/{login.html,multi-field-form.html,iframe.html,iframe-inner.html,shadow-dom.html,hidden-text.html,dynamic-content.html}`
- `pnpm-lock.yaml` (added `jsdom@31.3.0` devDependency in `packages/perception-dom`)

## How to run
1. Verify all automated checks and build the normal extension (`packages/extension/.output/chrome-mv3`):
   ```powershell
   pnpm check
   ```
2. *(Optional, for comparing against Chrome's full accessibility tree)* Build the dev-only variant with `debugger` permission:
   ```powershell
   pnpm --filter @privacy-agent/extension build:dev
   ```
   *(Switch back to the normal build without `debugger` anytime with `pnpm build`.)*

## Step-by-step human checks (how to verify by eye)
1. Go to `chrome://extensions` (Developer mode ON) and click **Reload** on **Privacy Browser Agent** (`packages\extension\.output\chrome-mv3`).
2. Click the puzzle-piece Extensions icon in Chrome's top-right toolbar and **pin** **Privacy Browser Agent** so its icon stays visible.
3. Open a page (e.g. Wikipedia), click the **Privacy Browser Agent** toolbar icon (this grants `activeTab` for that page and opens the side panel), then click **Capture page**. *(Whenever you switch to a new page/domain, click the toolbar icon once on that page if Chrome asks for page access.)*
4. Visit each page below, click **Capture page**, and inspect the element count, estimated tokens, and element list:
   - **Wikipedia** (e.g. `https://en.wikipedia.org/wiki/Privacy`): verify search box, links, and headings appear, tokens stay within the ~2,000 budget, and clicking **Capture page** again shows `initial` -> `diff` (`+0 ~0 -0` if unchanged).
   - **A login page** (or open `fixtures/login.html` via a local server / file URL with "Allow access to file URLs" enabled): verify email, password, checkbox, and Sign in button appear with proper roles and names.
   - **A long form** (e.g. `fixtures/multi-field-form.html` or a long web form): verify inputs, `<select>`, `<textarea>`, disabled/required states, and viewport-first truncation count (`shown / total`).
   - **GitHub** (e.g. a repository page): verify navigation tabs, repository links, buttons, and search bar are captured cleanly.
5. **Compare against Chrome DevTools:**
   - Open DevTools (`F12`) -> **Elements** -> **Accessibility** tab on one of the pages, and compare roles/names against the side panel list and **Download snapshot.json**.
   - *(Optional dev comparison)* Build with `build:dev`, reload the extension, click **Capture browser accessibility tree**, and compare `axtree.json` against `snapshot.json`.

## Test output (`pnpm check`)
```text
typecheck: all 5 workspace packages passed (tsc --noEmit / wxt prepare)
lint:      eslint . && prettier --check . -> All matched files use Prettier code style!
boundaries: depcruise packages -> ✔ no dependency violations found (73 modules, 80 dependencies cruised)
test:      vitest run -> Test Files 5 passed (5), Tests 27 passed (27)
             - packages/core/src/index.test.ts (2)
             - packages/core/src/contracts/snapshot.test.ts (3)
             - packages/core/src/snapshot/snapshot.test.ts (8)
             - packages/perception-dom/src/snapshot.test.ts (11)
             - packages/extension/src/lib/tab-guard.test.ts (3)
build:     wxt build -> ✔ Built extension in 840 ms (Σ Total size: 288.23 kB)
             manifest.json permissions: ["sidePanel","storage","scripting","activeTab","offscreen"] (no debugger, no host_permissions)
```

## Known gaps
- Real-site human checks (Wikipedia, login page, long form, GitHub, DevTools Accessibility comparison) await manual clicking in Chrome by the user.
- Cross-origin iframes cannot be accessed by `activeTab` alone if Chrome restricts subframes to a different origin without per-origin host permissions (addressed in Phase 7 toughening).


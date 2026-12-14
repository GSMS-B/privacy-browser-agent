# Phase 2 Report: Screenshots and Debug View

## What was built
Phase 2 adds visible-tab screenshot capture, DPR/zoom/scroll coordinate alignment, numbered element overlay rendering, `dom_quality` canvas detection, and dev-only debug bundle export:

1. **`packages/core` (contracts, coordinate math, and `dom_quality`):**
   - `src/contracts/snapshot.ts`: Added `DomQualitySchema`, `CaptureTimingsSchema`, `ViewportSchema.devicePixelRatio`, `PageSnapshotSchema.domQuality`, `CapturePageResponseSchema.{screenshotDataUrl,timings}`, and `ExportDebugBundleRequest`/`Response` schemas.
   - `src/snapshot/coordinates.ts`: Pure coordinate conversion helpers (`viewportBboxToPageBbox`, `pageBboxToViewportBbox`, `computeScreenshotScale`, `cssBboxToScreenshotBbox`) aligning CSS-pixel bounding boxes to physical screenshot pixels across OS `devicePixelRatio`, browser zoom (e.g. 150%), and scroll offsets.
   - `src/snapshot/dom-quality.ts`: `computeDomQuality` uses a 40x24 viewport occupancy grid to measure non-overlapping DOM viewport coverage (`visibleAreaCoverage`), `<canvas>` count (`canvasCount`), canvas coverage (`canvasAreaCoverage`), and flags `likelyCanvasPage` when `<canvas>` covers >= 10% of the viewport, a multi-canvas editor (`canvasCount >= 3`) covers >= 5%, or DOM is sparse with `<canvas>`.

2. **`packages/perception-dom`:**
   - `src/build-snapshot.ts`: Records `window.devicePixelRatio`, scans visible `<canvas>` bounding boxes, offsets nested same-origin iframe bounding boxes into top-frame CSS pixels, and populates `snapshot.domQuality`.

3. **`packages/extension` (screenshot + overlay + dev debug export):**
   - `src/entrypoints/background.ts`: Captures the visible tab PNG via `browser.tabs.captureVisibleTab` and records `domMs`, `screenshotMs`, and `totalMs` timings. Handles `EXPORT_DEBUG_BUNDLE` in `devdebugger` builds via `chrome.downloads` into `Downloads/agent-debug/<timestamp>/`.
   - `src/lib/overlay.ts`: `renderSnapshotOverlay` draws numbered bounding boxes (`e1`, `e2`, ...) over the screenshot PNG, color-coded by `source` and `interactive` (green = interactive controls including `button`, `textbox`, `radio`, `tab`, `menuitem`, etc.; blue = `link` and non-control interactive items; amber = informative; purple = vision), and exports `overlay.png`.
   - `src/entrypoints/sidepanel/`: Displays `DOM quality / <canvas>` summary, shows a warning banner on `Likely canvas page`, renders the live `overlay.png` preview with legend, provides **Download overlay.png**, and (in `build:dev`) exposes **Export debug bundle**.
   - `wxt.config.ts`: Normal `pnpm build` keeps permissions strictly `["sidePanel","storage","scripting","activeTab","offscreen"]`. `build:dev` (`--mode devdebugger`) outputs to `.output/chrome-mv3-devdebugger` with `"debugger"` and `"downloads"`.

## Files changed / created
- `packages/core/SPEC.md`, `packages/core/src/index.ts`, `packages/core/src/contracts/snapshot.ts`, `packages/core/src/snapshot/{coordinates.ts,coordinates.test.ts,dom-quality.ts,dom-quality.test.ts,merge.ts}`
- `packages/perception-dom/SPEC.md`, `packages/perception-dom/src/{build-snapshot.ts,snapshot.test.ts}`
- `packages/extension/SPEC.md`, `packages/extension/wxt.config.ts`, `packages/extension/src/lib/{overlay.ts,overlay.test.ts}`, `packages/extension/src/entrypoints/background.ts`, `packages/extension/src/entrypoints/sidepanel/{index.html,main.ts}`
- `docs/phases/P2-report.md`

## How to run
1. Run all checks and build the normal extension (`.output/chrome-mv3`):
   ```powershell
   pnpm check
   ```
2. Build the dev extension with `chrome.downloads` & `chrome.debugger` enabled (`.output/chrome-mv3-devdebugger`):
   ```powershell
   pnpm --filter @privacy-agent/extension build:dev
   ```

## Step-by-step human checks (how to verify by eye)
1. In `chrome://extensions` (Developer mode ON), load `c:\Users\memor\Videos\Privacy Browser\packages\extension\.output\chrome-mv3-devdebugger` (to test the full debug bundle export too) or reload `.output/chrome-mv3` (for normal view + `Download overlay.png`).
2. **Check 1 — Wikipedia (box alignment):**
   - Open `https://en.wikipedia.org/wiki/Privacy`, click the extension toolbar icon, and click **Capture page**.
   - Inspect the **Overlay preview** (or click **Download overlay.png** / **Export debug bundle** and open `overlay.png`): verify green/blue/amber boxes and numbered labels (`e1`, `e4`, ...) sit cleanly around the Search box, buttons, links, and headings, and `DOM quality` does **not** flag it as a canvas page.
3. **Check 2 — Google Docs and Canva (canvas detection):**
   - Open a document in **Google Docs** (`https://docs.google.com/...`) and a design in **Canva** (`https://www.canva.com/...`), click the toolbar icon -> **Capture page**.
   - Verify `<canvas>` count is > 0 and the amber **"Likely canvas page"** warning banner appears in the side panel.
4. **Check 3 — Zoomed page (150% zoom):**
   - On Wikipedia (or any page), press `Ctrl` + `+` until Chrome zoom shows **150%**, click the toolbar icon -> **Capture page**.
   - Check `DPR / Diff` shows `1.50x` (or `1.5x` * OS scale) and open `overlay.png` to verify boxes still align tightly with the zoomed elements rather than drifting off-scale.
5. **Check 4 — Dev debug export folder (`chrome-mv3-devdebugger`):**
   - Click **Export debug bundle**, then open `Downloads\agent-debug\<timestamp>\` in File Explorer and verify all 4 files exist: `snapshot.json`, `screenshot.png`, `overlay.png`, and `meta.json` (containing `url`, `viewport`, `devicePixelRatio`, `domQuality`, and `timings`).

## Test output (`pnpm check` + `build:dev`)
```text
typecheck: all 5 workspace packages passed (tsc --noEmit / wxt prepare)
lint:      eslint . && prettier --check . -> All matched files use Prettier code style!
boundaries: depcruise packages -> ✔ no dependency violations found (83 modules, 96 dependencies cruised)
test:      vitest run -> Test Files 8 passed (8), Tests 37 passed (37)
             - packages/core/src/index.test.ts (2)
             - packages/core/src/contracts/snapshot.test.ts (3)
             - packages/core/src/snapshot/snapshot.test.ts (8)
             - packages/core/src/snapshot/coordinates.test.ts (3)
             - packages/core/src/snapshot/dom-quality.test.ts (4)
             - packages/perception-dom/src/snapshot.test.ts (12)
             - packages/extension/src/lib/tab-guard.test.ts (3)
             - packages/extension/src/lib/overlay.test.ts (2)
build:     .output/chrome-mv3 -> 297.80 kB (permissions: sidePanel, storage, scripting, activeTab, offscreen)
build:dev: .output/chrome-mv3-devdebugger -> 299.45 kB (permissions: + debugger, downloads)
```

## Known gaps
- Verified by user in Chrome: Wikipedia 100% zoom, Wikipedia 150% zoom (`1.25x` OS DPR), Canva (`tab`/`menuitem` green control boxes), Google Docs (`2 <canvas> element(s) cover 67% of the viewport` flagged as `Likely canvas page`, toolbar boxes aligned at `1.75x` DPR), and `Downloads/agent-debug/` export bundle.
- Cross-origin iframes injected separately by `allFrames` do not yet add parent iframe CSS `(x, y)` offsets onto the top-tab screenshot (same-origin iframes do; cross-origin frame rect lookup is deferred to Phase 7).


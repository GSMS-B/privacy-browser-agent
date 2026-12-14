# SPEC: @privacy-agent/core

## Purpose

Pure TypeScript domain logic and Zod boundary schemas shared across all packages, completely isolated from browser and extension APIs.

## Public API

### Phase 0

- `PackageHealthSchema`, `PackageHealth`, `parsePackageHealth(input)`

### Phase 1 (Contracts & Snapshot)

- **Contracts (Zod schemas + inferred TS types + `parse*` validators):**
  - `BBoxSchema`, `BBox`
  - `ElementStateSchema`, `ElementState`
  - `ElementSchema`, `Element` (`id`, `frameId`, `role`, `tag`, `name`, `label?`, `text?`, `value?`, `placeholder?`, `state`, `bbox`, `visible`, `interactive`, `fingerprint`, `source`)
  - `FrameInfoSchema`, `FrameInfo`
  - `ViewportSchema`, `Viewport`
  - `PageSnapshotSchema`, `PageSnapshot`
  - `SnapshotDiffSchema`, `SnapshotDiff`
  - Typed extension messages with `requestId` & `timestamp`: `CapturePageRequestSchema`, `CapturePageResponseSchema`, `CaptureAxTreeRequestSchema`, `CaptureAxTreeResponseSchema`
- **Snapshot utilities (pure):**
  - `estimateTokens(textOrSnapshot): number` (`Math.ceil(chars / 4)`)
  - `formatSnapshotForPrompt(snapshot): string`: Compact line-oriented representation used to budget and feed observations to LLMs without wasting tokens on internal metadata (`bbox`, `fingerprint`, etc.).
  - `estimatePromptTokens(snapshot): number`: Token estimate of `formatSnapshotForPrompt(snapshot)`.
  - `hashSnapshot(snapshot): string` (deterministic pure-JS hash over elements + url)
  - `compressSnapshot(snapshot, options?): PageSnapshot` (viewport-first prioritization — interactive controls ahead of links — + compact prompt token budget enforcement)
  - `diffSnapshots(previous, current): SnapshotDiff` (added, changed, removed element ids)

### Phase 2 (Screenshots, Coordinate Math, & DOM Quality)

- **Contracts:** `DomQualitySchema` (`visibleAreaCoverage`, `canvasCount`, `canvasAreaCoverage`, `likelyCanvasPage`, `reason?`), `ViewportSchema.devicePixelRatio?`, `PageSnapshotSchema.domQuality?`, `CaptureTimingsSchema`, `CapturePageResponseSchema.screenshotDataUrl?` / `timings?`.
- **Coordinate math (`src/snapshot/coordinates.ts`):**
  - `viewportBboxToPageBbox(bbox, viewport)` & `pageBboxToViewportBbox(pageBbox, viewport)`
  - `computeScreenshotScale(viewport, screenshot, devicePixelRatio?)`
  - `cssBboxToScreenshotBbox(bbox, transform, isPageAbsolute?)`: converts CSS-pixel bounding boxes (accounting for `devicePixelRatio`, zoom scaling, and scroll offset) into clipped physical screenshot-pixel bounding boxes (or `null` if offscreen).
- **DOM quality (`src/snapshot/dom-quality.ts`):**
  - `computeDomQuality({ viewport, elements, canvasBboxes }): DomQuality`: grid-samples visible DOM area share, canvas area share, `<canvas>` count, and sets `likelyCanvasPage`.

## Invariants

- Zero imports of browser/DOM packages (`wxt`, `webextension-polyfill`, DOM types) or workspace packages outside `core`.
- Zero references to browser globals (`window`, `document`, `chrome`, `browser`, `navigator`, `localStorage`, `sessionStorage`).
- All objects crossing module boundaries are validated with Zod schemas.
- `compressSnapshot` always preserves viewport-visible interactive elements ahead of offscreen elements and never exceeds the configured token budget when elements can be dropped.

## Errors

- Zod parsers throw `ZodError` on malformed inputs.
- `compressSnapshot` throws `RangeError` if `tokenBudget <= 0`.

## Acceptance tests

- Unit tests validate `PageSnapshotSchema`, `ElementSchema`, and message schemas (valid + invalid payloads).
- Unit tests verify `estimateTokens`, `hashSnapshot` determinism, `compressSnapshot` viewport-first truncation under tight token budgets, and `diffSnapshots` detecting added/changed/removed elements.

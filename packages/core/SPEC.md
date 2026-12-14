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

### Phase 3 (Shield: Privacy Detection, Redaction, & Policy Gate)

- **Contracts (`src/contracts/privacy.ts` + `snapshot.ts`):**
  - `ElementSchema` adds optional `inputType`, `autocomplete`, and `fieldName` metadata from DOM controls.
  - `PiiClassSchema` (`EMAIL | PHONE | CARD | AADHAAR | PAN | OTP | SECRET`), `FindingSchema` (references `elementId`, `field`, optional `start`/`end` offsets, `class`, `confidence`, `detector` — never stores raw PII), `TrustZoneSchema` (`LOCAL_LOOPBACK | LOCAL_NETWORK | CLOUD_FREE | CLOUD_PAID`), `PrivacyLevelSchema` (`strict | balanced | direct`), `PolicyDecisionSchema`, `SanitizedElementSchema` (adds `valueState: 'empty' | 'filled'`), `SanitizedObsSchema`, `CapturePageRequestSchema` (optional policy preview settings), `CapturePageResponseSchema` (optional `sanitizedObs`, `policyDecision`, `findingsSummary`), and `ClearVaultRequest/Response`.
- **Privacy (`src/privacy/`):**
  - `PrivacyDetector` interface (`detect(snapshot): Finding[] | Promise<Finding[]>`) with one module per detector registered in `registry.ts`: `structure` (`password`, `cc-number`, `one-time-code`, `email`, `tel`, `autocomplete`, field names/labels), `email`, `phone` (incl. `+91`), `card` (Luhn-verified), `aadhaar` (12 digits + Verhoeff checksum), `pan`.
  - `runDetectorsFailClosed(snapshot, options?)`: runs detectors with per-detector timeouts/try-catch; on any throw or timeout, fails closed (`downgradedToStructureOnly: true`).
  - `redactSnapshot(snapshot, decision, findings, vault?)`: applies deterministic typed placeholders (`[EMAIL_1]`, `[SECRET_2]`, etc.), enforces Strict default-deny on all input values with `valueState: 'empty' | 'filled'`, strips text/values/free labels on fail-closed downgrade, and formats exact `SanitizedObs` + `promptText`.
- **Policy (`src/policy/`):**
  - `classifyTrustZone(endpointUrl, options?)` & `evaluatePolicyGate(input)` deciding zone by endpoint hostname (`LOCAL_LOOPBACK` only for `localhost` / `127.0.0.1` / `::1`; LAN untrusted unless user-marked trusted) and computing `PolicyDecision` (`keepSecretRefs` on by default).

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
- Unit tests verify each privacy detector (`structure`, `email`, `phone`, `card`+Luhn, `aadhaar`+Verhoeff, `pan`), fail-closed downgrade on throw/timeout, deterministic placeholders, Strict input masking (`valueState`), and `classifyTrustZone` / `evaluatePolicyGate` rules.

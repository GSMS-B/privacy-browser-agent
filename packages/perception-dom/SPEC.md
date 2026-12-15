# SPEC: @privacy-agent/perception-dom

## Purpose

Content-script-compatible DOM and accessibility perception that extracts compact, structured `PageSnapshot` observations from live web pages.

## Public API

### Phase 0

- `PERCEPTION_DOM_PACKAGE`

### Phase 1

- `BuildSnapshotOptions`: `{ frameId?: number; maxTextLength?: number; includeInvisible?: boolean; getClosedShadowRoot?: (el: Element) => ShadowRoot | null }`
- `buildSnapshot(doc: Document, options?: BuildSnapshotOptions): PageSnapshot`: Extracts interactive and informative elements (`a`, `button`, `input`, `select`, `textarea`, ARIA roles, `tabindex >= 0`, leaf `cursor: pointer` click targets, headings, key text), computes accessible names (`aria-labelledby`, `aria-label`, `label[for]`, wrapping `label`, `alt`, `title`, `placeholder`, visible text including descendant `<img alt>` and `<svg aria-label|title>`), extracts state/value/bbox/visibility (style, size, center occlusion, allowing custom-styled `opacity: 0` checkboxes/radios), strips hidden text, traverses open shadow DOM + closed shadow roots (via injected `getClosedShadowRoot` hook) + same-origin iframes, assigns stable IDs (`e1`, `e2`, ...) + deterministic fingerprints, and returns a Zod-validated `PageSnapshot`.
- `waitForDomStability(doc: Document, options?: { quietMs?: number; timeoutMs?: number }): Promise<{ settled: boolean; waitedMs: number }>`: Waits for a DOM mutation quiet window before capturing SPAs/dynamic pages.

### Phase 2

- `buildSnapshot` records `viewport.devicePixelRatio` (`window.devicePixelRatio || 1`), scans visible `<canvas>` elements across traversed frames/shadow roots, offsets nested same-origin iframe element bounding boxes into top-frame CSS pixels, and populates `snapshot.domQuality` via `computeDomQuality`.

### Phase 3 & 3.1

- `buildSnapshot` extracts structural control attributes (`inputType`, `autocomplete`, `fieldName`) on form elements, captures `<dt>`/`<dd>` key-value text, and extracts direct leaf `<div>`/`<span>` text blocks (`isLeafTextBlock` — excluding wrappers around interactive/semantic descendants) so React/SPA delivery addresses, phone numbers, and recipient names are observed and redacted without wrapper bloat.

## Invariants

- Imports from `@privacy-agent/core` only via its root `index.ts`.
- Never touches network APIs or secret storage.
- Hidden elements (`display: none`, `visibility: hidden`, `opacity: 0`, `hidden`, `aria-hidden="true"`, zero-size clipped `sr-only`) never leak hidden text into accessible names or snapshot elements.
- Returned `PageSnapshot` always passes `PageSnapshotSchema.parse(...)`.

## Errors

- Throws if `doc` is missing/invalid or if `PageSnapshotSchema` validation fails.

## Acceptance tests

- JSDOM unit tests against 6 HTML fixtures: `login`, `multi-field-form`, `iframe`, `shadow-dom`, `hidden-text`, and `dynamic-content` (including `waitForDomStability` and center occlusion checks).

# SPEC: @privacy-agent/perception-vision

## Purpose

Optional on-demand visual perception wrappers (face detection, OCR, OmniParser) designed to run in the extension offscreen document.

## Public API

### Phase 0 (current)

- `PERCEPTION_VISION_PACKAGE`: Package identifier constant (skeleton placeholder).

_(Phases 8–9 will specify detector and image-redaction interfaces here before implementation.)_

## Invariants

- Imports from `@privacy-agent/core` only via its root `index.ts`.
- Never required at install time by `core` or `perception-dom`.

## Errors

- _(Defined in Phase 8.)_

## Acceptance tests

- Typecheck, lint, and boundary checks pass with zero errors.

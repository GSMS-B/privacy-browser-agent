# SPEC: @privacy-agent/perception-dom

## Purpose

Content-script-compatible DOM and accessibility perception that extracts compact, structured `PageSnapshot` observations from live web pages.

## Public API

### Phase 0 (current)

- `PERCEPTION_DOM_PACKAGE`: Package identifier constant (skeleton placeholder).

_(Phase 1 will specify `buildSnapshot` and snapshot compression/diff interfaces here before implementation.)_

## Invariants

- Imports from `@privacy-agent/core` only via its root `index.ts`.
- Never touches network APIs or secret storage.

## Errors

- _(Defined in Phase 1.)_

## Acceptance tests

- Typecheck, lint, and boundary checks pass with zero errors.

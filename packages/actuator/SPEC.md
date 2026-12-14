# SPEC: @privacy-agent/actuator

## Purpose

Executes validated typed actions on web pages using synthetic, trusted (CDP), or coordinate strategies and verifies deterministic page effects.

## Public API

### Phase 0 (current)

- `ACTUATOR_PACKAGE`: Package identifier constant (skeleton placeholder).

_(Phase 6 will specify actuation strategies and deterministic verification interfaces here before implementation.)_

## Invariants

- Imports from `@privacy-agent/core` only via its root `index.ts`.
- Secret values are resolved only at the final actuation boundary and never logged.

## Errors

- _(Defined in Phase 6.)_

## Acceptance tests

- Typecheck, lint, and boundary checks pass with zero errors.

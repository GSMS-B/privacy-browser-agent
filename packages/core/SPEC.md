# SPEC: @privacy-agent/core

## Purpose

Pure TypeScript domain logic and Zod boundary schemas shared across all packages, completely isolated from browser and extension APIs.

## Public API

### Phase 0 (current)

- `PackageHealthSchema`: Zod schema validating `{ package: string, ready: boolean }`.
- `PackageHealth`: Inferred TypeScript type from `PackageHealthSchema`.
- `parsePackageHealth(input: unknown): PackageHealth`: Validates unknown input against `PackageHealthSchema`.

_(Additional modules — `contracts`, `snapshot`, `policy`, `privacy`, `providers`, `agent` — will be specified here before their respective phases.)_

## Invariants

- Zero imports of browser/DOM packages (`wxt`, `webextension-polyfill`, DOM types) or workspace packages outside `core`.
- Zero references to browser globals (`window`, `document`, `chrome`, `browser`, `navigator`, `localStorage`, `sessionStorage`).
- All objects crossing module boundaries are validated with Zod schemas.

## Errors

- `parsePackageHealth` throws a Zod validation error (`ZodError`) when given malformed input.

## Acceptance tests

- `parsePackageHealth` accepts valid `{ package: '@privacy-agent/core', ready: true }` and rejects missing/wrong-typed fields.

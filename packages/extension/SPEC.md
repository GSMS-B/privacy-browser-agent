# SPEC: @privacy-agent/extension

## Purpose

Chrome Manifest V3 extension packaging the background service worker, side panel UI, options UI, and offscreen ML runtime host.

## Public API

### Phase 0 (current)

- MV3 entrypoints under `src/entrypoints/`:
  - `background.ts`: Service worker placeholder.
  - `sidepanel/index.html`: Side panel displaying `"Agent ready"`.
  - `options/index.html`: Options page placeholder.
  - `offscreen/index.html`: Offscreen document placeholder.
- `src/index.ts`: Package metadata export (`EXTENSION_PACKAGE`).

## Invariants

- Manifest V3 (`manifest_version: 3`).
- Install permissions strictly limited to `sidePanel`, `storage`, `scripting`, `activeTab`, `offscreen`.
- Zero `host_permissions` in Phase 0.
- Imports from workspace packages only via each package's root `index.ts`.

## Errors

- Side panel validates package health via `@privacy-agent/core`; invalid state surfaces a visible error instead of silent failure.

## Acceptance tests

- `pnpm build` outputs a loadable MV3 extension under `packages/extension/.output/chrome-mv3/` with `manifest.json`, `sidepanel.html` containing `"Agent ready"`, `options.html`, `offscreen.html`, and `background.js`.

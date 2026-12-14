# Phase 0 Report: Setup

## What was built
An empty, strict TypeScript `pnpm` workspace and Manifest V3 Chrome extension skeleton with no product features yet:
- **Repository scaffolding:** `.gitignore`, `AGENTS.md`, `docs/DECISIONS.md`, `docs/phases/`, and placeholder folders (`fixtures/`, `eval/`, `tests/e2e/`, `spikes/`).
- **Workspace packages** (each with `package.json`, strict `tsconfig.json` extending `tsconfig.base.json`, `src/index.ts`, `README.md`, and `SPEC.md`):
  - `packages/core` (`@privacy-agent/core`) — pure logic skeleton with `PackageHealthSchema` (Zod) and a Vitest unit test (`src/index.test.ts`).
  - `packages/perception-dom` (`@privacy-agent/perception-dom`) — empty placeholder.
  - `packages/perception-vision` (`@privacy-agent/perception-vision`) — empty placeholder.
  - `packages/actuator` (`@privacy-agent/actuator`) — empty placeholder.
  - `packages/extension` (`@privacy-agent/extension`) — WXT Manifest V3 skeleton with background service worker, side panel (`"Agent ready"`), options placeholder, and offscreen page placeholder. Permissions: `sidePanel`, `storage`, `scripting`, `activeTab`, `offscreen` (no host permissions).
- **Tooling and automated checks:**
  - Strict TypeScript (`5.9.3`) via `tsconfig.base.json` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`).
  - ESLint (`10.17.0` + `typescript-eslint@8.75.0`) + Prettier (`3.10.3`), including `no-restricted-globals` / `no-restricted-imports` blocking browser APIs in `packages/core`.
  - `dependency-cruiser` (`18.9.1`) enforcing Rule 5 via `pnpm check:boundaries` (no cross-package deep imports, no browser deps in `core`, no circular deps, no imports from `spikes/`).
  - Vitest (`5.1.2`) unit test runner.

## Versions selected and why
- `wxt@0.21.5` (MIT) — actively maintained Manifest V3 extension builder with built-in support for service worker, side panel, options, and unlisted/offscreen pages.
- `zod@4.6.7` (MIT) — runtime schema validation for module boundaries.
- `typescript@5.9.3` (Apache-2.0) — chosen over `7.x` because `typescript-eslint@8.75.0` currently requires `typescript >=4.8.4 <6.1.0`.
- `vitest@5.1.2` (MIT) — fast TypeScript unit test runner.
- `eslint@10.17.0`, `@eslint/js@10.0.1`, `typescript-eslint@8.75.0`, `prettier@3.10.3` (MIT) — linting and formatting.
- `dependency-cruiser@18.9.1` (MIT) — automated package boundary verification.

## Files created
- Root: `.gitignore`, `AGENTS.md`, `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.mjs`, `.dependency-cruiser.cjs`, `vitest.config.ts`, `.prettierrc`, `.prettierignore`
- Docs: `docs/DECISIONS.md`, `docs/phases/.gitkeep`, `docs/phases/P0-report.md`
- Placeholders: `fixtures/README.md`, `eval/README.md`, `tests/e2e/README.md`, `spikes/README.md`
- `packages/core/`: `package.json`, `tsconfig.json`, `README.md`, `SPEC.md`, `src/index.ts`, `src/index.test.ts`
- `packages/perception-dom/`: `package.json`, `tsconfig.json`, `README.md`, `SPEC.md`, `src/index.ts`
- `packages/perception-vision/`: `package.json`, `tsconfig.json`, `README.md`, `SPEC.md`, `src/index.ts`
- `packages/actuator/`: `package.json`, `tsconfig.json`, `README.md`, `SPEC.md`, `src/index.ts`
- `packages/extension/`: `package.json`, `tsconfig.json`, `wxt.config.ts`, `README.md`, `SPEC.md`, `src/index.ts`, `src/entrypoints/background.ts`, `src/entrypoints/sidepanel/{index.html,main.ts}`, `src/entrypoints/options/{index.html,main.ts}`, `src/entrypoints/offscreen/{index.html,main.ts}`

## How to run (your terminal steps)
Run these commands in order from `c:\Users\memor\Videos\Privacy Browser`:

```powershell
pnpm install
pnpm check
```

(`pnpm check` runs `pnpm typecheck`, `pnpm lint`, `pnpm check:boundaries`, `pnpm test`, and `pnpm build`.)

## Step-by-step human checks (how to verify by eye)
1. Confirm `pnpm check` finishes with 0 errors and builds `packages/extension/.output/chrome-mv3/`.
2. Open Google Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select:
   `c:\Users\memor\Videos\Privacy Browser\packages\extension\.output\chrome-mv3`
5. Confirm **Privacy Browser Agent** appears with no errors, and click **Details -> View in Chrome / Permissions** (or inspect `manifest.json`) to verify only `sidePanel`, `storage`, `scripting`, `activeTab`, and `offscreen` are listed with no site permissions.
6. Open Chrome's **Side Panel** (click the Side Panel icon at the top right of Chrome, then pick **Privacy Browser Agent** from the dropdown; or right-click the extension icon and click **Open side panel**).
7. Confirm the side panel shows:
   - Heading: **Agent ready**
   - Status line: **`@privacy-agent/core: ok`**

## Test output
Executed `pnpm check` (after `pnpm install` and `pnpm format`):

```text
> privacy-browser-agent@0.0.0 check C:\Users\memor\Videos\Privacy Browser
> pnpm typecheck && pnpm lint && pnpm check:boundaries && pnpm test && pnpm build

typecheck:
  packages/actuator: tsc --noEmit (1.4s)
  packages/perception-dom: tsc --noEmit (1.4s)
  packages/perception-vision: tsc --noEmit (1.3s)
  packages/core: tsc --noEmit (1.7s)
  packages/extension: wxt prepare && tsc --noEmit (5.4s)

lint:
  eslint . && prettier --check .
  All matched files use Prettier code style!

check:boundaries:
  depcruise packages --config .dependency-cruiser.cjs
  ✔ no dependency violations found (41 modules, 31 dependencies cruised)

test:
  vitest run
  ✓ packages/core/src/index.test.ts (2 tests) 16ms
  Test Files  1 passed (1)
       Tests  2 passed (2)

build:
  @privacy-agent/extension: wxt build (Vite 8.4.2)
  ✔ Built extension in 671 ms
  Σ Total size: 82.21 kB
```

## Known gaps / notes
- No features are implemented yet (by design for Phase 0).
- GitHub remote repository is not connected yet; once `pnpm check` and Chrome verification pass, create an empty repo on GitHub and push the first commit + `p0-setup` tag.


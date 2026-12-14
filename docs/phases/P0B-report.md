# Phase 0B Report: ML Runtime & Bundle Size Risk Checks

## Scope
Throwaway experiments executed strictly inside `/spikes` (not imported by any product package under `packages/`):
- **S1:** Minimal MV3 Chrome extension (`spikes/p0b-onnx/ext/`) loading a tiny public face-detection ONNX model (`version-RFB-320.onnx`, ~1.21 MB) inside an **offscreen document** using `onnxruntime-web@1.31.1`, attempting **WebGPU** first with automatic fallback to **WASM**.
- **S2:** Bundling `onnxruntime-web` `.mjs` and `.wasm` runtime files inside the extension (zero remote code, MV3 CSP `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';`) and measuring total package size + largest files.
- **Colab guide:** [spikes/COLAB_OMNIPARSER.md](../../spikes/COLAB_OMNIPARSER.md) covering OmniParser v2 download and ONNX export checks for `icon_detect` (YOLO) and `icon_caption_florence` (Florence-2).

## Files added / changed
- `spikes/SPEC.md` — Spike contract and isolation invariants.
- `spikes/p0b-onnx/package.json` — Isolated spike manifest (`onnxruntime-web@1.31.1`, MIT; outside `pnpm-workspace.yaml`).
- `spikes/p0b-onnx/scripts/prepare-spike.mjs` — Copies only the required `ort.webgpu.min.mjs` + `ort-wasm-simd-threaded*.{mjs,wasm}` files into `ext/vendor/` and downloads `version-RFB-320.onnx` into `ext/models/`.
- `spikes/p0b-onnx/scripts/measure-size.mjs` — Prints S2 total package size and every file >= 50 KB.
- `spikes/p0b-onnx/ext/` — `manifest.json`, `background.js`, `offscreen.html`, `offscreen.js`, `popup.html`, `popup.js`.
- `spikes/COLAB_OMNIPARSER.md` — Step-by-step Colab ONNX export guide for OmniParser v2.
- `.gitignore`, `.prettierignore`, `eslint.config.mjs` — Ignore generated spike binaries (`ext/vendor/`, `ext/models/`) and allow Chrome/Node globals in `/spikes`.

## How to run S1 and S2 (your terminal + Chrome)
1. Install spike runtime and download the tiny test model (~1.21 MB):
   ```powershell
   cd "c:\Users\memor\Videos\Privacy Browser\spikes\p0b-onnx"
   pnpm install --ignore-workspace
   pnpm run prepare-spike
   pnpm run measure
   ```
2. Return to repo root and verify product checks are unaffected:
   ```powershell
   cd "c:\Users\memor\Videos\Privacy Browser"
   pnpm check
   ```
3. Load the spike extension in Chrome (`chrome://extensions` -> Developer mode -> **Load unpacked** -> `c:\Users\memor\Videos\Privacy Browser\spikes\p0b-onnx\ext`).
4. Click the **P0B ONNX Risk Check (Spike)** toolbar icon -> click **Run Auto (WebGPU -> WASM)** and **Force WASM**, and copy the printed metrics below.

---

## Results table (observed outputs)

### S1: Offscreen ONNX Runtime benchmark (`version-RFB-320.onnx`)
| Metric | Auto (`webgpu` -> `wasm` fallback) | Forced `wasm` |
|---|---|---|
| Backend that ran | `WEBGPU` | `WASM` |
| Fallback reason (if any) | `None (primary succeeded)` | `None (forced)` |
| Model load time (ms) | `1799.5 ms` (`fetch 11 ms + session 1788.5 ms`) | `409.2 ms` (`fetch 9.5 ms + session 399.7 ms`) |
| 1st inference time (ms) | `3028.5 ms` | `112.5 ms` |
| Warm inference time (ms) | `28.3 ms` | `39.4 ms` |
| Offscreen JS heap memory (MB) | `9.22 MB used / 12.36 MB total` | `11.3 MB used / 14.66 MB total` |
| Output tensors verified | `scores[1x4420x2], boxes[1x4420x4]` | `scores[1x4420x2], boxes[1x4420x4]` |

### S2: Bundled extension size (no remote code)
| Category | Measured size |
|---|---|
| Total unpacked spike extension | `28.76 MB (30,151,924 B)` |
| Bundled ORT runtime (`ext/vendor/`) | `27.53 MB (28,871,937 B)` |
| Tiny test model (`ext/models/`) | `1.21 MB (1,270,727 B)` |
| Extension JS + HTML code | `9.0 KB (9,260 B)` |

Large files (>= 50 KB) from `pnpm run measure`:
- `vendor/ort-wasm-simd-threaded.asyncify.wasm`: `27.42 MB (28,747,738 B)`
- `models/version-RFB-320.onnx`: `1.21 MB (1,270,727 B)`
- `vendor/ort.webgpu.min.mjs`: `69.1 KB (70,742 B)`
- `vendor/ort-wasm-simd-threaded.asyncify.mjs`: `52.2 KB (53,457 B)`

---

## Recommendation: Where ML should run

**Recommendation: Offscreen Document** (matching [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md) Section 3), with a strict **one ML model session at a time** rule.

| Location | Pros | Cons | Verdict |
|---|---|---|---|
| **Service Worker** | Always reachable by background state machine; supports WASM/WebGPU in modern Chrome | Chrome suspends idle MV3 service workers unpredictably (~30s), wiping loaded WASM/WebGPU models and forcing multi-second reloads mid-task; no DOM/Canvas APIs for image cropping/redaction | **Not recommended** for ML |
| **Side Panel** | Has full DOM/Canvas/WebGPU access | Destroyed immediately whenever the user closes or switches away from the side panel, aborting or reloading ML mid-run | **Not recommended** for ML |
| **Offscreen Document** | Full DOM/Canvas/WebGPU + WASM support; survives side panel close and brief worker restarts; shares extension-origin model cache | Chrome allows only one offscreen document per extension and can still reclaim it under memory pressure | **Recommended** (treat model sessions as reloadable on demand, and release one model before loading another) |

## Key takeaways from S1 & S2
- **Offscreen WebGPU & WASM both work in Chrome MV3** with zero remote code and CSP `script-src 'self' 'wasm-unsafe-eval'; object-src 'self';`.
- **Cold-start vs warm trade-off:** On this tiny ~1.21 MB face model, WebGPU spent ~4.83 s total on session creation + first shader compile (`1799.5 ms + 3028.5 ms`), then dropped to `28.3 ms` warm; WASM started in `~0.52 s` total (`409.2 ms + 112.5 ms`) and ran `39.4 ms` warm. Keeping the offscreen session alive across steps (or preferring WASM for tiny single-shot models) avoids repeated shader compilation.
- **Runtime packaging gotcha caught early:** `onnxruntime-web@1.31.1`'s `ort.webgpu.min.mjs` specifically imports `ort-wasm-simd-threaded.asyncify.mjs` + `.asyncify.wasm` (`27.42 MB`), NOT `.jsep.*`. Copying only those 3 runtime files keeps the ORT runtime at `27.53 MB` (though it will still be the largest fixed cost in the Phase 8/9 bundle).

## Root verification (`pnpm check`)
```text
typecheck: all 5 workspace packages passed (tsc --noEmit / wxt prepare)
lint:      eslint . && prettier --check . -> All matched files use Prettier code style!
boundaries: depcruise packages -> ✔ no dependency violations found (44 modules, 32 dependencies cruised)
test:      vitest run -> Test Files 1 passed (1), Tests 2 passed (2)
build:     wxt build -> ✔ Built extension in 667 ms (Σ Total size: 82.21 kB)
```

## Known gaps
- Colab export outputs in [spikes/COLAB_OMNIPARSER.md](../../spikes/COLAB_OMNIPARSER.md) await running in a Colab GPU session when preparing Phase 9.


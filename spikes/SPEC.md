# SPEC: spikes (Phase 0B Risk Checks)

## Purpose

Throwaway experiments inside `/spikes` to measure MV3 offscreen ML execution (S1), bundled `onnxruntime-web` package size with no remote code (S2), and OmniParser v2 ONNX export feasibility in Colab.

## Public API

- None. Nothing in `/spikes` may be exported to or imported by `packages/*`.

## Invariants

- All spike code lives strictly inside `/spikes` (plus the report in `docs/phases/P0B-report.md`).
- Zero imports from `/spikes` into any product package (`enforced by pnpm check:boundaries`).
- Spike extension bundles `onnxruntime-web` JS and `.wasm` files locally inside the extension folder (no CDN/remote code), with MV3 CSP `wasm-unsafe-eval`.

## Errors

- WebGPU initialization failure must cleanly fall back to WASM (`['webgpu', 'wasm']` -> `['wasm']`) and report which backend ran.
- Missing model file or invalid tensor shape must surface a clear status message in the spike popup/UI.

## Acceptance tests

- Load the unpacked spike extension in Chrome, click **Run S1/S2 Benchmark**, and observe printed load time, inference time, memory used, backend used (`webgpu` or `wasm`), total package size, and largest files.
- `pnpm check` in the repo root continues to pass cleanly with zero boundary violations.

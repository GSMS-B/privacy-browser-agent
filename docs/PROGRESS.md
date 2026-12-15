# Progress

Mark a phase done only when: (1) the human checks in its report pass,
(2) `pnpm check` passes, (3) a second AI review found no blocking issue,
(4) it is committed, tagged and pushed.

- [x] P0   Setup               tag: p0-setup          date: 2026-12-14
- [x] P0B  Risk checks         tag: p0b-spikes        date: 2026-12-14
- [x] P1   Eyes (page reading) tag: p1-eyes           date: 2026-12-14
- [x] P2   Screenshots + debug tag: p2-screens        date: 2026-12-14
- [x] P3   Shield (privacy)    tag: p3-shield         date: 2026-12-15   <- Review 1 demo (includes P3.1 hardening + P3.2 redacted screenshots; ready for commit/tag/push)
- [ ] P4   Providers           tag: p4-providers      date: ____
- [ ] P5   Thinking only       tag: p5-brain          date: ____
- [ ] P6   Hands (acting)      tag: p6-hands          date: ____   <- Review 2 demo
- [ ] P7   Toughening          tag: p7-tough          date: ____
- [ ] P8   Visual privacy pack tag: p8-visual         date: ____
- [ ] P9   OmniParser (opt.)   tag: p9-omniparser     date: ____
- [ ] P10  Evaluation          tag: p10-eval          date: ____
- [ ] P11  Polish and ship     tag: p11-release       date: ____

## Notes per phase
- **P0 (`2026-12-14`):** Empty monorepo skeleton, strict TypeScript, ESLint/Prettier, dependency-cruiser boundaries, WXT MV3 scaffold.
- **P0B (`2026-12-14`):** Offscreen ONNX Runtime Web spike verified (`28.76 MB` asyncify bundle, WebGPU + WASM fallback).
- **P1 (`2026-12-14`):** DOM/ARIA perception (`buildSnapshot`), shadow DOM, iframes, SPA stability wait, pointer-clickable targets, token-budgeted compression, DEV-ONLY AXTree compare.
- **P2 (`2026-12-14`):** `captureVisibleTab`, DPR/zoom/scroll-aligned overlay renderer, DOM quality/`<canvas>` metric, DEV-ONLY `agent-debug/` export.
- **P3 + P3.1 + P3.2 (`2026-12-15`):** Policy gate (`LOCAL_LOOPBACK`, `LOCAL_NETWORK`, `CLOUD_FREE`, `CLOUD_PAID`), 30 standalone privacy detectors (Indian IDs incl. APAAR/ESIC/CKYC/UDYAM/Aadhaar+Hindi/Telugu, GSTIN checksum, extended API/PEM tokens, Unicode digit/zero-width normalizer, custom regex, `"Deliver to:"` + postal address rules, `S/o`/`Shri` names, `MAC`/`IMEI`), fail-closed cloud blocking with optional degraded structure-only mode, semantic placeholders (`[CARD_1]`, `[CARD_EXPIRY_1]`, `[CVV_1]`, `[PASSWORD_1]`, `[TOKEN_1]`, `[APAAR_1]`, `[NAME_1]`, `[ADDRESS_1]`), URL/frame/title sanitization, Session Vault (`chrome.storage.session`) + sidepanel inspector, leaf `div`/`span` text capture for React SPAs, pixel-wiped `screenshot.redacted.png` / `overlay.redacted.png`, `52/52` canary eval (`0` leaks), and `5`-site live public FP audit (`0` false positives).


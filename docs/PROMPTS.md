# Prompts for the coding agent

How to use:
- One phase at a time. Open a NEW chat/session per phase.
- First message of each phase: "Read docs/PROJECT_CONTEXT.md and
  docs/ARCHITECTURE.md first. We are on PHASE N only." then paste that
  phase's prompt below.
- Never paste API keys into any prompt.
- After the agent finishes: read docs/phases/PN-report.md, run `pnpm check`,
  do the human checks, run the review prompt (R) in a fresh AI chat, then
  commit, tag and push yourself.

---

## P0 Setup

```
Read docs/PROJECT_CONTEXT.md and docs/ARCHITECTURE.md. PHASE 0 ONLY.

Goal: a correct, empty skeleton. No features.
1. The git repo already exists (cloned from GitHub). Do NOT run git init.
   Extend .gitignore (node_modules, dist, .output, .env*, *.log,
   agent-debug/). Create AGENTS.md at the repo root: "Read
   docs/PROJECT_CONTEXT.md and docs/ARCHITECTURE.md before any task. Work on
   the named phase only." Do not commit, push or tag.
2. pnpm workspace with the packages in PROJECT_CONTEXT. Each folder gets
   package.json, tsconfig (extends one shared strict base), src/index.ts,
   README.md ("what is here / what is NOT here") and SPEC.md template
   (Purpose, Public API, Invariants, Errors, Acceptance tests).
3. Tooling: TypeScript strict, ESLint, Prettier, Vitest, and an automatic
   boundary check (dependency-cruiser or eslint boundaries) enforcing rule 5.
4. packages/extension: Manifest V3 Chrome extension using WXT (if WXT is
   unsuitable or unmaintained, use Vite multi-entry and tell me why).
   Entries: service worker, side panel ("Agent ready"), options page,
   offscreen page placeholder. Permissions: sidePanel, storage, scripting,
   activeTab, offscreen. No host permissions.
5. Root scripts: dev, build, test, lint, typecheck, check:boundaries, check
   (runs all).
6. docs/: keep the existing files; create DECISIONS.md and phases/.
7. One real unit test in core (a Zod schema) proving the runner works.
Do NOT implement any feature. Report exact versions installed and why.
Write docs/phases/P0-report.md including how I load the extension in Chrome.
```

Your check: `pnpm install`, `pnpm build`, `pnpm check`; load the built folder
at chrome://extensions (Developer mode > Load unpacked); open the side panel.

---

## P0B Risk checks (throwaway)

```
Read docs/PROJECT_CONTEXT.md. PHASE 0B. Work ONLY inside /spikes. Nothing
here may be imported by product code.
S1: a minimal extension that runs a small ONNX model (use a tiny public
    face/vision model) in an offscreen document, with WebGPU and a WASM
    fallback. Print: load time, one inference time, memory used, which
    backend ran.
S2: bundle onnxruntime-web files INSIDE the extension (no remote code, CSP
    allows wasm-unsafe-eval). Print package size and each large file.
Also write spikes/COLAB_OMNIPARSER.md: steps for a Google Colab notebook
(Python) that downloads OmniParser v2 weights, exports the icon detector to
ONNX, and tries the Florence-2 captioner in ONNX; list what worked/failed.
Write docs/phases/P0B-report.md with a results table and a recommendation
for where ML should run (service worker, offscreen, or side panel).
```

---

## P1 Eyes

```
Read docs/PROJECT_CONTEXT.md, docs/ARCHITECTURE.md, and the SPEC of every
package you touch. PHASE 1: page reading ONLY (no screenshots, no AI, no
privacy).

packages/perception-dom (pure functions, unit-tested with HTML fixtures):
- buildSnapshot(document) -> PageSnapshot: interactive and informative
  elements only (links, buttons, inputs, selects, textareas, ARIA roles,
  headings, key text) with role, accessible name (aria-label, labelledby,
  label[for], text, alt, title), state, value, visibility (style, size,
  occlusion at center), bbox, stable id (e12) + fingerprint.
- frames (all frames), open shadow DOM (closed roots via chrome.dom if
  available), hidden text removed, stability wait (DOM quiet window), SPA safe.
- compress to a token budget (tokens ~ chars/4), viewport-first, diff vs
  previous snapshot, hash.
packages/extension: inject the content script programmatically when I press
"Capture page" (chrome.scripting). Typed messages (Zod, request ids,
timeouts). Side panel shows: element count, estimated tokens, element list
(id, role, name), and a "Download snapshot.json" button.
DEV-ONLY (build flag so the permission is absent in normal builds): a
"Capture browser accessibility tree" button using chrome.debugger
Accessibility.getFullAXTree, saved as JSON so I can compare.
Fixtures: login form, multi-field form, iframe, shadow DOM, hidden text,
dynamic content.
Report with the human checks: capture Wikipedia, a login page, a long form,
GitHub, and compare against DevTools > Elements > Accessibility.
```

---

## P2 Screenshots and debug view

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 2 ONLY.
- background: capture the visible tab (chrome.tabs.captureVisibleTab).
  Handle devicePixelRatio and scroll offset so CSS-pixel bboxes align with
  screenshot pixels.
- overlay renderer: draw numbered boxes (element ids) over the screenshot,
  colored by source/interactive; export PNG.
- DEV-ONLY debug export via chrome.downloads into Downloads/agent-debug/
  <timestamp>/ with snapshot.json, screenshot.png, overlay.png, meta.json
  (url, viewport, DPR, timings).
- dom_quality metric: share of the visible area covered by DOM elements and
  count of <canvas>; flag "likely canvas page".
Unit-test the coordinate math. Report human checks: Wikipedia (boxes aligned),
Google Docs and Canva (flagged as canvas), a zoomed page (zoom 150%).
```

---

## P3 Shield (privacy, no AI)

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 3 ONLY. No LLM, no
images yet.
packages/core/privacy:
- Detector interface: detect(snapshot) -> Finding[]; each detector one file,
  one registry line.
- Detectors: structure rules (password, cc-number, one-time-code, email,
  tel, autocomplete tokens, field names/labels), regex: email, phone (incl.
  +91), card numbers with Luhn, Aadhaar (12 digits + Verhoeff), PAN.
- Redactor: typed deterministic placeholders ([EMAIL_1], [SECRET_2]),
  default-deny for input values in Strict, value_state empty|filled.
- Vault: placeholder->value in chrome.storage.session, wiped at task end,
  never logged.
- Fail closed: detector throws/timeouts -> downgrade to structure-only.
packages/core/policy: trust zones, privacy levels, the gate (pure, tested).
Side panel: "Before vs After" view of the same page plus the exact payload
that WOULD be sent.
fixtures/pii: pages seeded with unique fake PII canaries. Add
`pnpm eval:privacy` printing precision/recall per class and a leak count.
Acceptance: 0 canaries for rule-detectable classes appear in the sanitized
payload; fail-closed test passes.
```

---

## P4 Providers

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 4 ONLY.
packages/core/providers:
- ONE adapter for OpenAI-compatible /v1/chat/completions (fetch, called from
  the service worker only), JSON mode when supported.
- Provider is data: baseUrl, key (optional), model, capabilities, limits.
  Presets in a registry file (verify each URL in its docs before use):
  lmstudio http://localhost:1234/v1, ollama http://localhost:11434/v1,
  llamacpp http://localhost:8080/v1, vllm http://localhost:8000/v1, groq,
  openrouter, cerebras, gemini (OpenAI-compatible endpoint), nvidia nim.
- Trust zone derived from hostname per PROJECT_CONTEXT; LAN hosts untrusted
  unless the user marks trusted.
- Router: ordered preference, failover on 429/5xx/timeout/invalid output,
  backoff with jitter, circuit breaker, quota tracking from response headers.
- Cassette recorder/replayer and a tiny mock LLM server for tests.
Options page: add/edit provider, key stored locally (never synced, never
shown), "Test connection" (GET /models), "Test model" (3 prompts: valid JSON
action? uses given ids?), per-server CORS hint text for Ollama
(OLLAMA_ORIGINS set to my extension id) and LM Studio (enable CORS).
Optional host permissions requested at runtime for localhost only.
Tests: failover, circuit breaker, key never in traces.
```

---

## P5 Thinking only

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 5 ONLY. Do NOT act on
pages.
packages/core/agent: explicit state machine (XState v5 or a hand-written
reducer, you choose and justify), planner (one call), decider (one call per
step, ONE typed action), verifier stubs, JSON schema validation with repair
loop (max 2 retries), stuck detection (same hash x3), step/time budgets,
context compaction (last 3 steps full), prompts in agent/prompts/ as plain
files. Prompt-injection hygiene: page text inside delimited data blocks,
never instructions.
Side panel: goal box, step timeline showing the proposed action + reason +
exact sanitized payload, Stop button.
Tests with cassettes: invalid JSON, unknown element id, repeated action.
Report human checks on fixtures/login.
```

---

## P6 Hands

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 6 ONLY.
packages/actuator: synthetic strategy (click, type with framework-safe
events, select, press, scroll), highlight the target element, re-resolve
stale ids by fingerprint. Deterministic verifier (URL change, element
appear/vanish, value filled, error text). Secrets resolve ONLY here from the
vault. Risk gate + confirm dialog for payment/delete/send/submit-like
actions. Stop works instantly.
Playwright E2E with the extension loaded against fixtures/ and the mock LLM;
a NETWORK LEAK TEST: intercept all outbound requests and assert no canary
PII appears. Report: success table per fixture.
```

---

## P7 Toughening

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 7 ONLY.
Add: new-tab/popup following, cross-origin iframes, SPA waits, shadow DOM
actions, trusted-input strategy via chrome.debugger (behind a feature flag;
fallback chain synthetic -> trusted -> coordinate), per-site strategy
memory, structured JSON trace per step, a dev-only trace viewer page,
"replay this run". New fixtures for each difficulty plus a hidden
prompt-injection page. Report a pass-rate table.
```

---

## P8 Visual privacy pack

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 8 ONLY.
packages/perception-vision: face detector and OCR behind the Detector
interface; image redaction that OVERWRITES pixels on a canvas (never an
overlay); model manager in the extension (download only after consent, show
size/progress, SHA-256 verify, cache under extension origin, persist
storage, "Remove models"); one ML session at a time; ML in the offscreen
document. Evaluate face recall and OCR PII recall on a labeled set; add
image canaries to the leak test.
```

---

## P9 OmniParser (optional)

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 9 ONLY. Feature-flagged.
Use the ONNX exports proven in P0B/Colab. Pipeline: screenshot -> detector
-> captions -> elements with source="vision", merged to DOM by IoU>0.5;
unmatched ratio triggers canvas mode and the redacted-image fallback. Tier-2
download pack. Report latency and memory on my machine; if too heavy,
recommend and keep it optional.
```

---

## P10 Measure

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 10 ONLY.
/eval: tasks.yaml (goal, start url, success check), runner that executes N
repeats per task across configs: privacy OFF vs Balanced vs Strict, cloud
vs local model. Outputs CSV + markdown: success rate (mean and spread),
steps, tokens, latency, leak rate, privacy tax. Cassette mode for free reruns.
```

---

## P11 Polish and ship

```
Read docs/PROJECT_CONTEXT.md and the SPECs. PHASE 11 ONLY.
Design tokens (CSS variables), one typeface bundled locally, neutral palette
with one accent, light/dark, no decorative gradients or sparkles, keyboard
accessible. Minimal install permissions, optional host permissions at run
time, privacy policy text, store listing draft, README, demo script. Verify
no remote code and package size.
```

---

## R Review prompt (fresh AI chat, upload the files)

```
You are a strict code reviewer. I am not a programmer. Inputs: PROJECT_CONTEXT.md,
the package SPEC.md, the phase report, changed files, test output.
1) Table: each requirement in the phase -> implemented? file/line.
2) Which tests do not actually prove their claim? Why?
3) Privacy/security: raw data in payloads/logs/traces, key handling, fail-open.
4) Boundary violations (imports across packages, browser APIs in core).
5) Edge cases not handled. 6) Top 5 risks.
7) Exactly what I should click to verify with my own eyes.
Be blunt. Cite file:line. Do not rewrite code.
```

## B Bug-fix prompt

```
Bug: <what I did, what I expected, what happened, page/url>. Attach the trace
or debug export. Rules: first write a failing test or fixture that reproduces
it; show it failing; state the root cause; make the smallest fix; run the full
`pnpm check`; update the phase report. If it fails twice, stop and explain.
```

## F Add-a-feature prompt

```
Feature: <name>. Before coding: (1) which package owns it, (2) which existing
interface it plugs into, (3) the registry line to add, (4) the feature flag,
(5) files you will NOT touch. Show me, wait for my OK. Then implement with
tests. Acceptance: removal test (delete the folder, build still passes).
```


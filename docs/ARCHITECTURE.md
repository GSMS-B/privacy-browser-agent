# Engineering Blueprint v0.1
**Hybrid Privacy-Preserving Browser Agent (Team 11)**

Status: design draft. There is no code in this document on purpose.
- **[DECIDE]** = a decision you must make. I give a recommendation.
- **[SPIKE]** = a cheap experiment to run before committing to a design.
- Facts I verified in December 2026 are listed with sources in Appendix A. Everything else is engineering judgement; treat it as a hypothesis until a spike confirms it.

---

## 0. The whole design in one paragraph

A Manifest V3 extension. A **content script** in each tab is a dumb sensor and actuator: it takes a compact snapshot of the page and performs clicks and typing. A **service worker** is the orchestrator: it holds the agent loop state machine, the privacy **policy gate**, the secret vault and the LLM provider router. Heavy ML (face detection, OCR, OmniParser) runs in an **offscreen document** and is loaded only when needed. Every observation goes through one pipeline: snapshot -> detect sensitive data -> **policy gate** (which depends on where the data is going) -> transform -> LLM provider -> typed action -> actuate -> verify. Cloud, local-model and "direct" modes are the same pipeline with different policy settings, not different code paths.

---

## 1. Corrections to your mental model (read this first)

**1.1 OmniParser does not produce the DOM or accessibility tree.** There are two separate perception channels:
- **Structural channel:** the browser gives you the DOM (and ARIA info). Free, exact, fast. Your content script reads it.
- **Visual channel:** OmniParser takes a *screenshot* and returns detected elements (YOLO-style detector + Florence-2 icon captions + OCR). Slower, heavier, approximate.
They answer different questions. Structure tells you what the page says it contains. Vision tells you what is actually visible, including things with no structure (canvas, images, text inside images).

**1.2 Design it DOM-first, vision-on-demand.** If the heavy models run on every step, you pay latency, memory, download size and failure risk on every step. Most steps on most sites need only the DOM. Run vision only when (a) the viewport has images/video/canvas that may contain faces or text, (b) the DOM looks too poor to act on, or (c) the user asks for it. This one decision removes most of your download-size and latency fear.

**1.3 One pipeline with a policy gate, not two forks.** The graph you imagined (cloud path vs local path) should not be two code paths. Build one pipeline where a **policy gate** decides which transforms apply, based on the destination's trust zone (Section 4). Forked code paths double your bugs.

**1.4 Be careful what you claim to beat.** Multi-billion-dollar teams have paid models, large eval teams and months of tuning on capability. You will not out-engineer them on "can it do any complex task". You can honestly win on something they do not optimise: **measured privacy engineering**. Your claim should be: "a browser agent whose privacy is engineered, tested and measured, at an acceptable capability cost." The most valuable single number you can produce is the **privacy tax**: task success with the privacy pipeline on versus off, on the same tasks, with leak rates. That is an ablation study, and a panel respects it.

**1.5 Selenium and Playwright are test tools here, not product tools.** Your product runs inside the browser as an extension, so it uses extension APIs. Playwright is how you *test* it (load the extension, run it against fixture sites, intercept network traffic). Selenium adds nothing. For context: Browser Use and Stagehand are built on Playwright; Skyvern uses Playwright plus vision; Nanobrowser is an extension that uses the Chrome debugger API and content scripts; Comet and Atlas were Chromium forks.

**1.6 Python-first versus the extension reality.** The extension itself must be JavaScript/TypeScript; there is no way around it. Node.js is needed only as a *build tool* (bundler, tests), not as a backend, and there is no Express. Python stays valuable for: converting models to ONNX (Colab), the evaluation harness and metrics, a mock LLM server, dataset labelling, trace analysis. [DECIDE] Accept TypeScript for the extension. Recommendation: yes, with `strict` mode on, because the type checker will catch many bugs that an AI coding agent otherwise hides from you.

**1.7 "Works on every website and every browser" is not a requirement you can test.** Replace it with a support matrix and a benchmark (Section 13). Nanobrowser, a popular open-source extension agent, officially supports only Chrome and Edge. Start Chromium-first.

---

## 2. Requirements, non-goals, budgets

### Functional requirements
- FR1 Accept a natural-language goal and carry out a multi-step task in the current browser tab(s).
- FR2 Perceive the page (structure always, vision when needed).
- FR3 Detect and redact sensitive data before anything leaves the device when the destination is untrusted.
- FR4 Reason with a user-selected LLM provider (several cloud providers with failover, plus local servers).
- FR5 Act (click, type, select, scroll, navigate, switch tabs) and verify the result.
- FR6 Show the user what happened: step timeline and the exact payload sent to the provider.
- FR7 Ask the user to confirm before irreversible actions; allow stop at any time.

### Non-goals (write these in your report; they protect you)
Solving CAPTCHAs; payments; handling 2FA automatically; Firefox in the first version; mobile browsers; file-upload dialogs; long-term memory across tasks; being as capable as paid agents.

### Budgets (initial targets; calibrate after spikes)
| Budget | Target | Why |
|---|---|---|
| App code (without ML runtime) | as small as practical (Nanobrowser's whole listing is about 0.7 MB) | install trust |
| ML runtime (ONNX Runtime Web files) | measure in S2; likely the largest fixed package cost | Chrome Web Store forbids loading remote code, so the runtime must ship inside the package |
| Model weights | never in the package (except tiny ones); downloaded after consent | Section 11 |
| LLM input per step | typically under 2,000 tokens, hard cap about 3,500 | free-tier token-per-minute caps (Section 9) |
| Step latency (typical) | about 5-8 s end to end | calibrate in M2 |
| Browser-model memory | one model session at a time | WASM heap exhaustion was reported when loading three models sequentially in an extension |
| Leak rate for rule-detectable secrets | 0 in automated canary tests | Section 6 |

Do **not** promise success-rate numbers publicly until you have measured a baseline.

---

## 3. Runtime topology (Manifest V3)

```
+--------------+     +---------------------------+     +----------------+
| SIDE PANEL   |<--->| SERVICE WORKER            |<--->| OFFSCREEN DOC  |
| UI, step     |     | agent state machine       |     | ML runtime     |
| timeline,    |     | policy gate, vault        |     | (ORT, WebGPU   |
| payload view |     | provider router, keys     |     |  or WASM)      |
+--------------+     +-------------+-------------+     +----------------+
                                   |
                         typed messages (ids, timeouts)
                                   |
                     +-------------v-------------+
                     | CONTENT SCRIPT (per frame)|
                     | snapshot, act, highlight  |
                     | no keys, no network       |
                     +---------------------------+
```

Rules that follow from MV3 facts:
1. **The service worker can be stopped by the browser at any time.** Never keep run state only in memory. Persist the run (step index, vault, last snapshot hash) in `chrome.storage.session`/`local` after every step so a run can resume.
2. **Only the service worker touches the network and API keys.** Content scripts run in web-page context and are subject to page CORS; a real extension project had Ollama checks fail from a content script until it moved them to the background. Keys never go near a content script.
3. **Where ML runs:** a Hugging Face reference extension runs Transformers.js with WebGPU in the background worker, and Chrome's extensions team says service workers support WASM and WebGPU. But a stopped worker throws away a loaded model, and Chrome allows **only one offscreen document per extension**. Recommendation: host ML in the offscreen document (or the side panel while it is open) and treat the model as something you can reload. [SPIKE S1] Decide between worker, offscreen document and side panel with a measurement, not an opinion.
4. **Models cache under the extension's origin**, shared across all sites, which is what you want.
5. All messages are typed and validated (Zod) with request ids and timeouts. A message with no reply within the timeout is an error state, not a hang.

---

## 4. Core pipeline and the policy gate

```
goal
  |
  v
SNAPSHOT (DOM, always) --+-- vision needed? --yes--> SCREENSHOT -> VISION
  |                      |                              (OmniParser/face/OCR)
  +----------------------+--------------------------------+
                         v
                      MERGE  (match DOM and vision boxes)
                         v
                      DETECT (sensitive findings)
                         v
   destination trust zone --> POLICY GATE --> TRANSFORM (mask/blur/drop)
                         v
                  PROVIDER ROUTER --> LLM --> typed action (JSON)
                         v
                  RESOLVE (placeholders -> real values, local only)
                         v
                  ACTUATE --> VERIFY --> next step or done
```

### Trust zones (the key abstraction)
The policy depends on **where the data is going**, never on the provider's brand.

| Zone | Examples | Default policy |
|---|---|---|
| LOCAL_LOOPBACK | LM Studio or Ollama at localhost / 127.0.0.1 / ::1 | "Direct": skip detection-based redaction |
| LOCAL_NETWORK | a server elsewhere on your LAN, or a remote box | treat as untrusted unless the user explicitly marks it trusted |
| CLOUD_FREE | free tiers (Gemini's free tier says prompts may be used to improve products outside the EEA/UK/CH; "free" can mean you are the training data) | strict |
| CLOUD_PAID | paid API with no-training terms | standard |

How to decide the zone: parse the endpoint URL hostname. Only exact loopback hosts are LOCAL_LOOPBACK. A user typing a LAN address must not silently get "Direct" mode.

### Privacy levels
- **Strict:** values of all text inputs masked; only structure, labels and types sent; no images ever.
- **Balanced (default for cloud):** non-sensitive values pass; detected sensitive items masked; images only as the rare fallback, redacted.
- **Direct (default for LOCAL_LOOPBACK):** no detection-based redaction. **Keep secret references on** [DECIDE]: passwords and card numbers still go as `[SECRET_n]` even locally, because it costs nothing, keeps them out of local model logs, and means a password never appears in any prompt, trace or screenshot. The user can switch it off.

### Data contracts (define these before any module; they are the interfaces)
```
PageSnapshot  { url, title, frames[], elements[], viewport, hash }
Element       { id, frameId, role, tag, label, text, value?, state,
                bbox, visible, interactive, source: "dom" | "vision" }
Finding       { target: elementId | bbox, class, confidence, detector }
SanitizedObs  { goal, url, elements[] (placeholders applied), notes }
Action        { type, target?, text?, secretRef?, key?, url?, reason }
ActionResult  { ok, error?, effects: { urlChanged, domChanged, ... } }
StepRecord    { step, snapshotHash, payloadSent, model, latencyMs,
                action, result, verdict }
```
Every object crossing a module boundary is validated against a Zod schema. If it does not validate it is rejected loudly. This one habit prevents the "silent drift" you hit in earlier projects.

---

## 5. Perception subsystem

### 5.1 Structural perception (content script)
- Walk the DOM, keep **interactive and informative** elements only (links, buttons, inputs, selects, textareas, elements with interactive ARIA roles, headings and key text), with label, role, state, visibility and bounding box.
- **Frames:** inject into all frames; cross-origin iframes need host permission per origin and are separate snapshots merged by the orchestrator.
- **Shadow DOM:** open roots can be walked; Chrome extensions have an API to reach closed shadow roots too (verify on your Chrome version).
- **Visibility:** check computed style, size and occlusion (e.g. what is actually at the element's centre point) so the model is not offered elements the user cannot see.
- **Stable IDs:** assign per-snapshot short ids (`e12`) plus a **fingerprint** (tag, role, label, position in parent). When an id goes stale between snapshot and action, re-resolve by fingerprint instead of failing.
- **Wait for stability** before snapshotting: DOM quiet for a short window and no pending navigation. Single-page apps change the DOM without a page load, so "page loaded" is the wrong signal.
- **Compression to the token budget:** viewport first, then near-viewport; truncate long text; collapse repeated list items; send **diffs** (changed elements only) after the first snapshot. Measure real token counts on 20 real pages. [SPIKE S3]
- **Remove hidden text** (display:none, visually hidden, zero-size) from what the model sees. Hidden text is a prompt-injection channel.

### 5.2 Visual perception (on demand)
Triggers: images, video or canvas in the viewport; DOM/vision mismatch (below); user toggle. Components and where each fits:
- **Face detector** (MediaPipe-class; check which model variants the web package currently ships; BlazeFace short-range misses small faces). Output: boxes.
- **OCR** (Tesseract.js-class) for text inside images. Output: text with boxes, then the regex layer.
- **OmniParser** (YOLO detector + Florence-2 + OCR) for "what interactive things are visible" on pages where the DOM is poor. Heaviest component. [SPIKE S4]

### 5.3 Merge
Match vision boxes to DOM elements by bounding-box overlap (IoU above about 0.5). Vision boxes with no DOM match become `source: "vision"` elements. A high fraction of unmatched vision elements is the **canvas-page signal** that triggers the image fallback.

---

## 6. Privacy subsystem

### Detection layers (each catches what others miss)
1. **Structure rules (exact):** input types and autocomplete tokens (password, cc-number, one-time-code, email, tel), field names and labels.
2. **Patterns:** email, phone, card numbers (with the **Luhn checksum** to cut false positives), government-ID formats you choose to support.
3. **Faces** from the visual channel.
4. **OCR text** from images through the same patterns.
5. Optional later: a small name/entity model.

Interface: `detect(snapshot, images?) -> Finding[]`. Each detector is a separate module with its own tests; the redactor never knows which detector found something.

### Default-deny for typed values
In Strict mode, mask every `<input>` value and send only `value_state: empty | filled`. The agent still needs to verify "did my typing land", which `filled` and a length bucket allow, without leaking content.

### Placeholders and the vault
- Typed placeholders (`[EMAIL_1]`, `[SECRET_2]`) that are **deterministic within a run**, so the model can reason "field A and field B hold the same value" without seeing it.
- The vault (placeholder -> real value) lives only in session storage and is wiped when the task ends. It is never logged and never sent.
- Real secrets are resolved **only inside the actuator**, at the last moment.
- Placeholders must be opaque: no partial values, no hints beyond type.

### Fail closed
If a detector crashes or times out, the pipeline must **not** send unredacted data. It downgrades to structure-only (roles and labels) or stops and tells the user. A privacy feature that fails open is worse than none.

### How you prove it works
- **Canary test:** seed fixture pages with unique fake PII strings. Run the agent through Playwright with **network interception** and assert that no canary appears in any outbound request body. This tests the real leak path, not your own code's opinion of itself.
- **Labelled set:** hand-label pages and images; report precision and recall **per class**.
- Metric: `leak rate = leaked canaries / total canaries` (target 0 for rule-detectable classes; measured and reported for faces and image text).

---

## 7. Agent loop (perceive, decide, act, reflect)

```
IDLE -> PLANNING -> OBSERVING -> DECIDING -> [CONFIRMING] -> ACTING -> VERIFYING
                        ^                                                |
                        +------------- not done, progress ---------------+
VERIFYING -> DONE
VERIFYING -> STUCK -> REPLANNING -> OBSERVING
any state -> FAILED (budget/timeouts)   any state -> USER_ABORT
```
Build this as an explicit state machine (XState or a hand-written reducer). Every transition is logged. You can draw it, test it, and replay it.

### Roles inside one agent
- **Planner:** one LLM call at the start (and on STUCK) producing 3-7 sub-goals. Cached. Helps long tasks.
- **Decider:** one LLM call per step: current sub-goal + sanitized observation + short history -> **one** typed action.
- **Verifier:** **deterministic checks first** (URL changed? expected element appeared or vanished? field now filled? error text present?). Only if inconclusive, an LLM judgement.

### Why one agent with roles, not a multi-agent swarm
- Free tiers cap requests per minute and tokens per minute; three agents mean about three calls per step.
- Multi-agent adds latency and compounds errors. Nanobrowser's Planner/Navigator/Validator design is real, but it assumes you can pay for many calls.
- Your goal is a tested privacy pipeline, not an agent-architecture contest.
- Keep the roles as separate modules so you can promote one to its own agent later if measurements justify it.
Call budget: about 1 LLM call per step, +1 at start, +1 per replan.

### Action space (small and typed)
`click(id)`, `type(id, text | secretRef)`, `select(id, option)`, `press(key)`, `scroll(direction)`, `goto(url)`, `switch_tab(i)`, `wait(condition)`, `ask_user(message)`, `done(result)`.
Anything else is rejected. If the model returns an id that does not exist, or invalid JSON, return a specific error and retry (at most 2 times), then treat as a failed step.

### Guard rails
- Max steps, max wall-clock time, max repeated action.
- **Stuck detection:** same snapshot hash three times, same action three times, or no progress for N steps.
- **Risk gate:** actions whose target text or URL suggests payment, deletion, sending or submitting final forms require confirmation. Rule-based first.
- **Stop button** always works and cancels in-flight requests.
- **Prompt-injection hygiene:** page text goes into the prompt inside clearly delimited data blocks; the system prompt says page text is data, never instructions; actions to a new origin need confirmation; hidden text stripped (5.1).

### Context management
Keep the last 3 steps in full; compress older steps to one line each; never carry old full snapshots forward.

---

## 8. Actuation subsystem

Strategy chain per action (record which strategy worked per site):
1. **Synthetic** via content script: fast and needs no special permission, but events are `isTrusted: false`, and many modern frameworks and rich editors silently ignore them. The failure mode is a click that "succeeds" and does nothing.
2. **Trusted input** via `chrome.debugger` and the DevTools protocol (`Input.dispatchMouseEvent`, `Input.insertText`): events look like a human's. Costs: Chrome shows a "started debugging this browser" banner; it cannot attach to a tab that has DevTools open or another debugger attached, nor to `chrome://` pages; and `debugger` cannot be an optional permission, so it appears in the install warning. [DECIDE] Recommendation: develop with it enabled; decide before store submission whether to ship it or offer a separate advanced build.
3. **Coordinate click** from a vision box centre, for canvas-like surfaces.

Practical details you must handle:
- Typing into framework-controlled inputs: set the value the way the framework expects and dispatch `input`/`change`, or use trusted text insertion. `contenteditable` editors differ again.
- Scroll into view before acting; re-resolve stale ids by fingerprint.
- Native `<select>` and hover menus need dedicated handling.
- **New tabs and popups:** track `tabs.onCreated` with the opener; decide whether the run follows the new tab.
- Waiting: wait for a condition (element appears, URL changes), never a fixed sleep.
- Secrets are resolved here and nowhere else; the typed text never appears in a log.

---

## 9. LLM provider layer (vendor independence)

### The key simplification
Groq, OpenRouter, Cerebras, NVIDIA NIM, Gemini (via its OpenAI-compatible endpoint; verify), LM Studio and Ollama all speak an **OpenAI-compatible `/v1/chat/completions`** API. Write **one adapter** for that, and a provider is just data: base URL, key, model, capabilities and limits.

```
interface LLMProvider {
  id, baseUrl, trustZone,
  capabilities { jsonMode, toolCalls, vision, maxContext },
  limits { rpm, rpd, tpm, tpd },          // from the registry, refreshed from response headers
  chat(request): Promise<Response>
}
```

### Router behaviour
- Ordered preference list per purpose (plan, decide, verify).
- Health and quota tracking: Groq returns rate-limit headers on every response (note its `remaining-requests` header is per day and `remaining-tokens` per minute); OpenRouter reports through a key-info endpoint instead.
- Failover on 429, 5xx, timeout or invalid output; exponential backoff with jitter; circuit breaker that parks a failing provider for a while.
- **Registry as a config file, not code.** Free models rotate and get retired; changing a model should be a one-line edit.
- **Eval-gated:** a model joins the allowed list only after it passes your small capability test (valid JSON action rate on fixture observations).

### Free-tier reality (October 2026 sources; limits change, verify before you rely on them)
- Groq: about 30 requests/min; roughly 1,000 requests/day, 8K tokens/min and 200K tokens/day *per model* on current free models; limits apply per organisation, not per key.
- OpenRouter `:free`: 20 requests/min and **50 requests/day**; the jump to 1,000/day needs a $10 top-up. With no credit card, plan for 50/day.
- Gemini: Google no longer publishes per-model free limits; free-tier prompts may be used to improve products. Treat as CLOUD_FREE.
- Consequence: a 10-step task at 2,000 tokens/step is about 20K tokens. One free model's daily token cap is exhausted after only a few such runs. You cannot run a real evaluation suite on one free cloud model. See the dev loop below.

### Dev loop that survives free tiers
1. **Local model** (LM Studio, OpenAI-compatible server) for everyday development. On a 4 GB GPU / 16 GB RAM machine, plan on about 4B-class models; speed is limited, so keep observations compact. Test the "Test model" button (below) before trusting any local model.
2. **Record and replay ("cassettes"):** record real LLM responses for a scenario once, then replay them in unit and integration tests with no network and no quota.
3. **Cloud providers** only for demos and the final evaluation runs, spread across providers.

### Local models
- LM Studio: enable CORS in the server settings; default base URL `http://localhost:1234/v1`. Ollama: start it with `OLLAMA_ORIGINS` set to your extension's origin; lock it to your extension ID (`chrome-extension://<id>`), not `*`, because `*` lets any website call the local model.
- Calls come from the service worker. Request `http://localhost/*` and `http://127.0.0.1/*` as **optional host permissions** only when the user enables local mode. Chrome's treatment of local-network requests has been changing; test on your Chrome version. [SPIKE S5]
- Add a **Test model** button: calls the endpoint, lists models, and runs a 3-prompt mini-eval (valid JSON action? uses given ids?). Show the result. Small local models often fail structured output; surface that early.
- Local small models need **compact mode**: shorter observation, fewer elements, stricter output format.
- In local Direct mode, skip OmniParser/face/OCR by default (DOM-only), as you planned.
- Possible later provider: browser built-in AI (verify availability and extension access).

### Keys
Stored in extension local storage, not synced; only the service worker reads them; never in content scripts, never in traces.

---

## 10. Product and UI design

**Surfaces:** (1) **side panel** is the main UI: goal box, step timeline, stop button, "what was sent" inspector; (2) an **options page** for providers, privacy level and model packs; (3) a minimal on-page highlight of the element being acted on. Skip a popup unless you need a toolbar shortcut.

**Trust UX is your differentiator:** a mode badge on every run ("Cloud - protected", "Local - direct"); per step, a drawer showing the exact payload sent (with placeholders visible); confirm dialogs for risky actions; a clear permission request for each site.

**Look and feel (avoid the generic "AI" look):**
- One typeface: system UI font stack, or a single bundled variable font subset (e.g. Inter) loaded locally.
- A neutral palette plus **one** accent. Define design tokens as CSS variables (colour, spacing on an 8 px grid, radius, type scale). Light and dark via `prefers-color-scheme`.
- No gradients, glows, sparkles or emoji as decoration. Small icon set (e.g. Lucide, tree-shaken). Minimal motion. Keyboard accessible; check contrast.
- Keep the UI bundle small: Preact or Svelte rather than a heavy stack; the extension is judged on trust and speed.

---

## 11. Distribution and model delivery

### Staged capability ("model packs")
| Tier | Contents | How delivered |
|---|---|---|
| 0 | DOM perception, rule + regex redaction, provider router, agent loop | in the package; works the moment it is installed |
| 1 "Visual privacy pack" | face detector, OCR | small enough to bundle, or optional download |
| 2 "Screen understanding pack" | OmniParser models (hundreds of MB) | **opt-in download after explicit consent** with the size shown |

So the store listing never advertises hundreds of megabytes, and a user who never enables Tier 2 never downloads it. Download UX: show size, progress and a cancel button; verify a pinned hash (SHA-256) per file; store under the extension origin; request persistent storage; provide "Remove models".

### Chrome Web Store rules you must respect
- **No remotely hosted code.** JavaScript and WebAssembly must be inside the package. So the ONNX Runtime JS and WASM files ship in the package (set the extension CSP to allow `wasm-unsafe-eval`; this is allowed in store extensions).
- Remote **data** is allowed as long as it contains no logic. Model weights are data in spirit, but Chrome's extensions team has said they had not examined `.onnx` files with this policy in mind (an ONNX file contains the model graph) and would not promise acceptance. Mitigation ladder: (1) host weights as plain data, hash-pinned, disclosed in the listing and privacy policy; (2) if reviewers object, bundle the small tiers and keep Tier 2 as a documented manual side-load for the demo; (3) never put anything resembling logic in downloaded files. [SPIKE S6] Submit an unlisted draft early to see real review feedback.
- **Minimal permissions.** Install-time: `activeTab`, `scripting`, `storage`, `sidePanel`, `offscreen`. Ask for site access at run time with `optional_host_permissions` and `chrome.permissions.request`; inject content scripts programmatically instead of declaring `<all_urls>` content scripts. Broad host permissions slow review and scare users.
- A clear **privacy policy** and honest data-handling disclosures (you send sanitised page data to third-party LLM providers the user selects). Single, clear purpose in the listing.
- No `eval`, no remote script tags, no interpreters for remote commands.

### Firefox
Later. It differs (no offscreen API, different sidebar API, newer WebGPU). Keep the core package free of browser-specific calls so a thin adapter can be added.

---

## 12. Tooling decisions

| Area | Choice | Alternatives and why not (for now) |
|---|---|---|
| Language | TypeScript (strict) | plain JS: no type safety against AI-written bugs |
| Extension build | WXT or Vite + an extension plugin (verify maintenance before committing) | hand-rolled webpack: slower to set up |
| Core logic | pure TypeScript package with **no browser APIs** | mixing logic into extension files: untestable |
| State machine | XState v5 or a hand-written reducer | an agent framework: see below |
| Validation | Zod schemas for every boundary | trust-me JSON: silent failures |
| Unit tests | Vitest | |
| E2E tests | **Playwright** with the extension loaded, serving your own fixture sites, intercepting network | Selenium: weaker extension and network control |
| LLM calls | plain `fetch` + one OpenAI-compatible adapter | vendor SDKs: lock-in |
| ML runtime | ONNX Runtime Web (+ Transformers.js where it saves time) | WebLLM only if you later run an LLM in-browser |
| Eval / tooling | Python (Colab) | |
| Logs | structured JSON trace per step | console.log: cannot be replayed |

### Agent SDKs (LangChain / LangGraph / Google ADK / OpenAI Agents SDK): do not adopt one for the core loop
- Your loop must run in a service worker with tight bundle and lifecycle limits; Python-first SDKs cannot run in an extension at all and would force a backend, which breaks your "everything sensitive stays local" design.
- The loop you need is small (a few hundred lines). It is also **the thing you are graded on**. An SDK hides exactly the parts you must understand and be able to defend.
- Vendor independence comes from your provider interface (Section 9), not from a framework. Check any SDK's current JS/TS status before changing this decision.
- You may still *study* these frameworks and Nanobrowser's open-source code to learn patterns.

---

## 13. Reliability engineering (so you are never debugging blind)

### Test pyramid
1. **Unit tests** on pure functions: Luhn, regex detectors, snapshot compression, diffing, placeholder allocation, router failover, state machine transitions.
2. **Contract tests**: every Zod schema; every message type.
3. **Component tests** on small fixture HTML pages (snapshot of a login form is exactly what you expect).
4. **E2E tests** with Playwright and the extension loaded, using a **mock LLM** that returns scripted actions, so you test your code, not the model.
5. **Canary leak tests** (Section 6) on every privacy-relevant change.
6. **Eval suite** with real LLMs: N tasks, repeated runs, report mean success and spread. Run rarely (quota), compare across commits.

### Fixture sites you build yourself (10-15 small pages; this is your most valuable asset)
login form; multi-step form; select and radio groups; dynamic content that loads late; modal and cookie banner; iframe; shadow DOM; link opening a new tab; single-page-app navigation without reload; infinite scroll; hover menu; contenteditable editor; canvas page; image with a face and an ID-card-like image; a page seeded with canary PII; a page with **hidden prompt-injection text**. Plus 2-3 real public sites as smoke tests.

Your "join a webinar" attempt: that task usually involves login, a redirect, a new tab, a "open in app" prompt and browser permission prompts for camera/microphone. That is a **hard-tier** scenario, not a baseline test. Put it in a "stretch" list and decompose it into fixtures that each isolate one difficulty.

### Hard cases checklist (each needs a fixture or an explicit non-goal)
iframes (cross-origin), shadow DOM, new tabs/popups, cookie banners, SPA timing, dynamic ids, hover menus, native selects, file dialogs (non-goal), drag and drop, infinite scroll, canvas apps, CAPTCHA/2FA (non-goal), `chrome://` pages and the Web Store (extensions cannot script them), PDF viewer, rate limits, invalid model JSON, hallucinated element ids, stale elements.

### Observability
Per step, record: snapshot hash, sanitised payload, model and provider, latency, tokens, action, result, verdict. Export a run as one trace file. A dev-only trace viewer plus a "replay this run" command turns "it failed" into "step 7 failed because the click was synthetic".

### Working with an AI coding agent without losing control
1. **Spec before code.** Each module has a `SPEC.md`: purpose, public interface, invariants, error cases, acceptance tests. Give the agent the spec plus only the relevant files.
2. **Tests first.** You write or review the failing test; the agent's job is to make it pass. **The agent may not edit tests to make them pass** (keep tests in a path you review, or diff-check them).
3. **One module per change.** Small commits you can read. You read **every diff** in the privacy, actuator, loop and provider modules; skim the rest.
4. **Reproduce before fixing.** A bug starts as a failing test or a failing trace, never as "it doesn't work".
5. **"Fixed" means evidence:** tests green, fixture scenario passes, trace attached. Not the agent's sentence.
6. Pin dependency versions. Keep a `DECISIONS.md` (one paragraph per decision: context, choice, alternatives, consequences).
7. When something breaks twice, stop and write the missing test or spec; do not ask for a third patch.

---

## 14. Repository structure (module = folder = checkpoint)

```
repo/
  docs/        blueprint.md, adr/ (decisions), specs/ (one per module)
  packages/
    core/                 pure TypeScript, no browser APIs
      contracts/          Zod schemas and types
      policy/             trust zones, privacy levels, gate
      privacy/            detectors/, redactor/, vault/
      agent/              machine/, planner/, decider/, verifier/, prompts/
      providers/          openai-compatible adapter, router, registry
      snapshot/           compression, diff, merge
    perception-dom/       content-script snapshotter
    perception-vision/    ORT wrappers: omniparser/, face/, ocr/
    actuator/             synthetic, trusted(CDP), coordinate strategies
    extension/            background, offscreen, sidepanel, options
  fixtures/    local test sites
  eval/        task suites, runners, reports (Python/TS)
  tests/       e2e (Playwright)
```
Dependency rule: `core` depends on nothing in the browser; other packages depend on `core` through interfaces; no cycles. Because each package is independently runnable and tested, you can demo any finished one at a review without the others being ready.

---

## 15. Milestones with exit criteria (each ends in a git tag and a demo script)

**M0 Design and spikes.** Spikes, each with a pass/fail line:
- S1 ML runtime location: run a small ONNX model in the offscreen document with WebGPU and a WASM fallback; measure load time, latency, memory.
- S2 Package under MV3: bundle the ONNX runtime and run it with no remote code; measure package size.
- S3 DOM snapshots of 20 real pages: token counts after compression.
- S4 OmniParser in the browser: can the YOLO detector and Florence-2 be exported to ONNX and run? Latency and memory on your machine. **Decision gate:** if too heavy, OmniParser stays an optional Tier 2 feature.
- S5 Provider router with three providers plus LM Studio; valid-JSON rates; local-network request behaviour in your Chrome.
- S6 Trusted vs synthetic click on three tricky sites; unlisted store submission feedback.
Exit: all spikes recorded; open decisions closed; specs written for M1 modules.

**M1 Foundation and privacy pipeline (suits the first review).** Extension skeleton, DOM snapshot, detectors, redactor, vault, policy gate, "what was sent" inspector, fixtures, canary leak test. No LLM needed: show the original page, the sanitised payload, and the metrics (precision/recall per class, leak rate).

**M2 Agent loop MVP (suits the second review).** Provider router, state machine, decider and verifier, actuator, confirm gate, cloud mode and local Direct mode. Metrics: success on the fixture suite; the first **privacy tax** measurement (with vs without the pipeline).

**M3 Visual pack and hardening (final).** Face/OCR/OmniParser tiers, canvas fallback, trace viewer, latency and memory profiling, UI polish, store submission, final evaluation report with the ablation and a failure analysis.

Rules: every milestone is frozen as a tag (`m1-review1`, ...) so an earlier checkpoint can always be demoed even when you are far ahead; features behind flags; one demo script per tag; one metrics table per tag.

---

## 16. Risk register (pre-mortem)

| # | Risk | Early signal | Mitigation |
|---|---|---|---|
| R1 | OmniParser too heavy or slow in-browser | S4 numbers | DOM-first; Tier 2 optional; YOLO-only mode |
| R2 | Service worker is stopped mid-run | runs vanish | persist state after every step; resumable steps |
| R3 | Store review objects to model downloads | S6 feedback | bundle small tiers; manual side-load for demo |
| R4 | Free-tier limits and model churn | 429s, retired models | router, registry, cassettes, local model |
| R5 | Redaction misses (false negatives) | canary test fails | default-deny, layers, fail closed, measure |
| R6 | Synthetic events ignored | click "succeeds", nothing happens | verifier + trusted-input fallback |
| R7 | Scope creep ("any site, any browser") | support list keeps growing | support matrix, non-goals list |
| R8 | AI-agent regressions and false "fixed" | same bug returns | tests first, diffs, traces |
| R9 | Prompt injection | injection fixture succeeds | delimiters, allowlist, origin confirms, hidden-text strip |
| R10 | Team integration / language skills | modules disagree; TypeScript struggles | contracts first; owners per package |
| R11 | Local network permissions change | local calls blocked | S5; fall back to documented setup |

---

## 17. Decisions to make now, and questions to ask yourself

**Decisions**
1. TypeScript for the extension (Section 1.6). Recommended: yes, strict.
2. Single agent with roles (Section 7). Recommended: yes.
3. No agent SDK in the core loop (Section 12). Recommended: yes.
4. Chromium-first (Chrome and Edge); Firefox later. Recommended: yes.
5. `debugger` permission: develop with it; decide before submission. Open.
6. Direct (local) mode keeps secret references on. Recommended: yes.
7. OmniParser: core or optional? Decide after S4. Recommended: optional.
8. Your public claim: "measured privacy engineering with a quantified privacy tax", not "beats Comet".

**Questions that will sharpen your thinking**
- What exactly is your definition of "task success", and who will judge it?
- Which 5 tasks must work in the live demo, on which sites, and what is plan B if a site changes?
- If the privacy pipeline lowers success by, say, 15 points, is that acceptable, and how will you explain it?
- What is the worst leak you can imagine, and which test would have caught it?
- Which module would hurt most if it were wrong, and have you read its code line by line?
- What will you cut first if time runs short?
- What does the panel see at review 1 that proves progress without an LLM?

---

## Appendix A: Verified facts and sources (December 2026)

- Running Transformers.js in an MV3 extension, with the model engine in the background worker, side panel UI and content script: huggingface.co/blog/transformersjs-chrome-extension
- Chrome extensions DevRel: model sizes around 500 MB are reasonable; service workers support WASM and WebGPU; an offscreen document may also work: chromium-extensions Google Group thread "WASM OOM when downloading 500MB AI models in extension" (January 2026)
- WASM heap exhaustion when loading several models in sequence in one runtime (same thread)
- One offscreen document per extension; service worker suspension discards loaded models: dev.to post "Why I moved my Transformers.js pipeline out of the chrome MV3 service worker and into an Offscreen Document"
- Chrome Web Store Manifest V3 policy: logic must be inside the package; external resources must not contain logic: developer.chrome.com/docs/webstore/program-policies/mv3-requirements
- DevRel on remotely fetched `.onnx` files ("might be ok", no promise): chromium-extensions thread "Are we allowed to remotely fetch .onnx format files?" (May 2025)
- `wasm-unsafe-eval` is allowed in store extensions: chromium-extensions thread "Load wasm module using manifest V3"
- Ollama needs `OLLAMA_ORIGINS` for extensions; LM Studio needs CORS enabled; OpenAI-compatible base URLs; content-script CORS failure fixed by routing through the background: Ollama Sidekick store listing, xpaper and Offlyn Apply repositories
- Nanobrowser: planner/navigator/validator extension, background executor, `chrome.debugger` plus scripting, 726 KiB, Chrome and Edge only: github.com/nanobrowser/nanobrowser, its Chrome Web Store listing
- `chrome.debugger` gives trusted input (`isTrusted: true`), shows a debugging banner, conflicts with DevTools, cannot be an optional permission; synthetic events are ignored by many frameworks: README of the espai project, the jev-for-chrome source, chromium-dev thread "emitting isTrusted=true events"
- Free LLM tiers (October 2026): dev.to "Free LLM API Tiers in October 2026"; OpenRouter's free-LLM comparison; free-llm repositories (limits change often; verify)

## Appendix B: What to read first
1. Nanobrowser's repository (architecture of an open-source extension agent).
2. The Hugging Face Transformers.js Chrome-extension guide.
3. Chrome's MV3 remote-hosted-code page.
4. The OmniParser paper and README (arXiv 2408.00203).

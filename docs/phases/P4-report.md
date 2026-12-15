# Phase 4 Report: Providers (OpenAI-Compatible Adapter, Router & Local Encrypted Keys)

## What was built

Phase 4 adds the LLM provider layer, failover router, cassette testing, encrypted local key storage, localhost optional permission flow, and the **Options** configuration page — with zero Phase 5 agent loop or Phase 6 actuation code yet.

1. **Single OpenAI-Compatible Provider Layer (`packages/core/src/providers/`):**
   - **Verified Presets Registry (`presets.ts`):** Pure configuration registry (no separate SDKs) for `lmstudio` (`http://localhost:1234/v1`), `ollama` (`http://localhost:11434/v1`), `llamacpp` (`http://localhost:8080/v1`), `vllm` (`http://localhost:8000/v1`), `groq` (`https://api.groq.com/openai/v1`), `openrouter` (`https://openrouter.ai/api/v1`), `cerebras` (`https://api.cerebras.ai/v1`), `gemini` (`https://generativelanguage.googleapis.com/v1beta/openai`), `nvidia_nim` (`https://integrate.api.nvidia.com/v1`), and `custom`.
   - **Hostname-Based Trust Zone Resolution (`presets.ts`):** Resolves `LOCAL_LOOPBACK` -> `direct`, `LOCAL_NETWORK` -> `strict` unless explicitly marked `trustedLan` (`balanced`), `CLOUD_FREE` -> `strict`, and `CLOUD_PAID` -> `balanced`.
   - **Single Fetch Adapter (`openai-adapter.ts`):** Calls `GET /models` and `POST /chat/completions` (supporting `response_format: { type: 'json_object' }` when enabled by provider capabilities), parses Groq/standard `x-ratelimit-*` and `retry-after` quota headers, falls back to `reasoning_content` / `reasoning` when reasoning models leave `content` empty, extracts the final structured JSON action cleanly across plain JSON, markdown fences, `<think>...</think>` blocks, and brief surrounding prose, and scrubs any API key / `Bearer` token via `scrubProviderSecrets`. Does not send `x-stainless-*` headers that break browser CORS preflights.
   - **Failover Router & Circuit Breaker (`router.ts`):** Routes across enabled providers in priority order (`0`, `1`, ...). Fails over automatically on `429`, `5xx`, network errors, timeouts, or non-JSON responses when JSON mode is required. Applies exponential backoff with jitter and opens a per-provider circuit breaker after consecutive failures until cooldown completes (`closed -> open -> half_open -> closed`). Guarantees API keys never appear in `traces` or error strings.
   - **Cassette Recorder/Replayer & 3-Prompt Eval (`cassette.ts`, `model-eval.ts`):** Records key-free HTTP request/response cassettes for deterministic offline replay tests (`CassetteReplayer`) and runs a 3-prompt capability test (`Click valid button ID`, `Type into Search box`, `Finish completed task`) with `maxTokens: 1024` and `60s` per-prompt timeout (accommodating local 4B reasoning models) checking JSON validity and grounding to provided element IDs (`e1`, `e2`, `e3`).
   - **Typed Contracts (`contracts/providers.ts`, `contracts/messages.ts`):** Zod schemas for provider configs, sanitized `PublicProviderConfig` (strips `apiKey`), traces, quotas, model eval results, cassettes, and runtime messages (`LIST_PROVIDERS`, `SAVE_PROVIDER`, `DELETE_PROVIDER`, `TEST_PROVIDER_CONNECTION`, `TEST_PROVIDER_MODEL`).

2. **Extension Service Worker, Encrypted Key Store & Options UI (`packages/extension/`):**
   - **Encrypted Local Store (`src/lib/provider-store.ts`):** Stores provider configs in `chrome.storage.local` (never `chrome.storage.sync`) and encrypts API keys using Web Crypto `AES-GCM` (256-bit) with a non-extractable `CryptoKey` stored in IndexedDB (`privacy_agent_keystore_v1`). Plaintext keys are decrypted **only inside the background service worker** at the moment a network call runs, and are never returned to Options UI or side panel.
   - **Localhost-Only Optional Permissions (`wxt.config.ts`):** Keeps `optional_host_permissions` restricted strictly to `["http://localhost/*", "http://127.0.0.1/*", "http://[::1]/*"]` (absent from mandatory permissions) and requests them at runtime from the Options page.
   - **Background Handlers (`src/entrypoints/background.ts`):** Handles all 5 typed provider messages in the service worker with `scrubProviderSecrets` error scrubbing.
   - **Options Page (`src/entrypoints/options/{index.html,main.ts}`):** Add/edit/reorder/delete providers, live Trust Zone & Privacy Level preview, **Paid tier** and **Trust this LAN host** toggles, encrypted key input (never re-displayed), dynamic per-server CORS commands showing your live Extension ID (`OLLAMA_ORIGINS=chrome-extension://<id>`, LM Studio CORS toggle, vLLM `--allowed-origins`), **Request localhost permission** button, **Test connection** (`GET /models` with live search filter, `30/page` pagination, `Show all` toggle, and clickable model chips), and **Test model (3 prompts)** scorecard table with output preview on failure.
   - **Side Panel Shortcut (`src/entrypoints/sidepanel/{index.html,main.ts}`):** Updated status badge to `Providers v4` / `Providers v4 (Dev Debug)` and added a **Providers** button opening the Options page directly.

3. **Tiny Local Mock HTTP LLM Server (`eval/mock-llm-server.mjs`):**
   - Zero-dependency Node HTTP OpenAI-compatible mock server (`GET /v1/models`, `POST /v1/chat/completions`, `x-ratelimit-*` headers, Chrome extension CORS headers) for both automated `--self-test` verification and manual extension testing on `http://127.0.0.1:8787/v1`.

## Files changed / created

- `packages/core/SPEC.md`, `packages/core/src/index.ts`, `packages/core/src/contracts/{providers.ts,messages.ts}`
- `packages/core/src/providers/{presets.ts,openai-adapter.ts,cassette.ts,router.ts,model-eval.ts,providers.test.ts}`
- `packages/extension/SPEC.md`, `packages/extension/wxt.config.ts`
- `packages/extension/src/lib/{provider-store.ts,provider-store.test.ts}`
- `packages/extension/src/entrypoints/{background.ts,options/index.html,options/main.ts,sidepanel/index.html,sidepanel/main.ts}`
- `eval/mock-llm-server.mjs`
- `docs/phases/P4-report.md`

(Zero new npm dependencies were added.)

## How to run automated checks

```powershell
pnpm format
pnpm check
pnpm --filter @privacy-agent/extension build:dev
pnpm eval:privacy
node eval/mock-llm-server.mjs --self-test
```

## Latest verified test output

- `pnpm typecheck`: passed across all 5 packages (`actuator`, `core`, `perception-dom`, `perception-vision`, `extension`).
- `pnpm lint`: ESLint + Prettier passed with 0 errors.
- `pnpm check:boundaries`: `depcruise packages --config .dependency-cruiser.cjs` passed (`144 modules, 351 dependencies cruised`, `0` violations).
- `pnpm test` (`vitest run`): **16/16 test files passed, 80/80 tests passed**, including:
  - `packages/core/src/providers/providers.test.ts` (8 tests: preset registry, trust-zone/LAN resolution, quota header parsing, multi-failure failover with jittered backoff & key scrubbing, circuit breaker `closed -> open -> half_open -> closed` recovery, 3-prompt eval + key-free cassette record/replay, `<think>`/prose JSON extraction + `max_tokens >= 1024`, `reasoning_content` fallback picking final conclusion JSON).
  - `packages/extension/src/lib/provider-store.test.ts` (1 test: local encrypted storage round-trip, never reads/writes `chrome.storage.sync`, ciphertext contains zero plaintext secret, `listPublic()` omits `apiKey`, update preserves or rotates key).
- `pnpm build` & `pnpm --filter @privacy-agent/extension build:dev`: built `.output/chrome-mv3` and `.output/chrome-mv3-devdebugger`. Inspected manifests confirm `"optional_host_permissions": ["http://localhost/*", "http://127.0.0.1/*", "http://[::1]/*"]` and no broad `host_permissions`.
- `pnpm eval:privacy`: `52/52` PII canaries caught, `0` leaks, fail-closed check `PASS`.
- `node eval/mock-llm-server.mjs --self-test`: live local HTTP server test passed (`models=2, eval=3/3, replay=3/3, cassetteKeyLeak=false`).

## Human checks (step-by-step in Chrome)

1. **Load/reload the extension (`Providers v4`):**
   - Go to `chrome://extensions` -> click Reload on **Privacy Browser Agent** (or load `packages/extension/.output/chrome-mv3-devdebugger`).
   - Open the Side Panel: top-right badge now says **`Providers v4`** (or **`Providers v4 (Dev Debug)`**) next to a **`Providers`** button.
2. **Test Google Gemini with your real API key:**
   - Click **`Providers`** in the side panel (opens Extension Options).
   - Ensure Preset is **Google Gemini (OpenAI-compatible)** (`https://generativelanguage.googleapis.com/v1beta/openai`, model `gemini-2.5-flash`).
   - Notice the Trust Zone preview box automatically reads `CLOUD_FREE -> STRICT`.
   - Paste your Gemini API key into **API Key** and click **Save Provider**.
   - Confirm in the Configured Providers list: badge says **`Key: Encrypted locally`**, and your key is never displayed back anywhere.
   - Click **Test connection**: confirms `Connected ...` and lists Gemini models from `GET /models`.
   - Click **Test model (3 prompts)**: verifies `Passed: 3/3 | Valid JSON: 3/3 | Valid IDs: 3/3` in the scorecard table.
3. **Verify encryption at rest (`chrome.storage.local`):**
   - Right-click inside the Options page -> **Inspect** -> Console tab -> run:
     `chrome.storage.local.get(null, console.log)`
   - Expand `privacy_agent_providers_v1`: your saved provider has `encryptedKey: { v: 1, iv: "...", ct: "..." }` (random base64 ciphertext) and **no plaintext API key**.
   - Also run `chrome.storage.sync.get(null, console.log)` -> must be `{}` (nothing synced).
4. **Verify Localhost optional permission & CORS hints (using Mock LLM Server or Ollama/LM Studio):**
   - Click **Request localhost permission** in the top-right of Options -> Chrome prompts *only* for `localhost`, `127.0.0.1`, `[::1]`. Approve -> badge turns green (`Localhost permission: Granted`).
   - In a terminal, start the local mock server:
     `node eval/mock-llm-server.mjs` (listens at `http://127.0.0.1:8787/v1`).
   - Add a **Custom** provider in Options with Base URL `http://127.0.0.1:8787/v1`, Model `mock-agent-4b`, leave API key blank, save, and click **Test connection** + **Test model (3 prompts)** (`3/3` pass!).
   - Also switch Preset dropdown to **Ollama (Local)** and **LM Studio (Local)** to confirm the hint box shows your live Extension ID command (`OLLAMA_ORIGINS=chrome-extension://<your-id>`) and LM Studio `Enable CORS = ON` reminder.

- **Live Chrome verification results (2026-12-15):**
  - **Google Gemini (`models/gemini-3.5-flash-lite`):** `GET /models` connected in `503 ms` (`70` models listed); `3/3` eval passed (`860 ms` avg latency); DevTools verified `chrome.storage.local` holds only `{ v: 1, iv, ct }` ciphertext and `chrome.storage.sync` is `{}`.
  - **Local Mock HTTP LLM Server (`http://127.0.0.1:8787/v1`, `mock-agent-4b`):** `3/3` eval passed (`4 ms` avg latency).
  - **Groq Cloud (`openai/gpt-oss-120b`):** `GET /models` connected in `771 ms` (`11` models); `3/3` eval passed (`649 ms` avg latency).
  - **OpenRouter (`meta/muse-ember-1.1:free`):** `GET /models` connected in `1503 ms` (`435` models across 15 pages); `3/3` eval passed (`3025 ms` avg latency).

## Known gaps / Deferred to Phase 5+

- Live LLM calls from the **Side Panel agent loop** (planning, deciding, verifying, displaying live token/quota counters per step) are Phase 5 (`P5 Thinking only`).
- Cloud providers that do not return `Access-Control-Allow-Origin: chrome-extension://<id>` CORS headers (Gemini returns it on preflight; others vary) remain cleanly inside the service worker; any runtime host permission expansion for third-party cloud domains would be a separate user-consented addition if ever needed.

# SPEC: @privacy-agent/core

## Purpose

Pure TypeScript domain logic and Zod boundary schemas shared across all packages, completely isolated from browser and extension APIs.

## Public API

### Phase 0

- `PackageHealthSchema`, `PackageHealth`, `parsePackageHealth(input)`

### Phase 1 (Contracts & Snapshot)

- **Contracts (Zod schemas + inferred TS types + `parse*` validators):**
  - `BBoxSchema`, `BBox`
  - `ElementStateSchema`, `ElementState`
  - `ElementSchema`, `Element` (`id`, `frameId`, `role`, `tag`, `name`, `label?`, `text?`, `value?`, `placeholder?`, `state`, `bbox`, `visible`, `interactive`, `fingerprint`, `source`)
  - `FrameInfoSchema`, `FrameInfo`
  - `ViewportSchema`, `Viewport`
  - `PageSnapshotSchema`, `PageSnapshot`
  - `SnapshotDiffSchema`, `SnapshotDiff`
  - Typed extension messages with `requestId` & `timestamp`: `CapturePageRequestSchema`, `CapturePageResponseSchema`, `CaptureAxTreeRequestSchema`, `CaptureAxTreeResponseSchema`
- **Snapshot utilities (pure):**
  - `estimateTokens(textOrSnapshot): number` (`Math.ceil(chars / 4)`)
  - `formatSnapshotForPrompt(snapshot): string`: Compact line-oriented representation used to budget and feed observations to LLMs without wasting tokens on internal metadata (`bbox`, `fingerprint`, etc.).
  - `estimatePromptTokens(snapshot): number`: Token estimate of `formatSnapshotForPrompt(snapshot)`.
  - `hashSnapshot(snapshot): string` (deterministic pure-JS hash over elements + url)
  - `compressSnapshot(snapshot, options?): PageSnapshot` (viewport-first prioritization — interactive controls ahead of links — + compact prompt token budget enforcement)
  - `diffSnapshots(previous, current): SnapshotDiff` (added, changed, removed element ids)

### Phase 2 (Screenshots, Coordinate Math, & DOM Quality)

- **Contracts:** `DomQualitySchema` (`visibleAreaCoverage`, `canvasCount`, `canvasAreaCoverage`, `likelyCanvasPage`, `reason?`), `ViewportSchema.devicePixelRatio?`, `PageSnapshotSchema.domQuality?`, `CaptureTimingsSchema`, `CapturePageResponseSchema.screenshotDataUrl?` / `timings?`.
- **Coordinate math (`src/snapshot/coordinates.ts`):**
  - `viewportBboxToPageBbox(bbox, viewport)` & `pageBboxToViewportBbox(pageBbox, viewport)`
  - `computeScreenshotScale(viewport, screenshot, devicePixelRatio?)`
  - `cssBboxToScreenshotBbox(bbox, transform, isPageAbsolute?)`: converts CSS-pixel bounding boxes (accounting for `devicePixelRatio`, zoom scaling, and scroll offset) into clipped physical screenshot-pixel bounding boxes (or `null` if offscreen).
- **DOM quality (`src/snapshot/dom-quality.ts`):**
  - `computeDomQuality({ viewport, elements, canvasBboxes }): DomQuality`: grid-samples visible DOM area share, canvas area share, `<canvas>` count, and sets `likelyCanvasPage`.

### Phase 3 & 3.1 (Shield: Privacy Detection, Redaction, Hardening & Policy Gate)

- **Contracts (`src/contracts/privacy.ts` + `snapshot.ts` + `messages.ts`):**
  - `ElementSchema` adds optional `inputType`, `autocomplete`, and `fieldName` metadata from DOM controls.
  - `PiiClassSchema` (`EMAIL | PHONE | CARD | CARD_EXPIRY | CVV | PASSWORD | TOKEN | NAME | ADDRESS | AADHAAR | AADHAAR_VID | APAAR | PAN | OTP | UPI | IFSC | VEHICLE | DL | VOTER_ID | PASSPORT | BANK_ACCOUNT | GSTIN | TAN | DOB | IPV4 | ABHA | UAN | PRAN | ESIC | CKYC | UDYAM | DEVICE_ID | SSN | CUSTOM | FIELD_VALUE | SECRET`), `CustomPatternRuleSchema`, `FindingSchema` (unique by `(elementId, field, class, start, end)` — never stores raw PII), `TrustZoneSchema` (`LOCAL_LOOPBACK | LOCAL_NETWORK | CLOUD_FREE | CLOUD_PAID`), `PrivacyLevelSchema`, `PolicyPreviewInputSchema` (`allowDegradedMode?`, `customPatterns?`), `PolicyDecisionSchema`, `SanitizedElementSchema` (`valueState?: 'empty' | 'filled'`), `SanitizedObsSchema` (`blocked?`, `blockReason?`), `FindingsSummarySchema` (reports unique masked value count), `CapturePageResponseSchema` (`blocked?`, `blockReason?`, `findings?`), `GetVaultRequest/Response`, and `ClearVaultRequest/Response`.
- **Privacy (`src/privacy/`):**
  - `PrivacyDetector` interface (`detect(snapshot): Finding[] | Promise<Finding[]>`) scanning one canonical field per element after 1-to-1 length-preserving Unicode normalization (`normalizeForDetection`), with one file + one registry line per detector (`30` total): `structure`, `email`, `phone` (incl. `+91`, `0`-mobile, STD landlines), `card` (Luhn + plausible prefix + near-miss fallback), `aadhaar` (Verhoeff + Hindi/Telugu cues + near-miss fallback), `aadhaar-vid` (context-only), `apaar` (12-digit Academic Bank ID, context-only, non-zero), `pan` (strict holder char or PAN context), `gstin` (state + mod-36 checksum), `udyam`, `tan`, `upi`, `ifsc`, `bank-account` (context/IFSC-only), `vehicle` (36 State/UT codes incl. `TG`/`UA` + `DL 3C` + `BH`), `driving-license`, `voter-id` (EPIC + legacy slash), `passport`, `dob` (English + Hindi cues), `tokens` (PEM keys, JWT, OpenAI/Anthropic/OpenRouter/Groq/HF/Nvidia/GitHub/AWS/Slack/Stripe + key assignments), `ipv4`, `device-id` (MAC + context IMEI), `abha` (`14`-digit + `@abdm`/`@sbx`), `uan`, `pran`, `esic`, `ckyc`, `ssn`, `person-name` (`S/o`, `D/o`, `W/o`, `Shri`/`Smt`), `custom`.
  - `sanitizeUrl(url, book?)` & `sanitizeTitle(title, findings, book)`: strips query values & fragments (keeps query keys), masks long IDs/emails/tokens in path segments, collapses `file://` to `file://<redacted>/<filename>`, and runs text detectors on `title`.
  - `runDetectorsFailClosed(snapshot, options?)`: catches detector throws/timeouts; for `CLOUD_*` and untrusted zones blocks outbound send (`blocked: true`) by default, allowing structure-only degradation only when `allowDegradedMode: true` (preserving `role`, `interactive`, `state`, `valueState`).
  - `redactSnapshot(...)`: deduplicates `Finding`s, uses `[PASSWORD_n]`, `[CVV_n]`, `[CARD_EXPIRY_n]`, `[TOKEN_n]`, `[NAME_n]`, `[ADDRESS_n]` for specific field semantics (`[VALUE_n]` reserved for generic unlabelled inputs; `[SECRET_n]` for generic security PINs/answers), resets counters per task/vault clear, and formats exact `SanitizedObs` + `promptText`.
- **Policy (`src/policy/`):**
  - `classifyTrustZone(endpointUrl, options?)` & `evaluatePolicyGate(input)` deciding zone by endpoint hostname (`LOCAL_LOOPBACK` only for `localhost` / `127.0.0.1` / `::1`; LAN untrusted unless user-marked trusted) with Direct mode setting `keepSecretRefs` (`true` default = Secrets only, `false` = Off).

### Phase 3.2 (Redacted Screenshots)

- `computeRedactedScreenshotRects(snapshot, policyDecision, findings, transform)`: maps sensitive DOM element bounding boxes (password fields always; all filled inputs and finding targets in Strict) into clipped physical screenshot-pixel rectangles.

### Phase 4 (Providers & Router)

- **Contracts (`src/contracts/providers.ts` + `messages.ts`):**
  - `ProviderPresetIdSchema` (`lmstudio | ollama | llamacpp | vllm | groq | openrouter | cerebras | gemini | nvidia_nim | custom`), `ProviderCapabilitiesSchema`, `ProviderLimitsSchema`, `QuotaSnapshotSchema`, `ProviderConfigSchema`, `PublicProviderConfigSchema` (redacted key view with `hasKey`, never contains `apiKey`), `ProviderChatRequestSchema`, `ProviderChatResponseSchema`, `ModelEvalResultSchema`, `ProviderCassetteSchema`, plus typed extension messages (`ListProviders`, `SaveProvider`, `DeleteProvider`, `TestProviderConnection`, `TestProviderModel`).
- **Presets & Adapter (`src/providers/`):**
  - `PROVIDER_PRESETS`: Verified OpenAI-compatible registry (`lmstudio` `http://localhost:1234/v1`, `ollama` `http://localhost:11434/v1`, `llamacpp` `http://localhost:8080/v1`, `vllm` `http://localhost:8000/v1`, `groq` `https://api.groq.com/openai/v1`, `openrouter` `https://openrouter.ai/api/v1`, `cerebras` `https://api.cerebras.ai/v1`, `gemini` `https://generativelanguage.googleapis.com/v1beta/openai`, `nvidia_nim` `https://integrate.api.nvidia.com/v1`).
  - `OpenAICompatibleAdapter`: Single adapter calling `GET /models` and `POST /chat/completions` (`response_format: { type: 'json_object' }` when supported), parses `x-ratelimit-*` / `retry-after` quota headers, scrubs any secret keys from errors/traces, and derives Trust Zone strictly from endpoint hostname (`LOCAL_NETWORK` untrusted unless explicitly `trustedLan: true`).
  - `ProviderRouter` + `CircuitBreaker`: Ordered failover across enabled providers on `429`, `5xx`, network error, timeout, or invalid JSON output; exponential backoff with jitter; cooldown circuit breaker; key-free scrubbed trace log.
  - `CassetteRecorder` / `CassetteReplayer` / `createCassetteFetch` (strictly strips `Authorization` & secret keys before saving) + `runProviderModelEval` (`3`-prompt JSON action & element ID capability test).

## Invariants

- Zero imports of browser/DOM packages (`wxt`, `webextension-polyfill`, DOM types) or workspace packages outside `core`.
- Zero references to browser globals (`window`, `document`, `chrome`, `browser`, `navigator`, `localStorage`, `sessionStorage`).
- All objects crossing module boundaries are validated with Zod schemas.
- `compressSnapshot` always preserves viewport-visible interactive elements ahead of offscreen elements and never exceeds the configured token budget when elements can be dropped.

## Errors

- Zod parsers throw `ZodError` on malformed inputs.
- `compressSnapshot` throws `RangeError` if `tokenBudget <= 0`.

## Acceptance tests

- Unit tests validate `PageSnapshotSchema`, `ElementSchema`, and message schemas (valid + invalid payloads).
- Unit tests verify `estimateTokens`, `hashSnapshot` determinism, `compressSnapshot` viewport-first truncation under tight token budgets, and `diffSnapshots` detecting added/changed/removed elements.
- Unit tests verify each privacy detector (`structure`, `email`, `phone`, `card`+Luhn, `aadhaar`+Verhoeff, `pan`, `upi`, `ifsc`, `vehicle`, `driving-license`, `voter-id`), fail-closed downgrade on throw/timeout, deterministic placeholders, Strict input masking (`valueState`), and `classifyTrustZone` / `evaluatePolicyGate` rules.
- Unit tests verify OpenAI-compatible adapter (`/models`, `/chat/completions`, JSON mode, quota headers, Trust Zone LAN handling), router failover (`429`/`5xx`/timeout/invalid JSON + jittered backoff), circuit breaker trip & half-open recovery, cassette record/replay, `3`-prompt model eval, and zero API key leaks in traces/errors.

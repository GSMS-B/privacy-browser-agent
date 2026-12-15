# Phase 3 Report: Shield (Privacy & Policy Gate, No LLM)

## What was built
Phase 3 implements the destination-gated local privacy detection, redaction, fail-closed pipeline, session secret vault, canary fixtures, and Chrome side-panel **Before vs After** + **Exact Payload** preview:

1. **`packages/core` (contracts, policy gate, privacy detectors, fail-closed redactor):**
   - `src/contracts/{snapshot,privacy,messages}.ts`: Added `ElementSchema.{inputType, autocomplete, fieldName}`, `PiiClassSchema`, `FindingSchema` (offsets/class/detector only — never stores raw PII), `TrustZoneSchema`, `PrivacyLevelSchema`, `PolicyDecisionSchema`, `SanitizedObsSchema`, `FindingsSummarySchema`, and `ClearVaultRequest`/`Response` schemas.
   - `src/policy/{trust-zone,gate}.ts`: Derives trust zones strictly from endpoint hostname (`LOCAL_LOOPBACK` only for `localhost`, `127.0.0.1`, `::1`; `LOCAL_NETWORK` untrusted/Strict unless user-trusted; `CLOUD_FREE` Strict; `CLOUD_PAID` Balanced) and keeps secret references ON by default even in `direct` mode.
   - `src/privacy/detectors/` & `src/privacy/registry.ts`: Standalone detector interface (`detect(snapshot) -> Finding[]`) with one file + one registry line per detector (11 total): `structure` (`password`, `cc-number`, `one-time-code`, `email`, `tel`, `autocomplete`, sensitive field names/labels incl. passport, bank account, DOB), `email`, `phone` (incl. `+91` and international formats), `card` (Luhn-verified), `aadhaar` (12 digits + Verhoeff-verified starting `[2-9]`), `pan`, `upi` (Indian VPA handles), `ifsc`, `vehicle` (Indian RTO / BH plates), `driving-license` (Indian DL), and `voter-id` (Indian EPIC).
   - `src/privacy/{pipeline,redactor}.ts`: Per-detector timeout/error isolation failing closed to structure-only (`downgradedToStructureOnly: true`, clearing all text/values/free labels while preserving roles and `valueState`); deterministic placeholders (`[EMAIL_1]`, `[CARD_1]`, `[SECRET_1]`, etc.); Strict default-deny on all input values with `valueState: 'empty' | 'filled'`; fingerprint sanitization so PII never leaks inside element fingerprints.

2. **`packages/perception-dom`:**
   - `src/build-snapshot.ts`: Extracts `inputType`, `autocomplete`, and `fieldName` attributes on form controls so structure-rule detection runs purely in `@privacy-agent/core`.

3. **`packages/extension` (session Vault, background privacy gate, side-panel Before/After view):**
   - `src/lib/vault.ts`: Session-only `SessionVault` backed by `chrome.storage.session` storing `placeholder -> realValue` mappings, never logging values, and cleared on `CLEAR_VAULT` (or task end).
   - `src/entrypoints/background.ts`: Runs `sanitizeSnapshotWithGate` on every `CAPTURE_PAGE`, saves placeholders to `chrome.storage.session`, and handles `CLEAR_VAULT`.
   - `src/entrypoints/sidepanel/{index.html,main.ts}`: Added **Shield v3** destination policy preset dropdown, **Simulate detector failure (fail closed)** checkbox, **Clear vault** button, **"Before vs After"** element comparison (with "Show only redacted/changed" filter), and **Exact Payload** tab displaying the exact `promptText` + `SanitizedObs` JSON that would be sent (zero network calls in Phase 3).

4. **`fixtures/pii/` & `eval/`:**
   - Added 4 seeded canary HTML fixtures (`kyc-indian.html`, `checkout-payment.html`, `profile-mixed.html`, `indian-gov-ids.html`) covering every rule-detectable class plus invalid Luhn/Verhoeff/date/plate decoys.
   - Added `eval/privacy.ts`, `eval/run-privacy.mjs`, and root `pnpm eval:privacy` reporting per-class precision/recall, canary leak count (`0`), and fail-closed verification (zero new npm dependencies added).

## Files changed / created
- `packages/core/SPEC.md`, `packages/core/src/index.ts`, `packages/core/src/contracts/{snapshot.ts,privacy.ts,messages.ts}`, `packages/core/src/policy/{trust-zone.ts,gate.ts,policy.test.ts}`, `packages/core/src/privacy/{types.ts,registry.ts,pipeline.ts,redactor.ts,privacy.test.ts}`, `packages/core/src/privacy/detectors/{utils.ts,structure.ts,email.ts,phone.ts,card.ts,aadhaar.ts,pan.ts,upi.ts,ifsc.ts,vehicle.ts,driving-license.ts,voter-id.ts}`
- `packages/perception-dom/SPEC.md`, `packages/perception-dom/src/{build-snapshot.ts,snapshot.test.ts}`
- `packages/extension/SPEC.md`, `packages/extension/src/lib/{vault.ts,vault.test.ts}`, `packages/extension/src/entrypoints/background.ts`, `packages/extension/src/entrypoints/sidepanel/{index.html,main.ts}`
- `fixtures/pii/{kyc-indian.html,checkout-payment.html,profile-mixed.html,indian-gov-ids.html}`, `eval/{privacy.ts,run-privacy.mjs}`, `package.json`, `eslint.config.mjs`, `docs/phases/P3-report.md`

## How to run
1. Run all TypeScript, ESLint, Prettier, module boundary, Vitest, and production build checks:
   ```powershell
   pnpm check
   ```
2. Run the automated PII canary & fail-closed evaluation:
   ```powershell
   pnpm eval:privacy
   ```
3. Build the dev-debug extension (optional if using `.output/chrome-mv3-devdebugger`):
   ```powershell
   pnpm --filter @privacy-agent/extension build:dev
   ```

## Step-by-step human checks (how to verify by eye)
1. **Reload extension:** Open `chrome://extensions`, find **Privacy Browser Agent** (or Dev Debug), click **Reload**. *(Optional for local HTML files: click **Details** -> toggle ON **"Allow access to file URLs"** so Chrome lets the extension read local `.html` fixtures.)*
2. **Test canary KYC page (`Before vs After`):**
   - Open `c:\Users\memor\Videos\Privacy Browser\fixtures\pii\kyc-indian.html` in Chrome (or any real signup/login page with typed values).
   - Open the side panel (`Shield v3`), leave **Cloud Free -> Strict** selected, and click **Capture page**.
   - On **Before vs After**, verify raw values on the left (email, `+91` phone, Aadhaar `2345 6789 0124`, PAN `ABCDE1234F`, OTP, password) appear on the right as `[EMAIL_1]`, `[PHONE_1]`, `[AADHAAR_1]`, `[PAN_1]`, `[OTP_1]`, `[SECRET_1]` with green `REDACTED` badges.
3. **Check `Exact Payload`:**
   - Click the **Exact Payload** tab and verify **none** of your typed secrets or canary values appear in `promptText` or `SanitizedObs JSON`—only `[PLACEHOLDER]` tags and `value_state=filled`.
4. **Check Policy Gate switches:**
   - Change **Destination Trust Zone & Policy Preview** to **Localhost -> Direct**: see non-secret fields pass while passwords still stay masked (`[SECRET_1]`).
   - Change to **Untrusted LAN (192.168.1.50) -> Forced Strict**: verify it enforces Strict mode.
   - Tick **Simulate detector failure (fail closed)**: see the amber **FAIL-CLOSED DOWNGRADE** banner and confirm **Exact Payload** drops all text/values to structure-only (`value_state=filled|empty`).
5. **Check Session Vault wipe:** Click **Clear vault** and confirm the status reports all vault entries removed from `chrome.storage.session`.

## Test output (`pnpm check` + `pnpm eval:privacy`)
```text
typecheck: all 5 workspace packages passed (tsc --noEmit / wxt prepare)
lint:      eslint . && prettier --check . -> All matched files use Prettier code style!
boundaries: depcruise packages -> ✔ no dependency violations found (107 modules, 194 dependencies cruised)
test:      vitest run -> Test Files 11 passed (11), Tests 52 passed (52)
build:     .output/chrome-mv3 -> 339.78 kB
build:dev: .output/chrome-mv3-devdebugger -> 341.43 kB

=== Phase 3 Privacy Evaluation (fixtures/pii) ===
Class     | TP | FP | FN | Precision | Recall
----------+----+----+----+-----------+-------
EMAIL     |  3 |  0 |  0 |    100.0% | 100.0%
PHONE     |  3 |  0 |  0 |    100.0% | 100.0%
CARD      |  2 |  0 |  0 |    100.0% | 100.0%
AADHAAR   |  2 |  0 |  0 |    100.0% | 100.0%
PAN       |  2 |  0 |  0 |    100.0% | 100.0%
OTP       |  1 |  0 |  0 |    100.0% | 100.0%
UPI       |  1 |  0 |  0 |    100.0% | 100.0%
IFSC      |  1 |  0 |  0 |    100.0% | 100.0%
VEHICLE   |  1 |  0 |  0 |    100.0% | 100.0%
DL        |  1 |  0 |  0 |    100.0% | 100.0%
VOTER_ID  |  1 |  0 |  0 |    100.0% | 100.0%
PASSPORT  |  1 |  0 |  0 |    100.0% | 100.0%
SECRET    |  2 |  0 |  0 |    100.0% | 100.0%
------------------------------------------------
Total canaries checked : 21
Leak count             : 0
Fail-closed test       : PASS
```

## Known gaps
- Verified in Chrome by user on Instagram login (`Strict`, `Localhost -> Direct`, and `Fail-Closed`), `kyc-indian.html`, `checkout-payment.html`, and `profile-mixed.html`. Re-check on `indian-gov-ids.html` (and reload for newly added `UPI`/`IFSC`/`VEHICLE`/`DL`/`VOTER_ID`/`PASSPORT` detectors) awaits user click.
- Image/face/OCR visual redaction is deferred to Phase 8 (Visual privacy pack), and full Playwright outbound-network interception tests are deferred to Phase 10 (`Evaluation`).


# PROJECT CONTEXT (read first, every task)

## What we are building
A Chrome Manifest V3 extension: a hybrid privacy-preserving browser agent.
The user gives a goal. The extension perceives the page (DOM + accessibility
semantics always; screenshot + vision models only when needed), detects and
masks sensitive data locally, sends ONLY the sanitized observation to an LLM
(cloud or local), receives ONE typed action, executes it locally, verifies the
result, and repeats.

Contribution: automatic local redaction + policy-gated hybrid reasoning, with
measured privacy (leak rate, precision/recall, and the "privacy tax" = task
success with the privacy pipeline on vs off).

## Who I am
Not an experienced programmer. I verify by running the extension and reading
your reports. Use plain language. Small steps. Evidence, not claims.

## RULES (non-negotiable)
1. Build ONLY the phase I name. No future-phase code, no extra features.
2. Before coding: update the package SPEC.md, then show a plan in <=10 lines.
3. Tests first for pure logic. NEVER edit/delete a test to make it pass; if a
   test seems wrong, stop and explain.
4. TypeScript strict. Every object crossing a module boundary is validated by
   a Zod schema from packages/core/contracts.
5. Modularity: packages import each other only via index.ts. core uses no
   browser APIs. New detectors/providers/actions = one file + one registry
   line. Run `pnpm check:boundaries`.
6. Secrets: no keys in code, logs, traces, commits. .env.local is gitignored.
7. Privacy: fail closed. If a detector fails, never send unredacted data.
8. Never say "fixed/working" without evidence: show command output AND how I
   can verify by eye.
9. End every phase by writing docs/phases/PN-report.md: what was built, files
   changed, how to run, step-by-step human checks, test output, known gaps.
10. If something fails twice: stop, state the root cause, add a failing test
    that reproduces it, then fix minimally.
11. Ask before adding any dependency (size, maintenance, license).
12. Small functions, comments explain WHY, no dead code.
13. Git: do NOT commit, push, merge, tag, reset or force anything. I do that
    myself. Never run destructive commands (rm -rf, git reset --hard, force
    push) and never touch files outside this repository.

## Runtime topology (MV3)

    +-----------+    +-----------------------+    +--------------+
    | SIDE PANEL|<-->| SERVICE WORKER        |<-->| OFFSCREEN DOC|
    | UI        |    | agent state machine   |    | ML runtime   |
    +-----------+    | policy gate, vault,   |    | (later)      |
                     | provider router, keys |    +--------------+
                     +-----------+-----------+
                                 | typed messages (request id, timeout)
                     +-----------v-----------+
                     | CONTENT SCRIPT/frame  |
                     | snapshot + act only   |
                     | no keys, no network   |
                     +-----------------------+

The service worker can be killed anytime: persist run state after every step.
Only the service worker uses the network and API keys.

## Pipeline (one pipeline; the policy decides what is applied)

    goal -> SNAPSHOT -> (vision if needed) -> MERGE -> DETECT
         -> POLICY GATE (destination trust zone) -> TRANSFORM
         -> PROVIDER ROUTER -> LLM -> typed action
         -> RESOLVE secrets locally -> ACT -> VERIFY -> loop

## Trust zones (decided from the endpoint hostname, never the provider name)
- LOCAL_LOOPBACK: localhost / 127.0.0.1 / ::1 (LM Studio, Ollama, llama.cpp
  server, vLLM). Default level: Direct (no detection-based redaction; secret
  references stay ON).
- LOCAL_NETWORK: any other host. Treated as untrusted unless the user trusts it.
- CLOUD_FREE: free tiers (may train on prompts). Strict.
- CLOUD_PAID: Balanced.
Privacy levels: Strict (all input values masked), Balanced, Direct.

## Agent loop

    IDLE -> PLANNING -> OBSERVING -> DECIDING -> [CONFIRMING] -> ACTING
         -> VERIFYING -> DONE | (progress) OBSERVING | STUCK -> REPLANNING
    any state -> FAILED (budget) | USER_ABORT

One agent, three roles (planner, decider, verifier). About 1 LLM call per
step. The verifier uses deterministic checks first.
Actions: click, type (text | secretRef), select, press, scroll, goto,
switch_tab, wait, ask_user, done. Anything else is rejected.

## Contracts (packages/core/contracts)
PageSnapshot, Element, Finding, SanitizedObs, Action, ActionResult,
StepRecord, ProviderConfig, message types. Define them first, change rarely.

## Folder map
    docs/                     context, architecture, progress, phase reports
    packages/core/            pure logic (contracts, policy, privacy, agent,
                              providers, snapshot) - NO browser APIs
    packages/perception-dom/  reads the page (content script code)
    packages/perception-vision/  face, ocr, omniparser (later phases)
    packages/actuator/        click/type strategies
    packages/extension/       background, sidepanel, options, offscreen
    fixtures/                 our own test websites
    eval/                     task lists, runners, reports
    tests/e2e/                Playwright tests
    spikes/                   throwaway experiments, never imported

## Non-goals
CAPTCHA, payments, auto-2FA, Firefox (for now), mobile, file dialogs,
long-term memory, matching paid agents' capability.

## Budgets
LLM input per step ~2,000 tokens (hard cap ~3,500). One ML model session at
a time. Models never in the package except tiny ones; downloaded after
consent. Chrome Web Store forbids remote CODE: the ONNX runtime and WASM files
ship inside the package.


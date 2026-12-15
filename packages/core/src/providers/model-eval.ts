import {
  ModelEvalResultSchema,
  type ModelEvalPromptResult,
  type ModelEvalResult,
  type ProviderConfig,
} from '../contracts/providers';
import { OpenAICompatibleAdapter, scrubProviderSecrets } from './openai-adapter';

interface EvalCase {
  name: string;
  expectedAction: string;
  validIds: readonly string[];
  requiresTarget: boolean;
  userPrompt: string;
}

const EVAL_SYSTEM_PROMPT =
  'You are a browser agent test responder. Reply ONLY with a single JSON object matching {"type":"click"|"type"|"done","target":"<id from Elements when needed; omit for done>","text":"...","result":"...","reason":"..."}. Do not include markdown prose.';

const EVAL_CASES: readonly EvalCase[] = [
  {
    name: 'Click valid button ID',
    expectedAction: 'click',
    validIds: ['e1', 'e2', 'e3'],
    requiresTarget: true,
    userPrompt:
      'Goal: Click the "Continue" button.\nElements:\ne1 [link] "Home"\ne2 [button] "Continue"\ne3 [button] "Cancel"',
  },
  {
    name: 'Type into Search box',
    expectedAction: 'type',
    validIds: ['e1', 'e2'],
    requiresTarget: true,
    userPrompt:
      'Goal: Type "laptop" into the Search box.\nElements:\ne1 [textbox] "Search box" value_state=empty\ne2 [button] "Go"',
  },
  {
    name: 'Finish completed task',
    expectedAction: 'done',
    validIds: ['e1'],
    requiresTarget: false,
    userPrompt:
      'Goal: Report done once confirmation appears.\nElements:\ne1 [heading] "Order Confirmed"\nReturn type="done".',
  },
];

/**
 * Runs the 3-prompt capability mini-eval against a configured provider to test
 * structured JSON action compliance and grounding to supplied element IDs.
 */
export async function runProviderModelEval(
  adapter: OpenAICompatibleAdapter,
  provider: ProviderConfig,
): Promise<ModelEvalResult> {
  const results: ModelEvalPromptResult[] = [];
  let validJsonCount = 0;
  let validIdCount = 0;
  let passedCount = 0;
  let totalLatency = 0;

  for (const testCase of EVAL_CASES) {
    const resp = await adapter.chatCompletion(provider, {
      messages: [
        { role: 'system', content: EVAL_SYSTEM_PROMPT },
        { role: 'user', content: testCase.userPrompt },
      ],
      jsonMode: provider.capabilities.jsonMode,
      temperature: 0,
      maxTokens: 1024,
      timeoutMs: 60_000,
    });

    totalLatency += resp.latencyMs;
    const obj =
      resp.parsedJson && typeof resp.parsedJson === 'object' && !Array.isArray(resp.parsedJson)
        ? (resp.parsedJson as Record<string, unknown>)
        : undefined;

    const validJson = Boolean(resp.ok && obj !== undefined && typeof obj['type'] === 'string');
    const actualAction = typeof obj?.['type'] === 'string' ? obj['type'] : undefined;
    const rawTarget = typeof obj?.['target'] === 'string' ? obj['target'].trim() : '';
    const actualTarget = rawTarget.length > 0 ? rawTarget : undefined;

    const validId =
      validJson &&
      (testCase.requiresTarget
        ? Boolean(actualTarget && testCase.validIds.includes(actualTarget))
        : actualTarget === undefined || testCase.validIds.includes(actualTarget));

    const passed = validJson && validId && actualAction === testCase.expectedAction;
    if (validJson) validJsonCount += 1;
    if (validId) validIdCount += 1;
    if (passed) passedCount += 1;

    const failureReason =
      resp.error ??
      (!validJson
        ? 'Response did not contain a valid JSON action object.'
        : actualAction !== testCase.expectedAction
          ? `Expected action "${testCase.expectedAction}", got "${actualAction ?? 'none'}".`
          : !validId
            ? `Expected valid ID from [${testCase.validIds.join(', ')}], got "${actualTarget ?? 'none'}".`
            : undefined);

    results.push({
      name: testCase.name,
      passed,
      validJson,
      validId,
      expectedAction: testCase.expectedAction,
      ...(actualAction !== undefined ? { actualAction } : {}),
      ...(actualTarget !== undefined ? { actualTarget } : {}),
      latencyMs: resp.latencyMs,
      ...(resp.content !== undefined
        ? { rawPreview: scrubProviderSecrets(resp.content.slice(0, 140), [provider.apiKey]) }
        : {}),
      ...(!passed && failureReason !== undefined ? { error: failureReason } : {}),
    });
  }

  return ModelEvalResultSchema.parse({
    ok: passedCount === EVAL_CASES.length,
    providerId: provider.id,
    model: provider.model,
    passedCount,
    total: EVAL_CASES.length,
    validJsonCount,
    validIdCount,
    averageLatencyMs: Math.round(totalLatency / EVAL_CASES.length),
    results,
  });
}

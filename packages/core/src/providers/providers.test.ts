import { describe, expect, it } from 'vitest';
import {
  CassetteRecorder,
  CassetteReplayer,
  CircuitBreaker,
  OpenAICompatibleAdapter,
  PROVIDER_PRESETS,
  ProviderConfigSchema,
  ProviderRouter,
  createRecordingFetch,
  createReplayFetch,
  getProviderPreset,
  parseQuotaHeaders,
  resolveProviderTrustZone,
  runProviderModelEval,
  type FetchLike,
  type FetchResponseLike,
  type HeadersLike,
  type ProviderConfig,
} from '../index';

function makeHeaders(record: Record<string, string> = {}): HeadersLike {
  const normalized = new Map<string, string>();
  for (const [k, v] of Object.entries(record)) {
    normalized.set(k.toLowerCase(), v);
  }
  return {
    get: (name: string) => normalized.get(name.toLowerCase()) ?? null,
    forEach: (cb: (value: string, key: string) => void) => {
      for (const [k, v] of normalized.entries()) {
        cb(v, k);
      }
    },
  };
}

function makeResponse(
  body: string,
  init: { status?: number; headers?: Record<string, string> } = {},
): FetchResponseLike {
  const status = init.status ?? 200;
  const headers = makeHeaders(init.headers);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    async text() {
      return body;
    },
    async json() {
      return JSON.parse(body) as unknown;
    },
  };
}

function makeProvider(overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return ProviderConfigSchema.parse({
    id: 'p-1',
    name: 'Test Provider',
    presetId: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKey: 'gsk_test_secret_canary_999',
    model: 'llama-3.3-70b-versatile',
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 32768 },
    limits: { rpm: 30, rpd: 1000, tpm: 8000 },
    enabled: true,
    priority: 1,
    ...overrides,
  });
}

describe('Phase 4 presets & trust zone resolution', () => {
  it('registers all verified OpenAI-compatible presets with accurate URLs', () => {
    const byId = new Map(PROVIDER_PRESETS.map((p) => [p.id, p.defaultBaseUrl]));
    expect(byId.get('lmstudio')).toBe('http://localhost:1234/v1');
    expect(byId.get('ollama')).toBe('http://localhost:11434/v1');
    expect(byId.get('llamacpp')).toBe('http://localhost:8080/v1');
    expect(byId.get('vllm')).toBe('http://localhost:8000/v1');
    expect(byId.get('groq')).toBe('https://api.groq.com/openai/v1');
    expect(byId.get('openrouter')).toBe('https://openrouter.ai/api/v1');
    expect(byId.get('cerebras')).toBe('https://api.cerebras.ai/v1');
    expect(byId.get('gemini')).toBe('https://generativelanguage.googleapis.com/v1beta/openai');
    expect(byId.get('nvidia_nim')).toBe('https://integrate.api.nvidia.com/v1');
    expect(getProviderPreset('ollama').corsHint).toContain('OLLAMA_ORIGINS');
  });

  it('derives trust zone from hostname and keeps LAN untrusted unless marked trusted', () => {
    const localZone = resolveProviderTrustZone(
      makeProvider({ presetId: 'ollama', baseUrl: 'http://localhost:11434/v1', apiKey: undefined }),
    );
    expect(localZone.trustZone).toBe('LOCAL_LOOPBACK');
    expect(localZone.privacyLevel).toBe('direct');

    const untrustedLan = resolveProviderTrustZone(
      makeProvider({ baseUrl: 'http://192.168.1.50:11434/v1', trustedLan: false }),
    );
    expect(untrustedLan.trustZone).toBe('LOCAL_NETWORK');
    expect(untrustedLan.privacyLevel).toBe('strict');

    const trustedLan = resolveProviderTrustZone(
      makeProvider({ baseUrl: 'http://192.168.1.50:11434/v1', trustedLan: true }),
    );
    expect(trustedLan.trustZone).toBe('LOCAL_NETWORK');
    expect(trustedLan.privacyLevel).toBe('balanced');

    const geminiFree = resolveProviderTrustZone(
      makeProvider({
        presetId: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        isPaidTier: false,
      }),
    );
    expect(geminiFree.trustZone).toBe('CLOUD_FREE');
    expect(geminiFree.privacyLevel).toBe('strict');
  });

  it('parses Groq-style rate-limit and retry-after headers into quota metrics', () => {
    const quota = parseQuotaHeaders(
      makeHeaders({
        'x-ratelimit-limit-requests': '14400',
        'x-ratelimit-remaining-requests': '14392',
        'x-ratelimit-reset-requests': '1m30s',
        'x-ratelimit-limit-tokens': '6000',
        'x-ratelimit-remaining-tokens': '4200',
        'x-ratelimit-reset-tokens': '6.5s',
      }),
      1000,
    );
    expect(quota.limitRequests).toBe(14400);
    expect(quota.remainingRequests).toBe(14392);
    expect(quota.resetRequestsMs).toBe(90000);
    expect(quota.remainingTokens).toBe(4200);
    expect(quota.resetTokensMs).toBe(6500);
  });
});

describe('ProviderRouter failover, circuit breaker, and key-free traces', () => {
  it('fails over across 429, timeout, invalid JSON output, and 5xx with jittered backoff', async () => {
    const backoffDelays: number[] = [];
    const seenAuthHeaders: string[] = [];

    const adapter = new OpenAICompatibleAdapter({
      fetchImpl: async (url, init) => {
        const authHeader = makeHeaders(init?.headers).get('authorization') ?? '';
        seenAuthHeaders.push(authHeader);
        const u = String(url);

        if (u.includes('p1.test')) {
          return makeResponse(JSON.stringify({ error: { message: 'rate limit sk_secret_p1' } }), {
            status: 429,
            headers: { 'content-type': 'application/json', 'retry-after': '1' },
          });
        }
        if (u.includes('p2.test')) {
          // Returns non-JSON prose when JSON mode action is required -> must failover.
          return makeResponse(
            JSON.stringify({
              choices: [{ message: { content: 'Sure, let me think about that step...' } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        if (u.includes('p3.test')) {
          throw new Error('Request timed out for bearer sk_secret_p3');
        }
        return makeResponse(
          JSON.stringify({
            choices: [{ message: { content: '{"type":"click","target":"e2"}' } }],
            usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 },
          }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'x-ratelimit-remaining-requests': '999',
              'x-ratelimit-remaining-tokens': '7500',
            },
          },
        );
      },
    });

    const router = new ProviderRouter({
      adapter,
      randomFn: () => 0.5,
      sleepFn: async (ms) => {
        backoffDelays.push(ms);
      },
      baseBackoffMs: 100,
    });

    const p1 = makeProvider({
      id: 'p1',
      baseUrl: 'https://p1.test/v1',
      apiKey: 'sk_secret_p1',
      priority: 1,
    });
    const p2 = makeProvider({
      id: 'p2',
      baseUrl: 'https://p2.test/v1',
      apiKey: 'sk_secret_p2',
      priority: 2,
    });
    const p3 = makeProvider({
      id: 'p3',
      baseUrl: 'https://p3.test/v1',
      apiKey: 'sk_secret_p3',
      priority: 3,
    });
    const p4 = makeProvider({
      id: 'p4',
      baseUrl: 'https://p4.test/v1',
      apiKey: 'sk_secret_p4',
      priority: 4,
    });

    const res = await router.routeChat([p1, p2, p3, p4], {
      messages: [{ role: 'user', content: 'Click button' }],
      jsonMode: true,
    });

    expect(res.ok).toBe(true);
    expect(res.providerId).toBe('p4');
    expect(res.parsedJson).toEqual({ type: 'click', target: 'e2' });
    expect(backoffDelays.length).toBeGreaterThanOrEqual(2);
    expect(seenAuthHeaders[0]).toBe('Bearer sk_secret_p1');

    // Keys MUST NEVER appear in traces or error logs!
    const serialized = JSON.stringify(res);
    expect(serialized).not.toContain('sk_secret_p1');
    expect(serialized).not.toContain('sk_secret_p2');
    expect(serialized).not.toContain('sk_secret_p3');
    expect(serialized).not.toContain('sk_secret_p4');
  });

  it('opens circuit breaker after consecutive failures and recovers after cooldown', async () => {
    let now = 10_000;
    let callsToPrimary = 0;
    let shouldFailPrimary = true;

    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      cooldownMs: 5_000,
      nowFn: () => now,
    });
    const adapter = new OpenAICompatibleAdapter({
      fetchImpl: async (url) => {
        if (String(url).includes('primary.test')) {
          callsToPrimary += 1;
          if (shouldFailPrimary) {
            return makeResponse('server error', { status: 500 });
          }
          return makeResponse(
            JSON.stringify({ choices: [{ message: { content: '{"type":"done"}' } }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return makeResponse(
          JSON.stringify({ choices: [{ message: { content: '{"type":"done"}' } }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });

    const router = new ProviderRouter({
      adapter,
      circuitBreaker: breaker,
      sleepFn: async () => {},
    });
    const primary = makeProvider({
      id: 'primary',
      baseUrl: 'https://primary.test/v1',
      priority: 1,
    });
    const backup = makeProvider({ id: 'backup', baseUrl: 'https://backup.test/v1', priority: 2 });

    await router.routeChat([primary, backup], {
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true,
    });
    await router.routeChat([primary, backup], {
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true,
    });
    expect(callsToPrimary).toBe(2);
    expect(breaker.getState('primary', now)).toBe('open');

    // Next call while cooldown is active must skip primary completely!
    await router.routeChat([primary, backup], {
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true,
    });
    expect(callsToPrimary).toBe(2);

    // Advance past cooldown -> half-open probe succeeds and closes circuit.
    now += 6_000;
    shouldFailPrimary = false;
    const recovered = await router.routeChat([primary, backup], {
      messages: [{ role: 'user', content: 'hi' }],
      jsonMode: true,
    });
    expect(recovered.providerId).toBe('primary');
    expect(callsToPrimary).toBe(3);
    expect(breaker.getState('primary', now)).toBe('closed');
  });
});

describe('3-prompt Model Eval and Cassette Record/Replay', () => {
  const mockFetch: FetchLike = async (url, init) => {
    if (url.endsWith('/models') && (init?.method ?? 'GET') === 'GET') {
      return makeResponse(
        JSON.stringify({ data: [{ id: 'mock-agent-4b' }, { id: 'qwen-2.5-7b' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.endsWith('/chat/completions') && init?.method === 'POST') {
      const body = JSON.parse(init.body ?? '{}') as {
        messages?: Array<{ content?: string }>;
      };
      const userText = body.messages?.[body.messages.length - 1]?.content ?? '';
      let reply = '{"type":"done","result":"finished","reason":"task complete"}';
      if (userText.includes('Click the "Continue"')) {
        reply = '{"type":"click","target":"e2","reason":"Continue button"}';
      } else if (userText.includes('Search box')) {
        reply = '{"type":"type","target":"e1","text":"laptop","reason":"Enter search term"}';
      }
      return makeResponse(JSON.stringify({ choices: [{ message: { content: reply } }] }), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-ratelimit-remaining-requests': '49',
        },
      });
    }
    return makeResponse('not found', { status: 404 });
  };

  it('connects to mock OpenAI transport, runs 3-prompt Test model eval, and records/replays key-free cassettes', async () => {
    const provider = makeProvider({
      id: 'local-mock',
      presetId: 'llamacpp',
      baseUrl: 'http://127.0.0.1:8787/v1',
      apiKey: 'secret-cassette-canary-key',
      model: 'mock-agent-4b',
    });

    const recorder = new CassetteRecorder();
    const adapter = new OpenAICompatibleAdapter({
      fetchImpl: createRecordingFetch(mockFetch, recorder, ['secret-cassette-canary-key']),
    });

    const models = await adapter.listModels(provider);
    expect(models.ok).toBe(true);
    expect(models.models).toContain('mock-agent-4b');

    const evalRes = await runProviderModelEval(adapter, provider);
    expect(evalRes.total).toBe(3);
    expect(evalRes.passedCount).toBe(3);
    expect(evalRes.validJsonCount).toBe(3);
    expect(evalRes.validIdCount).toBe(3);

    const cassettes = recorder.getAll();
    // 1 GET /models + 3 POST /chat/completions eval prompts = 4 recorded exchanges
    expect(cassettes).toHaveLength(4);
    expect(JSON.stringify(cassettes)).not.toContain('secret-cassette-canary-key');

    // Replay offline with zero network calls.
    const replayer = new CassetteReplayer(cassettes);
    const replayAdapter = new OpenAICompatibleAdapter({ fetchImpl: createReplayFetch(replayer) });
    const replayEval = await runProviderModelEval(replayAdapter, provider);
    expect(replayEval.passedCount).toBe(3);
  });

  it('extracts JSON wrapped in <think> reasoning tags or prose and sends >=1024 max_tokens in eval', async () => {
    const seenMaxTokens: Array<number | undefined> = [];
    const reasoningFetch: FetchLike = async (_url, init) => {
      const body = JSON.parse(init?.body ?? '{}') as {
        max_tokens?: number;
        messages?: Array<{ content?: string }>;
      };
      seenMaxTokens.push(body.max_tokens);
      const userText = body.messages?.[body.messages.length - 1]?.content ?? '';
      let action = '{"type":"done","result":"done"}';
      if (userText.includes('Click the "Continue"')) {
        action = '{"type":"click","target":"e2","reason":"Continue"}';
      } else if (userText.includes('Search box')) {
        action = '{"type":"type","target":"e1","text":"laptop"}';
      }
      return makeResponse(
        JSON.stringify({
          choices: [
            {
              message: {
                content: `<think>Considering element {e99} vs target...</think>\nHere is the action: ${action}`,
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const adapter = new OpenAICompatibleAdapter({ fetchImpl: reasoningFetch });
    const evalRes = await runProviderModelEval(
      adapter,
      makeProvider({ id: 'reasoning-1', presetId: 'openrouter' }),
    );
    expect(evalRes.passedCount).toBe(3);
    expect(seenMaxTokens.every((n) => typeof n === 'number' && n >= 1024)).toBe(true);
  });

  it('falls back to reasoning_content when content is empty and picks final conclusion JSON', async () => {
    const adapter = new OpenAICompatibleAdapter({
      fetchImpl: async () =>
        makeResponse(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '',
                  reasoning_content:
                    'Maybe example {"type":"click","target":"eN"}? No, confirmation is visible, so final output: {"type":"done","result":"Order confirmed"}',
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    });

    const resp = await adapter.chatCompletion(
      makeProvider({ id: 'lmstudio-reasoning', presetId: 'lmstudio', apiKey: undefined }),
      { messages: [{ role: 'user', content: 'Return done' }], jsonMode: false },
    );
    expect(resp.ok).toBe(true);
    expect(resp.parsedJson).toEqual({ type: 'done', result: 'Order confirmed' });

    const doneWithEmptyTargetAdapter = new OpenAICompatibleAdapter({
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init?.body ?? '{}') as { messages?: Array<{ content?: string }> };
        const userText = body.messages?.[body.messages.length - 1]?.content ?? '';
        if (userText.includes('Click the "Continue"')) {
          return makeResponse(
            JSON.stringify({
              choices: [{ message: { content: '{"type":"click","target":"e2"}' } }],
            }),
          );
        }
        if (userText.includes('Search box')) {
          return makeResponse(
            JSON.stringify({
              choices: [{ message: { content: '{"type":"type","target":"e1","text":"laptop"}' } }],
            }),
          );
        }
        return makeResponse(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: '',
                  reasoning_content: '{"type":"done","target":"","text":"","result":true}',
                },
              },
            ],
          }),
        );
      },
    });
    const evalDoneRes = await runProviderModelEval(
      doneWithEmptyTargetAdapter,
      makeProvider({ id: 'lmstudio-done-empty', presetId: 'lmstudio', apiKey: undefined }),
    );
    expect(evalDoneRes.passedCount).toBe(3);
  });
});

import {
  QuotaSnapshotSchema,
  type ProviderChatRequest,
  type ProviderConfig,
  type QuotaSnapshot,
  type TokenUsage,
} from '../contracts/providers';

declare function setTimeout(handler: () => void, timeout?: number): unknown;
declare function clearTimeout(timeoutId: unknown): void;

export interface HeadersLike {
  get(name: string): string | null;
  forEach?(cb: (value: string, key: string) => void): void;
}

export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: HeadersLike;
  text(): Promise<string>;
  json(): Promise<unknown>;
}

export interface FetchRequestInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: unknown;
}

export type FetchLike = (url: string, init?: FetchRequestInitLike) => Promise<FetchResponseLike>;

export interface ListModelsResult {
  ok: boolean;
  models: string[];
  latencyMs: number;
  status?: number;
  error?: string;
}

export interface AdapterCallResult {
  ok: boolean;
  status?: number;
  content?: string;
  parsedJson?: unknown;
  usage?: TokenUsage;
  quota?: QuotaSnapshot;
  latencyMs: number;
  error?: string;
}

/** Redacts secret keys or bearer tokens before any error/trace leaves the adapter. */
export function scrubProviderSecrets(
  text: string,
  secrets: readonly (string | undefined)[],
): string {
  let out = text.replace(/(Bearer\s+)[A-Za-z0-9_.\-=+/]{8,}/gi, '$1[REDACTED_KEY]');
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED_KEY]');
    }
  }
  return out;
}

function parseDurationMs(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Math.round(Number(trimmed) * 1000);
  }
  let totalMs = 0;
  let matched = false;
  const rx = /(\d+(?:\.\d+)?)(ms|s|m|h)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(trimmed)) !== null) {
    matched = true;
    const val = Number(m[1]);
    const unit = m[2];
    if (unit === 'ms') totalMs += val;
    else if (unit === 's') totalMs += val * 1000;
    else if (unit === 'm') totalMs += val * 60_000;
    else if (unit === 'h') totalMs += val * 3_600_000;
  }
  return matched ? Math.round(totalMs) : undefined;
}

function parseOptionalInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Parses standard & Groq-style `x-ratelimit-*` and `retry-after` HTTP headers into QuotaSnapshot. */
export function parseQuotaHeaders(headers: HeadersLike, now = Date.now()): QuotaSnapshot {
  const remainingRequests = parseOptionalInt(headers.get('x-ratelimit-remaining-requests'));
  const limitRequests = parseOptionalInt(headers.get('x-ratelimit-limit-requests'));
  const resetRequestsMs = parseDurationMs(headers.get('x-ratelimit-reset-requests'));
  const remainingTokens = parseOptionalInt(headers.get('x-ratelimit-remaining-tokens'));
  const limitTokens = parseOptionalInt(headers.get('x-ratelimit-limit-tokens'));
  const resetTokensMs = parseDurationMs(headers.get('x-ratelimit-reset-tokens'));
  const retryAfterMs = parseDurationMs(headers.get('retry-after'));

  return QuotaSnapshotSchema.parse({
    ...(remainingRequests !== undefined ? { remainingRequests } : {}),
    ...(limitRequests !== undefined ? { limitRequests } : {}),
    ...(resetRequestsMs !== undefined ? { resetRequestsMs } : {}),
    ...(remainingTokens !== undefined ? { remainingTokens } : {}),
    ...(limitTokens !== undefined ? { limitTokens } : {}),
    ...(resetTokensMs !== undefined ? { resetTokensMs } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    updatedAt: now,
  });
}

function findBalancedJsonObjects(text: string): string[] {
  const candidates: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        candidates.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return candidates;
}

/**
 * Extracts a JSON object from plain JSON, fenced ```json blocks, `<think>...</think>`
 * reasoning prefixes, or brief surrounding prose.
 */
export function extractJsonObject(content: string): unknown | undefined {
  const withoutThink = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const trimmed = withoutThink || content.trim();
  if (!trimmed) return undefined;

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1]) as unknown;
      } catch {
        // Continue to balanced object scan below.
      }
    }

    const candidates = findBalancedJsonObjects(trimmed);
    let lastTypedObj: unknown;
    let fallbackObj: unknown;
    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if ('type' in parsed) {
            lastTypedObj = parsed;
          } else if (fallbackObj === undefined) {
            fallbackObj = parsed;
          }
        }
      } catch {
        // Ignore malformed braces inside prose.
      }
    }
    return lastTypedObj ?? fallbackObj;
  }
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function getDefaultFetch(): FetchLike {
  const f = (globalThis as unknown as { fetch?: FetchLike }).fetch;
  if (!f) {
    throw new Error('Fetch API is unavailable in this runtime; pass fetchImpl explicitly.');
  }
  return f;
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: FetchRequestInitLike,
  timeoutMs: number,
): Promise<FetchResponseLike> {
  const AbortCtrl = (
    globalThis as unknown as {
      AbortController?: new () => { signal: unknown; abort(): void };
    }
  ).AbortController;
  const controller = AbortCtrl ? new AbortCtrl() : undefined;
  let timer: unknown;

  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller?.abort();
        reject(new Error(`Provider request timed out after ${timeoutMs}ms.`));
      }, timeoutMs);
    });
    return await Promise.race([
      fetchImpl(url, {
        ...init,
        ...(controller ? { signal: controller.signal } : {}),
      }),
      timeoutPromise,
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export interface OpenAICompatibleAdapterOptions {
  fetchImpl?: FetchLike | undefined;
  nowFn?: (() => number) | undefined;
  defaultTimeoutMs?: number | undefined;
}

/**
 * Single OpenAI-compatible client adapter used for all cloud & local presets.
 * Only executes inside privileged contexts (extension service worker or Node tests).
 */
export class OpenAICompatibleAdapter {
  private readonly fetchImpl: FetchLike;
  private readonly nowFn: () => number;
  private readonly defaultTimeoutMs: number;

  constructor(options: OpenAICompatibleAdapterOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? getDefaultFetch();
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 20_000;
  }

  private buildHeaders(provider: ProviderConfig): Record<string, string> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(provider.customHeaders ?? {}),
    };
    if (provider.apiKey && provider.apiKey.trim().length > 0) {
      headers['authorization'] = `Bearer ${provider.apiKey.trim()}`;
    }
    return headers;
  }

  /** Calls `GET {baseUrl}/models` to verify connectivity and discover available model IDs. */
  async listModels(provider: ProviderConfig, timeoutMs?: number): Promise<ListModelsResult> {
    const start = this.nowFn();
    const url = `${normalizeBaseUrl(provider.baseUrl)}/models`;
    const headers = this.buildHeaders(provider);
    delete headers['content-type'];

    try {
      const resp = await fetchWithTimeout(
        this.fetchImpl,
        url,
        { method: 'GET', headers },
        timeoutMs ?? this.defaultTimeoutMs,
      );
      const latencyMs = Math.max(0, this.nowFn() - start);
      const bodyText = await resp.text();
      if (!resp.ok) {
        return {
          ok: false,
          models: [],
          latencyMs,
          status: resp.status,
          error: scrubProviderSecrets(`HTTP ${resp.status}: ${bodyText.slice(0, 240)}`, [
            provider.apiKey,
          ]),
        };
      }
      const parsed = JSON.parse(bodyText) as { data?: Array<{ id?: string }> };
      const models = Array.isArray(parsed.data)
        ? parsed.data.map((m) => m.id).filter((id): id is string => typeof id === 'string')
        : [];
      return { ok: true, models, latencyMs, status: resp.status };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        models: [],
        latencyMs: Math.max(0, this.nowFn() - start),
        error: scrubProviderSecrets(rawMsg, [provider.apiKey]),
      };
    }
  }

  /** Calls `POST {baseUrl}/chat/completions` using OpenAI chat & JSON-mode conventions. */
  async chatCompletion(
    provider: ProviderConfig,
    request: ProviderChatRequest,
  ): Promise<AdapterCallResult> {
    const start = this.nowFn();
    const url = `${normalizeBaseUrl(provider.baseUrl)}/chat/completions`;
    const headers = this.buildHeaders(provider);
    const useJsonMode = Boolean(request.jsonMode && provider.capabilities.jsonMode);
    const payload = {
      model: provider.model,
      messages: request.messages,
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
      ...(useJsonMode ? { response_format: { type: 'json_object' } } : {}),
    };

    try {
      const resp = await fetchWithTimeout(
        this.fetchImpl,
        url,
        { method: 'POST', headers, body: JSON.stringify(payload) },
        request.timeoutMs ?? this.defaultTimeoutMs,
      );
      const latencyMs = Math.max(0, this.nowFn() - start);
      const quota = parseQuotaHeaders(resp.headers, this.nowFn());
      const bodyText = await resp.text();

      if (!resp.ok) {
        return {
          ok: false,
          status: resp.status,
          quota,
          latencyMs,
          error: scrubProviderSecrets(`HTTP ${resp.status}: ${bodyText.slice(0, 300)}`, [
            provider.apiKey,
          ]),
        };
      }

      let data: {
        choices?: Array<{
          message?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
          };
        }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      try {
        data = JSON.parse(bodyText) as typeof data;
      } catch {
        return {
          ok: false,
          status: resp.status,
          quota,
          latencyMs,
          error: 'Provider returned invalid JSON envelope.',
        };
      }

      const firstMsg = data.choices?.[0]?.message;
      const rawContent = firstMsg?.content ?? '';
      const rawReasoning = firstMsg?.reasoning_content ?? firstMsg?.reasoning ?? '';
      const content = rawContent.trim().length > 0 ? rawContent : rawReasoning;
      const parsedJson = extractJsonObject(content);
      if (request.jsonMode && parsedJson === undefined) {
        return {
          ok: false,
          status: resp.status,
          content,
          quota,
          latencyMs,
          error: 'Provider output is not valid JSON when JSON action was requested.',
        };
      }

      const usage: TokenUsage | undefined = data.usage
        ? {
            ...(data.usage.prompt_tokens !== undefined
              ? { promptTokens: data.usage.prompt_tokens }
              : {}),
            ...(data.usage.completion_tokens !== undefined
              ? { completionTokens: data.usage.completion_tokens }
              : {}),
            ...(data.usage.total_tokens !== undefined
              ? { totalTokens: data.usage.total_tokens }
              : {}),
          }
        : undefined;

      return {
        ok: true,
        status: resp.status,
        content,
        ...(parsedJson !== undefined ? { parsedJson } : {}),
        ...(usage !== undefined ? { usage } : {}),
        quota,
        latencyMs,
      };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        latencyMs: Math.max(0, this.nowFn() - start),
        error: scrubProviderSecrets(rawMsg, [provider.apiKey]),
      };
    }
  }
}

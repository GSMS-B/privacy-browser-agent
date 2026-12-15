import { ProviderCassetteSchema, type ProviderCassette } from '../contracts/providers';
import {
  scrubProviderSecrets,
  type FetchLike,
  type FetchRequestInitLike,
  type FetchResponseLike,
  type HeadersLike,
} from './openai-adapter';

function headersToSafeRecord(
  headers: HeadersLike | Record<string, string> | undefined,
): Record<string, string> {
  const safe: Record<string, string> = {};
  if (!headers) return safe;
  if (typeof (headers as HeadersLike).forEach === 'function') {
    (headers as HeadersLike).forEach!((val, key) => {
      const lower = key.toLowerCase();
      if (lower !== 'authorization' && lower !== 'x-api-key') {
        safe[lower] = val;
      }
    });
    return safe;
  }
  for (const [key, val] of Object.entries(headers as Record<string, string>)) {
    const lower = key.toLowerCase();
    if (lower !== 'authorization' && lower !== 'x-api-key') {
      safe[lower] = val;
    }
  }
  return safe;
}

/** Records HTTP exchanges into key-free deterministic JSON cassettes for offline test replay. */
export class CassetteRecorder {
  private readonly entries: ProviderCassette[] = [];

  record(entry: ProviderCassette): void {
    this.entries.push(ProviderCassetteSchema.parse(entry));
  }

  getAll(): ProviderCassette[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries.length = 0;
  }
}

/** Replays recorded HTTP exchanges in order or by `(url, method, model, prompt)` match. */
export class CassetteReplayer {
  private readonly cassettes: ProviderCassette[];
  private cursor = 0;

  constructor(cassettes: readonly ProviderCassette[]) {
    this.cassettes = cassettes.map((c) => ProviderCassetteSchema.parse(c));
  }

  nextMatch(url: string, method: string, body?: string): ProviderCassette {
    let model: string | undefined;
    let lastUserMessage: string | undefined;
    if (body) {
      try {
        const parsed = JSON.parse(body) as {
          model?: string;
          messages?: Array<{ content?: string }>;
        };
        model = parsed.model;
        lastUserMessage = parsed.messages?.[parsed.messages.length - 1]?.content;
      } catch {
        // Non-JSON request body falls through cleanly.
      }
    }

    const found = this.cassettes.find(
      (c) =>
        c.request.url === url &&
        c.request.method === method &&
        (c.request.model === undefined || c.request.model === model) &&
        (c.request.lastUserMessage === undefined || c.request.lastUserMessage === lastUserMessage),
    );
    if (found) {
      return found;
    }
    const seq = this.cassettes[this.cursor];
    if (seq) {
      this.cursor += 1;
      return seq;
    }
    throw new Error(`No recorded cassette matching ${method} ${url}`);
  }
}

/** Wraps a `FetchLike` implementation to capture sanitized, secret-free cassettes. */
export function createRecordingFetch(
  baseFetch: FetchLike,
  recorder: CassetteRecorder,
  secrets: readonly (string | undefined)[] = [],
  nowFn: () => number = () => Date.now(),
): FetchLike {
  return async (url: string, init: FetchRequestInitLike = {}) => {
    const start = nowFn();
    const method = (init.method ?? 'GET').toUpperCase();
    const resp = await baseFetch(url, init);
    const bodyText = await resp.text();
    const cleanBody = scrubProviderSecrets(bodyText, secrets);
    const cleanHeaders = headersToSafeRecord(resp.headers);

    let model: string | undefined;
    let lastUserMessage: string | undefined;
    let jsonMode: boolean | undefined;
    if (init.body) {
      try {
        const parsed = JSON.parse(init.body) as {
          model?: string;
          messages?: Array<{ content?: string }>;
          response_format?: { type?: string };
        };
        model = parsed.model;
        lastUserMessage = parsed.messages?.[parsed.messages.length - 1]?.content;
        jsonMode = parsed.response_format?.type === 'json_object';
      } catch {
        // Ignore unparseable request body metadata.
      }
    }

    recorder.record({
      id: `cas-${recorder.getAll().length + 1}`,
      recordedAt: new Date(nowFn()).toISOString(),
      request: {
        url: scrubProviderSecrets(url, secrets),
        method,
        ...(model !== undefined ? { model } : {}),
        ...(lastUserMessage !== undefined ? { lastUserMessage } : {}),
        ...(jsonMode !== undefined ? { jsonMode } : {}),
      },
      response: {
        status: resp.status,
        headers: cleanHeaders,
        body: cleanBody,
      },
      latencyMs: Math.max(0, nowFn() - start),
    });

    const headerMap = new Map(Object.entries(cleanHeaders));
    return {
      ok: resp.ok,
      status: resp.status,
      headers: {
        get: (name: string) => headerMap.get(name.toLowerCase()) ?? null,
        forEach: (cb) => headerMap.forEach((v, k) => cb(v, k)),
      },
      async text() {
        return cleanBody;
      },
      async json() {
        return JSON.parse(cleanBody) as unknown;
      },
    };
  };
}

/** Creates an offline zero-network `FetchLike` served completely from recorded cassettes. */
export function createReplayFetch(replayer: CassetteReplayer): FetchLike {
  return async (url: string, init: FetchRequestInitLike = {}): Promise<FetchResponseLike> => {
    const method = (init.method ?? 'GET').toUpperCase();
    const cassette = replayer.nextMatch(url, method, init.body);
    const headerMap = new Map(
      Object.entries(cassette.response.headers).map(([k, v]) => [k.toLowerCase(), v]),
    );
    return {
      ok: cassette.response.status >= 200 && cassette.response.status < 300,
      status: cassette.response.status,
      headers: {
        get: (name: string) => headerMap.get(name.toLowerCase()) ?? null,
        forEach: (cb) => headerMap.forEach((v, k) => cb(v, k)),
      },
      async text() {
        return cassette.response.body;
      },
      async json() {
        return JSON.parse(cassette.response.body) as unknown;
      },
    };
  };
}

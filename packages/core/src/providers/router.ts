import {
  ProviderChatResponseSchema,
  type ProviderChatRequest,
  type ProviderChatResponse,
  type ProviderConfig,
  type ProviderTraceEntry,
  type QuotaSnapshot,
} from '../contracts/providers';
import { OpenAICompatibleAdapter, scrubProviderSecrets } from './openai-adapter';
import { resolveProviderTrustZone } from './presets';

declare function setTimeout(handler: () => void, timeout?: number): unknown;

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerOptions {
  failureThreshold?: number | undefined;
  cooldownMs?: number | undefined;
  nowFn?: (() => number) | undefined;
}

interface BreakerRecord {
  failures: number;
  openedAt?: number;
}

/** Parks repeatedly failing providers for a cooldown window before allowing a half-open probe. */
export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly nowFn: () => number;
  private readonly state = new Map<string, BreakerRecord>();

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  getState(providerId: string, now = this.nowFn()): CircuitState {
    const rec = this.state.get(providerId);
    if (!rec || rec.openedAt === undefined) {
      return 'closed';
    }
    if (now - rec.openedAt >= this.cooldownMs) {
      return 'half-open';
    }
    return 'open';
  }

  canExecute(providerId: string, now = this.nowFn()): boolean {
    return this.getState(providerId, now) !== 'open';
  }

  recordSuccess(providerId: string): void {
    this.state.delete(providerId);
  }

  recordFailure(providerId: string, now = this.nowFn()): void {
    const prev = this.state.get(providerId) ?? { failures: 0 };
    const failures = prev.failures + 1;
    this.state.set(providerId, {
      failures,
      ...(failures >= this.failureThreshold ? { openedAt: now } : {}),
    });
  }
}

export interface ProviderRouterOptions {
  adapter?: OpenAICompatibleAdapter | undefined;
  circuitBreaker?: CircuitBreaker | undefined;
  baseBackoffMs?: number | undefined;
  maxBackoffMs?: number | undefined;
  nowFn?: (() => number) | undefined;
  randomFn?: (() => number) | undefined;
  sleepFn?: ((ms: number) => Promise<void>) | undefined;
  validateOutput?: ((parsedJson: unknown) => boolean) | undefined;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status?: number): boolean {
  if (status === undefined) return true; // Network/timeout error
  return status === 429 || status >= 500 || status === 408;
}

/**
 * Ordered preference LLM router with exponential backoff + jitter, circuit breaker,
 * quota tracking, and failover across 429/5xx/timeout/invalid-output errors.
 */
export class ProviderRouter {
  private readonly adapter: OpenAICompatibleAdapter;
  private readonly circuitBreaker: CircuitBreaker;
  private readonly quotaByProvider = new Map<string, QuotaSnapshot>();
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly validateOutput?: (parsedJson: unknown) => boolean;

  constructor(options: ProviderRouterOptions = {}) {
    this.adapter = options.adapter ?? new OpenAICompatibleAdapter();
    this.circuitBreaker = options.circuitBreaker ?? new CircuitBreaker();
    this.baseBackoffMs = options.baseBackoffMs ?? 250;
    this.maxBackoffMs = options.maxBackoffMs ?? 4_000;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.randomFn = options.randomFn ?? (() => Math.random());
    this.sleepFn = options.sleepFn ?? defaultSleep;
    if (options.validateOutput) {
      this.validateOutput = options.validateOutput;
    }
  }

  getQuota(providerId: string): QuotaSnapshot | undefined {
    return this.quotaByProvider.get(providerId);
  }

  private computeJitteredDelay(attemptIndex: number, retryAfterMs?: number): number {
    const exp = Math.min(this.maxBackoffMs, this.baseBackoffMs * 2 ** attemptIndex);
    const jitterMultiplier = 0.5 + this.randomFn() * 0.5;
    const jittered = Math.round(exp * jitterMultiplier);
    if (retryAfterMs !== undefined && retryAfterMs > 0) {
      return Math.min(this.maxBackoffMs, Math.max(jittered, retryAfterMs));
    }
    return jittered;
  }

  /** Routes a chat request across enabled providers in priority order. */
  async routeChat(
    providers: readonly ProviderConfig[],
    request: ProviderChatRequest,
  ): Promise<ProviderChatResponse> {
    const startTotal = this.nowFn();
    const candidates = [...providers]
      .filter((p) => p.enabled)
      .sort((a, b) => a.priority - b.priority);
    const allSecrets = candidates.map((p) => p.apiKey);
    const traces: ProviderTraceEntry[] = [];

    if (candidates.length === 0) {
      return ProviderChatResponseSchema.parse({
        ok: false,
        latencyMs: 0,
        traces,
        error: 'No enabled LLM providers configured.',
      });
    }

    for (let i = 0; i < candidates.length; i += 1) {
      const provider = candidates[i]!;
      const policy = resolveProviderTrustZone(provider);

      if (!this.circuitBreaker.canExecute(provider.id)) {
        traces.push({
          providerId: provider.id,
          presetId: provider.presetId,
          trustZone: policy.trustZone,
          privacyLevel: policy.privacyLevel,
          attempt: i + 1,
          ok: false,
          latencyMs: 0,
          skippedByCircuitBreaker: true,
          error: 'Skipped by open circuit breaker.',
        });
        continue;
      }

      const callResult = await this.adapter.chatCompletion(provider, request);
      if (callResult.quota) {
        this.quotaByProvider.set(provider.id, callResult.quota);
      }

      const outputValid =
        callResult.ok &&
        (!this.validateOutput || !request.jsonMode || this.validateOutput(callResult.parsedJson));

      if (outputValid) {
        this.circuitBreaker.recordSuccess(provider.id);
        traces.push({
          providerId: provider.id,
          presetId: provider.presetId,
          trustZone: policy.trustZone,
          privacyLevel: policy.privacyLevel,
          attempt: i + 1,
          ok: true,
          ...(callResult.status !== undefined ? { status: callResult.status } : {}),
          latencyMs: callResult.latencyMs,
        });
        return ProviderChatResponseSchema.parse({
          ok: true,
          providerId: provider.id,
          model: provider.model,
          trustZone: policy.trustZone,
          privacyLevel: policy.privacyLevel,
          ...(callResult.content !== undefined ? { content: callResult.content } : {}),
          ...(callResult.parsedJson !== undefined ? { parsedJson: callResult.parsedJson } : {}),
          latencyMs: Math.max(0, this.nowFn() - startTotal),
          ...(callResult.usage !== undefined ? { usage: callResult.usage } : {}),
          ...(callResult.quota !== undefined ? { quota: callResult.quota } : {}),
          traces,
        });
      }

      const rawError = !callResult.ok
        ? (callResult.error ?? 'Provider call failed.')
        : 'Provider output failed JSON schema validation.';
      const cleanError = scrubProviderSecrets(rawError, allSecrets);

      if (isRetryableStatus(callResult.status) || !outputValid) {
        this.circuitBreaker.recordFailure(provider.id);
      }

      traces.push({
        providerId: provider.id,
        presetId: provider.presetId,
        trustZone: policy.trustZone,
        privacyLevel: policy.privacyLevel,
        attempt: i + 1,
        ok: false,
        ...(callResult.status !== undefined ? { status: callResult.status } : {}),
        latencyMs: callResult.latencyMs,
        error: cleanError,
      });

      if (i < candidates.length - 1) {
        const delayMs = this.computeJitteredDelay(i, callResult.quota?.retryAfterMs);
        if (delayMs > 0) {
          await this.sleepFn(delayMs);
        }
      }
    }

    return ProviderChatResponseSchema.parse({
      ok: false,
      latencyMs: Math.max(0, this.nowFn() - startTotal),
      traces,
      error: scrubProviderSecrets(
        traces[traces.length - 1]?.error ?? 'All providers failed or circuit-broken.',
        allSecrets,
      ),
    });
  }
}

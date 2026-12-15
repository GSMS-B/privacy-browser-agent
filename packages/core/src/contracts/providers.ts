import { z } from 'zod';
import { PrivacyLevelSchema, TrustZoneSchema } from './privacy';

/** Supported OpenAI-compatible provider preset identifiers. */
export const ProviderPresetIdSchema = z.enum([
  'lmstudio',
  'ollama',
  'llamacpp',
  'vllm',
  'groq',
  'openrouter',
  'cerebras',
  'gemini',
  'nvidia_nim',
  'custom',
]);

export type ProviderPresetId = z.infer<typeof ProviderPresetIdSchema>;

export const ProviderCapabilitiesSchema = z.object({
  jsonMode: z.boolean(),
  toolCalls: z.boolean(),
  vision: z.boolean(),
  maxContext: z.number().int().positive(),
});

export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const ProviderLimitsSchema = z.object({
  rpm: z.number().int().positive().optional(),
  rpd: z.number().int().positive().optional(),
  tpm: z.number().int().positive().optional(),
  tpd: z.number().int().positive().optional(),
});

export type ProviderLimits = z.infer<typeof ProviderLimitsSchema>;

export const QuotaSnapshotSchema = z.object({
  remainingRequests: z.number().int().nonnegative().optional(),
  limitRequests: z.number().int().positive().optional(),
  resetRequestsMs: z.number().int().nonnegative().optional(),
  remainingTokens: z.number().int().nonnegative().optional(),
  limitTokens: z.number().int().positive().optional(),
  resetTokensMs: z.number().int().nonnegative().optional(),
  retryAfterMs: z.number().int().nonnegative().optional(),
  updatedAt: z.number().nonnegative(),
});

export type QuotaSnapshot = z.infer<typeof QuotaSnapshotSchema>;

export const ProviderConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  presetId: ProviderPresetIdSchema,
  baseUrl: z.string().url(),
  apiKey: z.string().optional(),
  model: z.string().min(1),
  capabilities: ProviderCapabilitiesSchema,
  limits: ProviderLimitsSchema,
  isPaidTier: z.boolean().optional(),
  trustedLan: z.boolean().optional(),
  enabled: z.boolean(),
  priority: z.number().int().nonnegative(),
  customHeaders: z.record(z.string(), z.string()).optional(),
});

export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;

/** Safe provider view sent across UI/message boundaries: strips raw `apiKey` completely. */
export const PublicProviderConfigSchema = ProviderConfigSchema.omit({ apiKey: true }).extend({
  hasKey: z.boolean(),
  trustZone: TrustZoneSchema,
  privacyLevel: PrivacyLevelSchema,
});

export type PublicProviderConfig = z.infer<typeof PublicProviderConfigSchema>;

export const ProviderPresetSchema = z.object({
  id: ProviderPresetIdSchema,
  displayName: z.string().min(1),
  isLocal: z.boolean(),
  defaultBaseUrl: z.string().url(),
  defaultModel: z.string().min(1),
  requiresKey: z.boolean(),
  capabilities: ProviderCapabilitiesSchema,
  limits: ProviderLimitsSchema,
  docsUrl: z.string().url().optional(),
  corsHint: z.string().optional(),
});

export type ProviderPreset = z.infer<typeof ProviderPresetSchema>;

export const ProviderChatMessageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string(),
});

export type ProviderChatMessage = z.infer<typeof ProviderChatMessageSchema>;

export const ProviderChatRequestSchema = z.object({
  messages: z.array(ProviderChatMessageSchema).min(1),
  jsonMode: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  timeoutMs: z.number().int().positive().optional(),
});

export type ProviderChatRequest = z.infer<typeof ProviderChatRequestSchema>;

export const TokenUsageSchema = z.object({
  promptTokens: z.number().int().nonnegative().optional(),
  completionTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
});

export type TokenUsage = z.infer<typeof TokenUsageSchema>;

/** Scrubbed routing attempt metadata (guaranteed never to hold keys or raw auth headers). */
export const ProviderTraceEntrySchema = z.object({
  providerId: z.string().min(1),
  presetId: ProviderPresetIdSchema,
  trustZone: TrustZoneSchema,
  privacyLevel: PrivacyLevelSchema,
  attempt: z.number().int().positive(),
  ok: z.boolean(),
  status: z.number().int().nonnegative().optional(),
  latencyMs: z.number().nonnegative(),
  skippedByCircuitBreaker: z.boolean().optional(),
  error: z.string().optional(),
});

export type ProviderTraceEntry = z.infer<typeof ProviderTraceEntrySchema>;

export const ProviderChatResponseSchema = z.object({
  ok: z.boolean(),
  providerId: z.string().optional(),
  model: z.string().optional(),
  trustZone: TrustZoneSchema.optional(),
  privacyLevel: PrivacyLevelSchema.optional(),
  content: z.string().optional(),
  parsedJson: z.unknown().optional(),
  latencyMs: z.number().nonnegative(),
  usage: TokenUsageSchema.optional(),
  quota: QuotaSnapshotSchema.optional(),
  traces: z.array(ProviderTraceEntrySchema),
  error: z.string().optional(),
});

export type ProviderChatResponse = z.infer<typeof ProviderChatResponseSchema>;

export const ModelEvalPromptResultSchema = z.object({
  name: z.string().min(1),
  passed: z.boolean(),
  validJson: z.boolean(),
  validId: z.boolean(),
  expectedAction: z.string().min(1),
  actualAction: z.string().optional(),
  actualTarget: z.string().optional(),
  latencyMs: z.number().nonnegative(),
  rawPreview: z.string().optional(),
  error: z.string().optional(),
});

export type ModelEvalPromptResult = z.infer<typeof ModelEvalPromptResultSchema>;

export const ModelEvalResultSchema = z.object({
  ok: z.boolean(),
  providerId: z.string().min(1),
  model: z.string().min(1),
  passedCount: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  validJsonCount: z.number().int().nonnegative(),
  validIdCount: z.number().int().nonnegative(),
  averageLatencyMs: z.number().nonnegative(),
  results: z.array(ModelEvalPromptResultSchema),
  error: z.string().optional(),
});

export type ModelEvalResult = z.infer<typeof ModelEvalResultSchema>;

export const ProviderCassetteSchema = z.object({
  id: z.string().min(1),
  recordedAt: z.string().min(1),
  request: z.object({
    url: z.string().min(1),
    method: z.string().min(1),
    model: z.string().optional(),
    lastUserMessage: z.string().optional(),
    jsonMode: z.boolean().optional(),
  }),
  response: z.object({
    status: z.number().int().nonnegative(),
    headers: z.record(z.string(), z.string()),
    body: z.string(),
  }),
  latencyMs: z.number().nonnegative(),
});

export type ProviderCassette = z.infer<typeof ProviderCassetteSchema>;

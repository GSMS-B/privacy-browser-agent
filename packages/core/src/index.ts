import { z } from 'zod';

/**
 * Minimal Phase 0 boundary schema proving Zod + Vitest + strict TS work.
 */
export const PackageHealthSchema = z.object({
  package: z.string().min(1),
  ready: z.boolean(),
});

export type PackageHealth = z.infer<typeof PackageHealthSchema>;

/** Validates an unknown payload against {@link PackageHealthSchema}. */
export function parsePackageHealth(input: unknown): PackageHealth {
  return PackageHealthSchema.parse(input);
}

export {
  BBoxSchema,
  CaptureTimingsSchema,
  DomQualitySchema,
  ElementSchema,
  ElementStateSchema,
  FrameInfoSchema,
  PageSnapshotSchema,
  SnapshotDiffSchema,
  ViewportSchema,
  parsePageSnapshot,
  type BBox,
  type CaptureTimings,
  type DomQuality,
  type Element,
  type ElementState,
  type FrameInfo,
  type PageSnapshot,
  type SnapshotDiff,
  type Viewport,
} from './contracts/snapshot';

export {
  CustomPatternRuleSchema,
  FindingFieldSchema,
  FindingSchema,
  FindingsSummarySchema,
  PiiClassSchema,
  PolicyDecisionSchema,
  PolicyPreviewInputSchema,
  PrivacyLevelSchema,
  SanitizedElementSchema,
  SanitizedObsSchema,
  TrustZoneSchema,
  ValueStateSchema,
  parseFinding,
  parsePolicyDecision,
  parsePolicyPreviewInput,
  parseSanitizedObs,
  type CustomPatternRule,
  type Finding,
  type FindingField,
  type FindingsSummary,
  type PiiClass,
  type PolicyDecision,
  type PolicyPreviewInput,
  type PrivacyLevel,
  type SanitizedElement,
  type SanitizedObs,
  type TrustZone,
  type ValueState,
} from './contracts/privacy';

export {
  CaptureAxTreeRequestSchema,
  CaptureAxTreeResponseSchema,
  CapturePageRequestSchema,
  CapturePageResponseSchema,
  ClearVaultRequestSchema,
  ClearVaultResponseSchema,
  DeleteProviderRequestSchema,
  DeleteProviderResponseSchema,
  ExportDebugBundleRequestSchema,
  ExportDebugBundleResponseSchema,
  GetVaultRequestSchema,
  GetVaultResponseSchema,
  ListProvidersRequestSchema,
  ListProvidersResponseSchema,
  SaveProviderRequestSchema,
  SaveProviderResponseSchema,
  TestProviderConnectionRequestSchema,
  TestProviderConnectionResponseSchema,
  TestProviderModelRequestSchema,
  TestProviderModelResponseSchema,
  parseCaptureAxTreeRequest,
  parseCaptureAxTreeResponse,
  parseCapturePageRequest,
  parseCapturePageResponse,
  parseClearVaultRequest,
  parseClearVaultResponse,
  parseExportDebugBundleRequest,
  parseExportDebugBundleResponse,
  parseGetVaultRequest,
  parseGetVaultResponse,
  type CaptureAxTreeRequest,
  type CaptureAxTreeResponse,
  type CapturePageRequest,
  type CapturePageResponse,
  type ClearVaultRequest,
  type ClearVaultResponse,
  type DeleteProviderRequest,
  type DeleteProviderResponse,
  type ExportDebugBundleRequest,
  type ExportDebugBundleResponse,
  type GetVaultRequest,
  type GetVaultResponse,
  type ListProvidersRequest,
  type ListProvidersResponse,
  type SaveProviderRequest,
  type SaveProviderResponse,
  type TestProviderConnectionRequest,
  type TestProviderConnectionResponse,
  type TestProviderModelRequest,
  type TestProviderModelResponse,
} from './contracts/messages';

export {
  ModelEvalPromptResultSchema,
  ModelEvalResultSchema,
  ProviderCapabilitiesSchema,
  ProviderCassetteSchema,
  ProviderChatMessageSchema,
  ProviderChatRequestSchema,
  ProviderChatResponseSchema,
  ProviderConfigSchema,
  ProviderLimitsSchema,
  ProviderPresetIdSchema,
  ProviderPresetSchema,
  ProviderTraceEntrySchema,
  PublicProviderConfigSchema,
  QuotaSnapshotSchema,
  TokenUsageSchema,
  type ModelEvalPromptResult,
  type ModelEvalResult,
  type ProviderCapabilities,
  type ProviderCassette,
  type ProviderChatMessage,
  type ProviderChatRequest,
  type ProviderChatResponse,
  type ProviderConfig,
  type ProviderLimits,
  type ProviderPreset,
  type ProviderPresetId,
  type ProviderTraceEntry,
  type PublicProviderConfig,
  type QuotaSnapshot,
  type TokenUsage,
} from './contracts/providers';

export { compressSnapshot, type CompressSnapshotOptions } from './snapshot/compress';
export {
  computeScreenshotScale,
  cssBboxToScreenshotBbox,
  pageBboxToViewportBbox,
  viewportBboxToPageBbox,
  type CoordinateTransformOptions,
  type PixelSize,
  type ScreenshotScale,
} from './snapshot/coordinates';
export { computeDomQuality, type ComputeDomQualityInput } from './snapshot/dom-quality';
export {
  computeRedactedScreenshotRects,
  getRedactedElementIds,
  type ComputeRedactedRectsInput,
} from './snapshot/redact-rects';
export { diffSnapshots } from './snapshot/diff';
export { hashSnapshot } from './snapshot/hash';
export { mergeFrameSnapshots } from './snapshot/merge';
export {
  estimatePromptTokens,
  estimateTextTokens,
  estimateTokens,
  formatElementLine,
  formatSnapshotForPrompt,
} from './snapshot/tokens';

export {
  classifyTrustZone,
  type ClassifyTrustZoneOptions,
  type TrustZoneClassification,
} from './policy/trust-zone';
export { evaluatePolicyGate, type EvaluatePolicyGateInput } from './policy/gate';

export { PRIVACY_DETECTORS } from './privacy/registry';
export {
  deduplicateFindings,
  runDetectorsFailClosed,
  sanitizeUrl,
  summarizeFindings,
} from './privacy/pipeline';
export {
  formatSanitizedObsForPrompt,
  redactSnapshot,
  sanitizeSnapshotWithGate,
  type RedactSnapshotInput,
  type RedactSnapshotResult,
  type SanitizeWithGateResult,
} from './privacy/redactor';
export {
  DIRECT_SECRET_CLASSES,
  PII_CLASS_PRIORITY,
  type PrivacyDetector,
  type RunDetectorsOptions,
  type RunDetectorsResult,
} from './privacy/types';

export {
  PROVIDER_PRESETS,
  getProviderPreset,
  resolveProviderTrustZone,
  toPublicProviderConfig,
} from './providers/presets';
export {
  OpenAICompatibleAdapter,
  extractJsonObject,
  parseQuotaHeaders,
  scrubProviderSecrets,
  type AdapterCallResult,
  type FetchLike,
  type FetchRequestInitLike,
  type FetchResponseLike,
  type HeadersLike,
  type ListModelsResult,
  type OpenAICompatibleAdapterOptions,
} from './providers/openai-adapter';
export {
  CircuitBreaker,
  ProviderRouter,
  type CircuitBreakerOptions,
  type CircuitState,
  type ProviderRouterOptions,
} from './providers/router';
export {
  CassetteRecorder,
  CassetteReplayer,
  createRecordingFetch,
  createReplayFetch,
} from './providers/cassette';
export { runProviderModelEval } from './providers/model-eval';

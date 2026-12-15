import { z } from 'zod';
import {
  FindingSchema,
  FindingsSummarySchema,
  PolicyDecisionSchema,
  PolicyPreviewInputSchema,
  SanitizedObsSchema,
} from './privacy';
import {
  ModelEvalResultSchema,
  ProviderConfigSchema,
  PublicProviderConfigSchema,
} from './providers';
import { CaptureTimingsSchema, PageSnapshotSchema, SnapshotDiffSchema } from './snapshot';

/** Side-panel -> background request to capture the active tab snapshot + screenshot + sanitized view. */
export const CapturePageRequestSchema = z.object({
  type: z.literal('CAPTURE_PAGE'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
  privacyPolicy: PolicyPreviewInputSchema.optional(),
});

export type CapturePageRequest = z.infer<typeof CapturePageRequestSchema>;

/** Background -> side-panel response carrying raw snapshot, sanitized preview, screenshot, or error. */
export const CapturePageResponseSchema = z.object({
  type: z.literal('CAPTURE_PAGE_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  snapshot: PageSnapshotSchema.optional(),
  diff: SnapshotDiffSchema.optional(),
  screenshotDataUrl: z.string().optional(),
  timings: CaptureTimingsSchema.optional(),
  sanitizedObs: SanitizedObsSchema.optional(),
  policyDecision: PolicyDecisionSchema.optional(),
  findings: z.array(FindingSchema).optional(),
  findingsSummary: FindingsSummarySchema.optional(),
  blocked: z.boolean().optional(),
  blockReason: z.string().optional(),
  error: z.string().optional(),
});

export type CapturePageResponse = z.infer<typeof CapturePageResponseSchema>;

/** Side-panel -> background request to read stored placeholders and local values for display. */
export const GetVaultRequestSchema = z.object({
  type: z.literal('GET_VAULT'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
});

export type GetVaultRequest = z.infer<typeof GetVaultRequestSchema>;

/** Background -> side-panel local-only response carrying active SessionVault mappings. */
export const GetVaultResponseSchema = z.object({
  type: z.literal('GET_VAULT_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  entries: z.record(z.string(), z.string()).optional(),
  error: z.string().optional(),
});

export type GetVaultResponse = z.infer<typeof GetVaultResponseSchema>;

/** Side-panel -> background request to wipe the session secret vault. */
export const ClearVaultRequestSchema = z.object({
  type: z.literal('CLEAR_VAULT'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
});

export type ClearVaultRequest = z.infer<typeof ClearVaultRequestSchema>;

/** Background -> side-panel response confirming session vault wipe. */
export const ClearVaultResponseSchema = z.object({
  type: z.literal('CLEAR_VAULT_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  clearedEntries: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
});

export type ClearVaultResponse = z.infer<typeof ClearVaultResponseSchema>;

/** Side-panel -> background dev-only request for chrome.debugger Accessibility.getFullAXTree. */
export const CaptureAxTreeRequestSchema = z.object({
  type: z.literal('CAPTURE_AX_TREE'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
});

export type CaptureAxTreeRequest = z.infer<typeof CaptureAxTreeRequestSchema>;

/** Background -> side-panel dev-only response carrying raw CDP AX nodes or error. */
export const CaptureAxTreeResponseSchema = z.object({
  type: z.literal('CAPTURE_AX_TREE_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  nodes: z.array(z.unknown()).optional(),
  error: z.string().optional(),
});

export type CaptureAxTreeResponse = z.infer<typeof CaptureAxTreeResponseSchema>;

/** Side-panel -> background dev-only request to save debug bundle via chrome.downloads. */
export const ExportDebugBundleRequestSchema = z.object({
  type: z.literal('EXPORT_DEBUG_BUNDLE'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
  folderTimestamp: z.string().min(1),
  snapshot: PageSnapshotSchema,
  sanitizedObs: SanitizedObsSchema.optional(),
  screenshotDataUrl: z.string().min(1),
  overlayDataUrl: z.string().min(1),
  redactedScreenshotDataUrl: z.string().min(1).optional(),
  redactedOverlayDataUrl: z.string().min(1).optional(),
  timings: CaptureTimingsSchema.optional(),
});

export type ExportDebugBundleRequest = z.infer<typeof ExportDebugBundleRequestSchema>;

/** Background -> side-panel dev-only response for debug export. */
export const ExportDebugBundleResponseSchema = z.object({
  type: z.literal('EXPORT_DEBUG_BUNDLE_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  folder: z.string().optional(),
  error: z.string().optional(),
});

export type ExportDebugBundleResponse = z.infer<typeof ExportDebugBundleResponseSchema>;

/** Options/sidepanel -> background request to list configured providers (apiKeys omitted). */
export const ListProvidersRequestSchema = z.object({
  type: z.literal('LIST_PROVIDERS'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
});
export type ListProvidersRequest = z.infer<typeof ListProvidersRequestSchema>;

export const ListProvidersResponseSchema = z.object({
  type: z.literal('LIST_PROVIDERS_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  providers: z.array(PublicProviderConfigSchema).optional(),
  error: z.string().optional(),
});
export type ListProvidersResponse = z.infer<typeof ListProvidersResponseSchema>;

/** Options -> background request to add/update a provider (plaintext apiKey stored encrypted locally only). */
export const SaveProviderRequestSchema = z.object({
  type: z.literal('SAVE_PROVIDER'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
  provider: ProviderConfigSchema,
  keepExistingKeyIfEmpty: z.boolean().optional(),
});
export type SaveProviderRequest = z.infer<typeof SaveProviderRequestSchema>;

export const SaveProviderResponseSchema = z.object({
  type: z.literal('SAVE_PROVIDER_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  provider: PublicProviderConfigSchema.optional(),
  error: z.string().optional(),
});
export type SaveProviderResponse = z.infer<typeof SaveProviderResponseSchema>;

/** Options -> background request to remove a saved provider & its encrypted key. */
export const DeleteProviderRequestSchema = z.object({
  type: z.literal('DELETE_PROVIDER'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
  providerId: z.string().min(1),
});
export type DeleteProviderRequest = z.infer<typeof DeleteProviderRequestSchema>;

export const DeleteProviderResponseSchema = z.object({
  type: z.literal('DELETE_PROVIDER_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  error: z.string().optional(),
});
export type DeleteProviderResponse = z.infer<typeof DeleteProviderResponseSchema>;

/** Options -> background request running `GET /models` via service worker only. */
export const TestProviderConnectionRequestSchema = z.object({
  type: z.literal('TEST_PROVIDER_CONNECTION'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
  providerId: z.string().min(1),
});
export type TestProviderConnectionRequest = z.infer<typeof TestProviderConnectionRequestSchema>;

export const TestProviderConnectionResponseSchema = z.object({
  type: z.literal('TEST_PROVIDER_CONNECTION_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  models: z.array(z.string()).optional(),
  latencyMs: z.number().nonnegative().optional(),
  error: z.string().optional(),
});
export type TestProviderConnectionResponse = z.infer<typeof TestProviderConnectionResponseSchema>;

/** Options -> background request running 3-prompt JSON action + ID capability evaluation. */
export const TestProviderModelRequestSchema = z.object({
  type: z.literal('TEST_PROVIDER_MODEL'),
  requestId: z.string().min(1),
  timestamp: z.number().nonnegative(),
  providerId: z.string().min(1),
});
export type TestProviderModelRequest = z.infer<typeof TestProviderModelRequestSchema>;

export const TestProviderModelResponseSchema = z.object({
  type: z.literal('TEST_PROVIDER_MODEL_RESULT'),
  requestId: z.string().min(1),
  ok: z.boolean(),
  evalResult: ModelEvalResultSchema.optional(),
  error: z.string().optional(),
});
export type TestProviderModelResponse = z.infer<typeof TestProviderModelResponseSchema>;

export function parseCapturePageRequest(input: unknown): CapturePageRequest {
  return CapturePageRequestSchema.parse(input);
}

export function parseCapturePageResponse(input: unknown): CapturePageResponse {
  return CapturePageResponseSchema.parse(input);
}

export function parseClearVaultRequest(input: unknown): ClearVaultRequest {
  return ClearVaultRequestSchema.parse(input);
}

export function parseClearVaultResponse(input: unknown): ClearVaultResponse {
  return ClearVaultResponseSchema.parse(input);
}

export function parseGetVaultRequest(input: unknown): GetVaultRequest {
  return GetVaultRequestSchema.parse(input);
}

export function parseGetVaultResponse(input: unknown): GetVaultResponse {
  return GetVaultResponseSchema.parse(input);
}

export function parseCaptureAxTreeRequest(input: unknown): CaptureAxTreeRequest {
  return CaptureAxTreeRequestSchema.parse(input);
}

export function parseCaptureAxTreeResponse(input: unknown): CaptureAxTreeResponse {
  return CaptureAxTreeResponseSchema.parse(input);
}

export function parseExportDebugBundleRequest(input: unknown): ExportDebugBundleRequest {
  return ExportDebugBundleRequestSchema.parse(input);
}

export function parseExportDebugBundleResponse(input: unknown): ExportDebugBundleResponse {
  return ExportDebugBundleResponseSchema.parse(input);
}

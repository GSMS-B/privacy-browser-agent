import { z } from 'zod';
import { BBoxSchema, ElementStateSchema, FrameInfoSchema, ViewportSchema } from './snapshot';

/** Sensitive data categories supported by Phase 3 detectors. */
export const PiiClassSchema = z.enum([
  'EMAIL',
  'PHONE',
  'CARD',
  'CARD_EXPIRY',
  'CVV',
  'PASSWORD',
  'TOKEN',
  'NAME',
  'ADDRESS',
  'AADHAAR',
  'AADHAAR_VID',
  'APAAR',
  'PAN',
  'OTP',
  'UPI',
  'IFSC',
  'VEHICLE',
  'DL',
  'VOTER_ID',
  'PASSPORT',
  'BANK_ACCOUNT',
  'GSTIN',
  'TAN',
  'DOB',
  'IPV4',
  'ABHA',
  'UAN',
  'PRAN',
  'ESIC',
  'CKYC',
  'UDYAM',
  'DEVICE_ID',
  'SSN',
  'CUSTOM',
  'FIELD_VALUE',
  'SECRET',
]);

export type PiiClass = z.infer<typeof PiiClassSchema>;

/** User-defined regex rule for custom identifiers (e.g. college roll number). */
export const CustomPatternRuleSchema = z.object({
  label: z.string().min(1),
  pattern: z.string().min(1),
});

export type CustomPatternRule = z.infer<typeof CustomPatternRuleSchema>;

/** Element text-bearing fields inspected by detectors and redacted by policy. */
export const FindingFieldSchema = z.enum(['value', 'name', 'text', 'placeholder']);

export type FindingField = z.infer<typeof FindingFieldSchema>;

/**
 * Detection finding referencing an element and field/span without storing raw PII.
 */
export const FindingSchema = z.object({
  elementId: z.string().min(1),
  field: FindingFieldSchema,
  start: z.number().int().nonnegative().optional(),
  end: z.number().int().nonnegative().optional(),
  class: PiiClassSchema,
  confidence: z.number().min(0).max(1),
  detector: z.string().min(1),
  layer: z.enum(['structure', 'regex']),
});

export type Finding = z.infer<typeof FindingSchema>;

/** Trust zone derived strictly from destination endpoint hostname. */
export const TrustZoneSchema = z.enum([
  'LOCAL_LOOPBACK',
  'LOCAL_NETWORK',
  'CLOUD_FREE',
  'CLOUD_PAID',
]);

export type TrustZone = z.infer<typeof TrustZoneSchema>;

/** Effective privacy transformation mode selected by policy gate. */
export const PrivacyLevelSchema = z.enum(['strict', 'balanced', 'direct']);

export type PrivacyLevel = z.infer<typeof PrivacyLevelSchema>;

/** Inputs used to compute a destination-gated privacy policy decision. */
export const PolicyPreviewInputSchema = z.object({
  endpointUrl: z.string().min(1),
  isPaidTier: z.boolean().optional(),
  trustedLanHosts: z.array(z.string()).optional(),
  privacyLevelOverride: PrivacyLevelSchema.optional(),
  keepSecretRefs: z.boolean().optional(),
  allowDegradedMode: z.boolean().optional(),
  customPatterns: z.array(CustomPatternRuleSchema).optional(),
  simulateDetectorFailure: z.boolean().optional(),
});

export type PolicyPreviewInput = z.infer<typeof PolicyPreviewInputSchema>;

/** Computed policy gate decision governing detection and redaction. */
export const PolicyDecisionSchema = z.object({
  trustZone: TrustZoneSchema,
  privacyLevel: PrivacyLevelSchema,
  maskAllInputs: z.boolean(),
  runDetectors: z.boolean(),
  keepSecretRefs: z.boolean(),
  allowDegradedMode: z.boolean(),
  blockOnDetectorFailure: z.boolean(),
  forceStructureOnly: z.boolean(),
  reason: z.string().min(1),
});

export type PolicyDecision = z.infer<typeof PolicyDecisionSchema>;

/** Presence indicator for input values without exposing raw content. */
export const ValueStateSchema = z.enum(['empty', 'filled']);

export type ValueState = z.infer<typeof ValueStateSchema>;

/** Redacted element safe to include in sanitized observations. */
export const SanitizedElementSchema = z.object({
  id: z.string().min(1),
  frameId: z.number().int().nonnegative(),
  role: z.string().min(1),
  tag: z.string().min(1),
  name: z.string(),
  label: z.string().optional(),
  text: z.string().optional(),
  value: z.string().optional(),
  valueState: ValueStateSchema.optional(),
  placeholder: z.string().optional(),
  inputType: z.string().optional(),
  autocomplete: z.string().optional(),
  fieldName: z.string().optional(),
  state: ElementStateSchema,
  bbox: BBoxSchema,
  visible: z.boolean(),
  interactive: z.boolean(),
  fingerprint: z.string().min(1),
  source: z.enum(['dom', 'vision']),
});

export type SanitizedElement = z.infer<typeof SanitizedElementSchema>;

/** Complete policy-gated observation and formatted payload ready for reasoning. */
export const SanitizedObsSchema = z.object({
  url: z.string(),
  title: z.string(),
  timestamp: z.number().nonnegative(),
  viewport: ViewportSchema,
  frames: z.array(FrameInfoSchema),
  elements: z.array(SanitizedElementSchema),
  hash: z.string(),
  privacyLevel: PrivacyLevelSchema,
  trustZone: TrustZoneSchema,
  downgradedToStructureOnly: z.boolean(),
  redactionCount: z.number().int().nonnegative(),
  promptText: z.string(),
  estimatedTokens: z.number().int().nonnegative(),
  notes: z.array(z.string()),
});

export type SanitizedObs = z.infer<typeof SanitizedObsSchema>;

/** Summary of privacy detector findings without exposing raw values. */
export const FindingsSummarySchema = z.object({
  totalFindings: z.number().int().nonnegative(),
  uniqueMaskedValues: z.number().int().nonnegative(),
  countsByClass: z.array(
    z.object({
      class: PiiClassSchema,
      count: z.number().int().nonnegative(),
    }),
  ),
  failedDetectors: z.array(z.string()),
  downgradedToStructureOnly: z.boolean(),
  blocked: z.boolean(),
});

export type FindingsSummary = z.infer<typeof FindingsSummarySchema>;

export function parseFinding(input: unknown): Finding {
  return FindingSchema.parse(input);
}

export function parsePolicyPreviewInput(input: unknown): PolicyPreviewInput {
  return PolicyPreviewInputSchema.parse(input);
}

export function parsePolicyDecision(input: unknown): PolicyDecision {
  return PolicyDecisionSchema.parse(input);
}

export function parseSanitizedObs(input: unknown): SanitizedObs {
  return SanitizedObsSchema.parse(input);
}

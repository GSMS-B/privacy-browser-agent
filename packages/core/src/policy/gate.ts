import {
  PolicyDecisionSchema,
  type PolicyDecision,
  type PolicyPreviewInput,
  type PrivacyLevel,
} from '../contracts/privacy';
import { classifyTrustZone } from './trust-zone';

export interface EvaluatePolicyGateInput extends PolicyPreviewInput {
  detectorFailed?: boolean;
}

/**
 * Computes the destination-gated privacy policy decision for an outbound observation.
 */
export function evaluatePolicyGate(input: EvaluatePolicyGateInput): PolicyDecision {
  const { trustZone, isTrustedLanHost } = classifyTrustZone(input.endpointUrl, {
    isPaidTier: input.isPaidTier,
    trustedLanHosts: input.trustedLanHosts,
  });

  let privacyLevel: PrivacyLevel;
  let reason: string;

  if (trustZone === 'LOCAL_LOOPBACK') {
    privacyLevel = input.privacyLevelOverride ?? 'direct';
    reason = `Loopback destination (${trustZone}) defaults to Direct mode with secret references kept ON.`;
  } else if (trustZone === 'LOCAL_NETWORK') {
    if (isTrustedLanHost) {
      privacyLevel = input.privacyLevelOverride ?? 'balanced';
      reason = `User-trusted LAN host (${trustZone}) uses ${privacyLevel} mode.`;
    } else {
      // Untrusted LAN hosts fail closed to strict regardless of permissive overrides.
      privacyLevel = 'strict';
      reason = `Untrusted LAN destination (${trustZone}) enforces Strict mode until explicitly trusted.`;
    }
  } else if (trustZone === 'CLOUD_PAID') {
    privacyLevel = input.privacyLevelOverride ?? 'balanced';
    reason = `Paid cloud destination (${trustZone}) uses ${privacyLevel} mode.`;
  } else {
    privacyLevel = input.privacyLevelOverride ?? 'strict';
    reason = `Free/unknown cloud destination (${trustZone}) enforces ${privacyLevel} mode.`;
  }

  const keepSecretRefs = privacyLevel === 'direct' ? (input.keepSecretRefs ?? true) : true;
  const allowDegradedMode = Boolean(input.allowDegradedMode);
  const detectorFailed = Boolean(input.detectorFailed || input.simulateDetectorFailure);
  const requiresCloudBlock =
    trustZone === 'CLOUD_FREE' ||
    trustZone === 'CLOUD_PAID' ||
    (trustZone === 'LOCAL_NETWORK' && !isTrustedLanHost);
  const blockOnDetectorFailure = detectorFailed && requiresCloudBlock && !allowDegradedMode;
  const forceStructureOnly = detectorFailed && !blockOnDetectorFailure;
  const maskAllInputs = privacyLevel === 'strict';
  const runDetectors = privacyLevel !== 'direct' || keepSecretRefs;

  return PolicyDecisionSchema.parse({
    trustZone,
    privacyLevel,
    maskAllInputs,
    runDetectors,
    keepSecretRefs,
    allowDegradedMode,
    blockOnDetectorFailure,
    forceStructureOnly,
    reason,
  });
}

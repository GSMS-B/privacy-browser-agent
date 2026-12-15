import { describe, expect, it } from 'vitest';
import { classifyTrustZone } from './trust-zone';
import { evaluatePolicyGate } from './gate';

describe('classifyTrustZone', () => {
  it('treats exact loopback hosts as LOCAL_LOOPBACK', () => {
    expect(classifyTrustZone('http://localhost:1234/v1').trustZone).toBe('LOCAL_LOOPBACK');
    expect(classifyTrustZone('http://127.0.0.1:11434/v1').trustZone).toBe('LOCAL_LOOPBACK');
    expect(classifyTrustZone('http://[::1]:8080/v1').trustZone).toBe('LOCAL_LOOPBACK');
  });

  it('never treats spoofy or LAN hosts as LOCAL_LOOPBACK', () => {
    expect(classifyTrustZone('https://localhost.attacker.test/v1').trustZone).toBe('CLOUD_FREE');
    expect(classifyTrustZone('http://192.168.1.42:1234/v1').trustZone).toBe('LOCAL_NETWORK');
    expect(classifyTrustZone('http://10.0.0.5:8000/v1').trustZone).toBe('LOCAL_NETWORK');
    expect(classifyTrustZone('http://172.16.4.9:11434/v1').trustZone).toBe('LOCAL_NETWORK');
    expect(classifyTrustZone('http://gpu-box.local:8080/v1').trustZone).toBe('LOCAL_NETWORK');
  });

  it('distinguishes CLOUD_FREE vs CLOUD_PAID and fails closed on invalid URLs', () => {
    expect(classifyTrustZone('https://api.groq.com/openai/v1').trustZone).toBe('CLOUD_FREE');
    expect(classifyTrustZone('https://api.openai.com/v1', { isPaidTier: true }).trustZone).toBe(
      'CLOUD_PAID',
    );
    expect(classifyTrustZone('not-a-valid-url').trustZone).toBe('CLOUD_FREE');
  });
});

describe('evaluatePolicyGate', () => {
  it('defaults LOCAL_LOOPBACK to direct with keepSecretRefs enabled', () => {
    const decision = evaluatePolicyGate({
      endpointUrl: 'http://localhost:1234/v1',
    });

    expect(decision.trustZone).toBe('LOCAL_LOOPBACK');
    expect(decision.privacyLevel).toBe('direct');
    expect(decision.keepSecretRefs).toBe(true);
    expect(decision.maskAllInputs).toBe(false);
    expect(decision.runDetectors).toBe(true);
  });

  it('forces strict mode for untrusted LOCAL_NETWORK hosts even if override asks for direct', () => {
    const untrusted = evaluatePolicyGate({
      endpointUrl: 'http://192.168.1.25:1234/v1',
      privacyLevelOverride: 'direct',
    });
    expect(untrusted.trustZone).toBe('LOCAL_NETWORK');
    expect(untrusted.privacyLevel).toBe('strict');
    expect(untrusted.maskAllInputs).toBe(true);

    const trusted = evaluatePolicyGate({
      endpointUrl: 'http://192.168.1.25:1234/v1',
      trustedLanHosts: ['192.168.1.25'],
      privacyLevelOverride: 'balanced',
    });
    expect(trusted.trustZone).toBe('LOCAL_NETWORK');
    expect(trusted.privacyLevel).toBe('balanced');
    expect(trusted.maskAllInputs).toBe(false);
  });

  it('defaults CLOUD_FREE to strict and CLOUD_PAID to balanced, and forces structure-only on detector failure', () => {
    const free = evaluatePolicyGate({ endpointUrl: 'https://openrouter.ai/api/v1' });
    expect(free.trustZone).toBe('CLOUD_FREE');
    expect(free.privacyLevel).toBe('strict');
    expect(free.maskAllInputs).toBe(true);

    const paid = evaluatePolicyGate({
      endpointUrl: 'https://api.openai.com/v1',
      isPaidTier: true,
    });
    expect(paid.trustZone).toBe('CLOUD_PAID');
    expect(paid.privacyLevel).toBe('balanced');
    expect(paid.maskAllInputs).toBe(false);

    const failed = evaluatePolicyGate({
      endpointUrl: 'http://localhost:1234/v1',
      detectorFailed: true,
    });
    expect(failed.forceStructureOnly).toBe(true);
    expect(failed.blockOnDetectorFailure).toBe(false);

    const cloudFailedDefault = evaluatePolicyGate({
      endpointUrl: 'https://api.openai.com/v1',
      isPaidTier: true,
      detectorFailed: true,
    });
    expect(cloudFailedDefault.blockOnDetectorFailure).toBe(true);

    const cloudFailedDegraded = evaluatePolicyGate({
      endpointUrl: 'https://api.openai.com/v1',
      isPaidTier: true,
      detectorFailed: true,
      allowDegradedMode: true,
    });
    expect(cloudFailedDegraded.blockOnDetectorFailure).toBe(false);
    expect(cloudFailedDegraded.forceStructureOnly).toBe(true);
  });

  it('allows Direct mode keepSecretRefs=false when explicitly disabled', () => {
    const off = evaluatePolicyGate({
      endpointUrl: 'http://localhost:1234/v1',
      keepSecretRefs: false,
    });
    expect(off.privacyLevel).toBe('direct');
    expect(off.keepSecretRefs).toBe(false);
    expect(off.runDetectors).toBe(false);
  });
});

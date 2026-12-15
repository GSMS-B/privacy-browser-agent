import { describe, expect, it } from 'vitest';
import type { Element, PageSnapshot } from '../contracts/snapshot';
import { evaluatePolicyGate } from '../policy/gate';
import { PRIVACY_DETECTORS } from './registry';
import { runDetectorsFailClosed } from './pipeline';
import { redactSnapshot } from './redactor';
import type { PrivacyDetector } from './types';

declare function setTimeout(handler: () => void, timeout?: number): unknown;

function makeElement(overrides: Partial<Element>): Element {
  return {
    id: 'e1',
    frameId: 0,
    role: 'textbox',
    tag: 'input',
    name: 'Field',
    state: {},
    bbox: { x: 10, y: 10, width: 200, height: 32 },
    visible: true,
    interactive: true,
    fingerprint: 'input|textbox|Field|0|form',
    source: 'dom',
    ...overrides,
  };
}

function makeSnapshot(elements: Element[]): PageSnapshot {
  return {
    url: 'https://example.com/checkout',
    title: 'Checkout',
    timestamp: 1700000000000,
    viewport: { width: 1280, height: 720, scrollX: 0, scrollY: 0 },
    frames: [
      {
        frameId: 0,
        url: 'https://example.com/checkout',
        origin: 'https://example.com',
        isTop: true,
      },
    ],
    elements,
    hash: 'test1234',
  };
}

describe('Phase 3 privacy detectors', () => {
  it('detects structure rules across input types, autocomplete tokens, and field names', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        name: 'Password',
        inputType: 'password',
        value: 'SuperSecret!99',
      }),
      makeElement({
        id: 'e2',
        name: 'Card',
        autocomplete: 'cc-number',
        value: '4111 1111 1111 1111',
      }),
      makeElement({
        id: 'e3',
        name: 'One time verification code',
        autocomplete: 'one-time-code',
        value: '849201',
      }),
      makeElement({
        id: 'e4',
        name: 'Email address',
        inputType: 'email',
        value: 'canary.user@example.org',
      }),
      makeElement({
        id: 'e5',
        name: 'Mobile',
        inputType: 'tel',
        fieldName: 'phone_number',
        value: '+91 98765 43210',
      }),
    ]);

    const { findings, downgradedToStructureOnly } = await runDetectorsFailClosed(snap);
    expect(downgradedToStructureOnly).toBe(false);
    expect(findings.some((f) => f.elementId === 'e1' && f.class === 'PASSWORD')).toBe(true);
    expect(findings.some((f) => f.elementId === 'e2' && f.class === 'CARD')).toBe(true);
    expect(findings.some((f) => f.elementId === 'e3' && f.class === 'OTP')).toBe(true);
    expect(findings.some((f) => f.elementId === 'e4' && f.class === 'EMAIL')).toBe(true);
    expect(findings.some((f) => f.elementId === 'e5' && f.class === 'PHONE')).toBe(true);
  });

  it('detects email, +91/US phone, Luhn card, Verhoeff Aadhaar, and PAN while rejecting invalid checksums', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        role: 'text',
        tag: 'p',
        interactive: false,
        name: 'Contact line',
        text: 'Contact: canary.alpha@example.com or +91 98765 43210',
      }),
      makeElement({
        id: 'e2',
        role: 'text',
        tag: 'p',
        interactive: false,
        name: 'Luhn sample',
        text: 'Valid 4111-1111-1111-1111 vs invalid checksum 4111-1111-1111-1112',
      }),
      makeElement({
        id: 'e3',
        role: 'text',
        tag: 'p',
        interactive: false,
        name: 'Verhoeff sample',
        text: 'Valid 2345 6789 0124 vs invalid checksum 2345 6789 0125 vs leading zero 0345 6789 0124',
      }),
      makeElement({
        id: 'e4',
        role: 'text',
        tag: 'p',
        interactive: false,
        name: 'PAN line',
        text: 'PAN ABCDE1234F issued on 2026-12-14 order #998877',
      }),
    ]);

    const { findings } = await runDetectorsFailClosed(snap);
    const regexFindings = findings.filter((f) => f.layer === 'regex');

    expect(regexFindings.filter((f) => f.class === 'EMAIL')).toHaveLength(1);
    expect(regexFindings.filter((f) => f.class === 'PHONE')).toHaveLength(1);

    const cardFindings = regexFindings.filter((f) => f.class === 'CARD');
    expect(cardFindings).toHaveLength(1);

    const aadhaarFindings = regexFindings.filter((f) => f.class === 'AADHAAR');
    expect(aadhaarFindings).toHaveLength(1);

    const panFindings = regexFindings.filter((f) => f.class === 'PAN');
    expect(panFindings).toHaveLength(1);
  });

  it('registers every detector as one registry entry', () => {
    expect(PRIVACY_DETECTORS.length).toBeGreaterThanOrEqual(11);
    const ids = new Set(PRIVACY_DETECTORS.map((d) => d.id));
    expect(ids.size).toBe(PRIVACY_DETECTORS.length);
  });

  it('detects Indian government and financial PII (UPI, IFSC, vehicle RC, driving licence, voter ID, passport, bank/DOB structure)', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Pay info',
        text: 'UPI asha.rao@okicici | IFSC SBIN0001234 | Vehicle AP 39 CD 4567 | Invalid XX12AB1234',
      }),
      makeElement({
        id: 'e2',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Gov IDs',
        text: 'DL MH14 20110062821 | Voter ID XYZ1234567 | Order #T1024',
      }),
      makeElement({
        id: 'e3',
        name: 'Passport Number',
        fieldName: 'passport_no',
        value: 'Z9876543',
      }),
      makeElement({
        id: 'e4',
        name: 'Date of Birth',
        fieldName: 'dob',
        value: '1999-05-14',
      }),
      makeElement({
        id: 'e5',
        name: 'Bank Account Number',
        fieldName: 'account_number',
        value: '004512345678',
      }),
    ]);

    const { findings } = await runDetectorsFailClosed(snap);
    expect(findings.filter((f) => f.class === 'UPI')).toHaveLength(1);
    expect(findings.filter((f) => f.class === 'IFSC')).toHaveLength(1);
    expect(findings.filter((f) => f.class === 'VEHICLE')).toHaveLength(1);
    expect(findings.filter((f) => f.class === 'DL')).toHaveLength(1);
    expect(findings.filter((f) => f.class === 'VOTER_ID')).toHaveLength(1);
    expect(findings.some((f) => f.elementId === 'e3' && f.class === 'PASSPORT')).toBe(true);
    expect(findings.some((f) => f.elementId === 'e4' && f.class === 'DOB')).toBe(true);
    expect(findings.some((f) => f.elementId === 'e5' && f.class === 'BANK_ACCOUNT')).toBe(true);
  });
});

describe('Phase 3 redactor and fail-closed pipeline', () => {
  it('assigns deterministic typed placeholders and enforces strict default-deny with valueState', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        name: 'Primary Email',
        inputType: 'email',
        value: 'same.canary@example.com',
      }),
      makeElement({
        id: 'e2',
        name: 'Confirm Email',
        inputType: 'email',
        value: 'same.canary@example.com',
      }),
      makeElement({
        id: 'e3',
        name: 'Freeform Note',
        inputType: 'text',
        value: 'Custom secret note value',
      }),
      makeElement({
        id: 'e4',
        name: 'Coupon',
        inputType: 'text',
        value: '',
      }),
    ]);

    const policy = evaluatePolicyGate({ endpointUrl: 'https://api.groq.com/openai/v1' });
    const { findings, downgradedToStructureOnly } = await runDetectorsFailClosed(snap);
    const { sanitizedObs, vaultEntries } = redactSnapshot({
      snapshot: snap,
      policy,
      findings,
      downgradedToStructureOnly,
    });

    expect(sanitizedObs.elements[0]?.value).toBe('[EMAIL_1]');
    expect(sanitizedObs.elements[1]?.value).toBe('[EMAIL_1]');
    expect(sanitizedObs.elements[0]?.valueState).toBe('filled');
    expect(sanitizedObs.elements[2]?.value).toBe('[VALUE_1]');
    expect(sanitizedObs.elements[2]?.valueState).toBe('filled');
    expect(sanitizedObs.elements[3]?.value).toBeUndefined();
    expect(sanitizedObs.elements[3]?.valueState).toBe('empty');

    expect(sanitizedObs.promptText).not.toContain('same.canary@example.com');
    expect(sanitizedObs.promptText).not.toContain('Custom secret note value');
    expect(sanitizedObs.promptText).toContain('[EMAIL_1]');
    expect(sanitizedObs.promptText).toContain('value_state=filled');
    expect(sanitizedObs.promptText).toContain('value_state=empty');

    expect(vaultEntries['[EMAIL_1]']).toBe('same.canary@example.com');
    expect(vaultEntries['[VALUE_1]']).toBe('Custom secret note value');
  });

  it('keeps secret references ON in Direct mode for passwords/cards while passing ordinary values', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        name: 'Search query',
        inputType: 'text',
        value: 'wireless mouse',
      }),
      makeElement({
        id: 'e2',
        name: 'Password',
        inputType: 'password',
        value: 'hunter2-canary',
      }),
    ]);

    const policy = evaluatePolicyGate({ endpointUrl: 'http://localhost:1234/v1' });
    const { findings, downgradedToStructureOnly } = await runDetectorsFailClosed(snap);
    const { sanitizedObs } = redactSnapshot({
      snapshot: snap,
      policy,
      findings,
      downgradedToStructureOnly,
    });

    expect(sanitizedObs.elements[0]?.value).toBe('wireless mouse');
    expect(sanitizedObs.elements[1]?.value).toBe('[PASSWORD_1]');
    expect(sanitizedObs.promptText).toContain('wireless mouse');
    expect(sanitizedObs.promptText).not.toContain('hunter2-canary');
  });

  it('fails closed to structure-only when any detector throws or times out', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        name: 'Email',
        value: 'leak.canary@example.com',
      }),
      makeElement({
        id: 'e2',
        role: 'text',
        tag: 'p',
        interactive: false,
        name: 'Inline Aadhaar 2345 6789 0124 inside text',
        text: 'Inline Aadhaar 2345 6789 0124 inside text',
      }),
    ]);

    const throwingDetector: PrivacyDetector = {
      id: 'boom',
      layer: 'regex',
      detect() {
        throw new Error('Detector crashed');
      },
    };
    const slowDetector: PrivacyDetector = {
      id: 'slow',
      layer: 'regex',
      async detect() {
        return new Promise((resolve) => setTimeout(() => resolve([]), 500));
      },
    };

    const throwRes = await runDetectorsFailClosed(snap, { detectors: [throwingDetector] });
    expect(throwRes.downgradedToStructureOnly).toBe(true);
    expect(throwRes.failedDetectors).toContain('boom');

    const timeoutRes = await runDetectorsFailClosed(snap, {
      detectors: [slowDetector],
      timeoutMs: 20,
    });
    expect(timeoutRes.downgradedToStructureOnly).toBe(true);
    expect(timeoutRes.failedDetectors).toContain('slow');

    const policy = evaluatePolicyGate({
      endpointUrl: 'https://api.openai.com/v1',
      isPaidTier: true,
    });
    const { sanitizedObs } = redactSnapshot({
      snapshot: snap,
      policy,
      findings: throwRes.findings,
      downgradedToStructureOnly: throwRes.downgradedToStructureOnly,
    });

    expect(sanitizedObs.downgradedToStructureOnly).toBe(true);
    expect(sanitizedObs.promptText).not.toContain('leak.canary@example.com');
    expect(sanitizedObs.promptText).not.toContain('2345 6789 0124');
    expect(JSON.stringify(sanitizedObs)).not.toContain('2345 6789 0124');
    expect(sanitizedObs.elements[0]?.valueState).toBe('filled');
    expect(sanitizedObs.elements[0]?.value).toBeUndefined();
  });

  it('redacts PII from element fingerprints when name contains sensitive data', async () => {
    const snap = makeSnapshot([
      makeElement({
        id: 'e1',
        role: 'td',
        tag: 'td',
        interactive: false,
        name: 'canary.fp@example.com',
        text: 'canary.fp@example.com',
        fingerprint: 'td|td|canary.fp@example.com|0|tr',
      }),
    ]);

    const policy = evaluatePolicyGate({ endpointUrl: 'https://openrouter.ai/api/v1' });
    const { findings, downgradedToStructureOnly } = await runDetectorsFailClosed(snap);
    const { sanitizedObs } = redactSnapshot({
      snapshot: snap,
      policy,
      findings,
      downgradedToStructureOnly,
    });

    expect(JSON.stringify(sanitizedObs)).not.toContain('canary.fp@example.com');
    expect(sanitizedObs.elements[0]?.fingerprint).toBe('td|td|[EMAIL_1]|0|tr');
  });
});

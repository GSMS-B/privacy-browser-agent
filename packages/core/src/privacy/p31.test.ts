import { describe, expect, it } from 'vitest';
import type { Element, PageSnapshot } from '../contracts/snapshot';
import { runDetectorsFailClosed, sanitizeUrl } from './pipeline';
import { sanitizeSnapshotWithGate } from './redactor';
import type { PrivacyDetector } from './types';

function makeEl(overrides: Partial<Element>): Element {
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

function makeSnap(
  elements: Element[],
  url = 'https://example.com/form',
  title = 'Form',
): PageSnapshot {
  return {
    url,
    title,
    timestamp: 1700000000000,
    viewport: { width: 1280, height: 720, scrollX: 0, scrollY: 0 },
    frames: [{ frameId: 0, url, origin: 'https://example.com', isTop: true, title }],
    elements,
    hash: 'h1234567',
  };
}

describe('P3.1 defect fixes', () => {
  it('A1: detects on one canonical field per element and counts unique masked values once', async () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        name: 'Card Number',
        autocomplete: 'cc-number',
        value: '4111 1111 1111 1111',
      }),
      makeEl({
        id: 'e2',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Contact alice@example.org or +91 98765 43210 or +1 (555) 234-5678.',
        text: 'Contact alice@example.org or +91 98765 43210 or +1 (555) 234-5678.',
      }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    // 1 card + 1 email + 2 phones = 4 unique masked values
    expect(res.sanitizedObs?.redactionCount).toBe(4);
    expect(res.findingsSummary.uniqueMaskedValues).toBe(4);
    expect(res.sanitizedObs?.elements[1]?.name).toBe(
      'Contact [EMAIL_1] or [PHONE_1] or [PHONE_2].',
    );
    expect(res.sanitizedObs?.elements[1]?.text).toBe(
      'Contact [EMAIL_1] or [PHONE_1] or [PHONE_2].',
    );
  });

  it('A2: sanitizes file:// URLs, http query values/fragments/path IDs, frames[].url, and page titles', async () => {
    expect(
      sanitizeUrl('file:///C:/Users/memor/Videos/Privacy%20Browser/fixtures/pii/kyc.html'),
    ).toBe('file://<redacted>/kyc.html');
    expect(
      sanitizeUrl(
        'https://shop.example.com/users/alice@example.org/orders/987654321?email=bob@example.com&token=secret123&tab=info#access_token=xyz',
      ),
    ).toBe(
      'https://shop.example.com/users/[EMAIL]/orders/[ID]?email=[REDACTED]&token=[REDACTED]&tab=[REDACTED]',
    );

    const snap = makeSnap(
      [makeEl({ id: 'e1', tag: 'button', role: 'button', name: 'Continue' })],
      'https://mail.example.com/u/alice@example.org?user=bob@example.org&tok=123#frag',
      'Inbox - carol@example.org | Token ghp_1234567890abcdefghij1234567890',
    );
    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    expect(res.sanitizedObs?.url).not.toContain('alice@example.org');
    expect(res.sanitizedObs?.url).not.toContain('bob@example.com');
    expect(res.sanitizedObs?.url).not.toContain('tok=123');
    expect(res.sanitizedObs?.url).toContain('user=[REDACTED]');
    expect(res.sanitizedObs?.frames[0]?.url).not.toContain('alice@example.org');
    expect(res.sanitizedObs?.title).toBe('Inbox - [EMAIL_1] | Token [TOKEN_1]');
  });

  it('A3: labels passwords/tokens/names/addresses semantically and reserves [VALUE_n] for unlabelled strict inputs', async () => {
    const snap = makeSnap([
      makeEl({ id: 'e1', name: 'Display Name', fieldName: 'display_name', value: 'Asha Canary' }),
      makeEl({ id: 'e2', name: 'Password', inputType: 'password', value: 'Pass!1234' }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    expect(res.sanitizedObs?.elements[0]?.value).toBe('[VALUE_1]');
    expect(res.sanitizedObs?.elements[1]?.value).toBe('[PASSWORD_1]');
  });

  it('assigns semantic payment placeholders (CARD, CARD_EXPIRY, CVV) even when CVV uses inputType=password', async () => {
    const snap = makeSnap([
      makeEl({ id: 'e1', name: 'Card Number', value: '4111 1111 1111 1111' }),
      makeEl({ id: 'e2', name: 'MM / YY', value: '10 / 38' }),
      makeEl({ id: 'e3', name: 'CVV', inputType: 'password', value: '639' }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    expect(res.sanitizedObs?.elements[0]?.value).toBe('[CARD_1]');
    expect(res.sanitizedObs?.elements[1]?.value).toBe('[CARD_EXPIRY_1]');
    expect(res.sanitizedObs?.elements[2]?.value).toBe('[CVV_1]');
  });

  it('masks Flipkart-style Deliver to block (name, postal address, phone) while keeping HOME badge and buttons', async () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        role: 'div',
        tag: 'div',
        interactive: false,
        name: 'Deliver to:',
        text: 'Deliver to:',
      }),
      makeEl({
        id: 'e2',
        role: 'div',
        tag: 'div',
        interactive: false,
        name: 'Asha Canary',
        text: 'Asha Canary',
      }),
      makeEl({
        id: 'e3',
        role: 'span',
        tag: 'span',
        interactive: false,
        name: 'HOME',
        text: 'HOME',
      }),
      makeEl({
        id: 'e4',
        role: 'div',
        tag: 'div',
        interactive: false,
        name: 'Lotus Park, Temple Road, Gandhi Nagar, Vizag 535002',
        text: 'Lotus Park, Temple Road, Gandhi Nagar, Vizag 535002',
      }),
      makeEl({
        id: 'e5',
        role: 'div',
        tag: 'div',
        interactive: false,
        name: '9876543210',
        text: '9876543210',
      }),
      makeEl({ id: 'e6', role: 'button', tag: 'button', interactive: true, name: 'Change' }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    expect(res.sanitizedObs?.elements[1]?.text).toBe('[NAME_1]');
    expect(res.sanitizedObs?.elements[2]?.text).toBe('HOME');
    expect(res.sanitizedObs?.elements[3]?.text).toBe('[ADDRESS_1]');
    expect(res.sanitizedObs?.elements[4]?.text).toBe('[PHONE_1]');
    expect(res.sanitizedObs?.elements[5]?.name).toBe('Change');
  });

  it('A4: masks checksum-failed card/Aadhaar numbers when a keyword is within 40 chars, but preserves Rs. 1499', async () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'P',
        text: 'Rejected sample card 4111-1111-1111-1112, subtotal Rs. 1499.',
      }),
      makeEl({
        id: 'e2',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'A',
        text: 'Aadhaar typo retry 2345 6789 0125 on Ticket #10429.',
      }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    expect(res.sanitizedObs?.promptText).toContain('[CARD_1]');
    expect(res.sanitizedObs?.promptText).not.toContain('4111-1111-1111-1112');
    expect(res.sanitizedObs?.promptText).toContain('Rs. 1499');
    expect(res.sanitizedObs?.promptText).toContain('[AADHAAR_1]');
    expect(res.sanitizedObs?.promptText).not.toContain('2345 6789 0125');
    expect(res.sanitizedObs?.promptText).toContain('Ticket #10429');
  });

  it('A5: masks sensitive th->td, dt->dd, and Label: value pairs even without regex matches', async () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        role: 'th',
        tag: 'th',
        interactive: false,
        name: 'Full Name',
        text: 'Full Name',
      }),
      makeEl({
        id: 'e2',
        role: 'td',
        tag: 'td',
        interactive: false,
        name: 'Asha Canary',
        text: 'Asha Canary',
      }),
      makeEl({
        id: 'e3',
        role: 'dt',
        tag: 'dt',
        interactive: false,
        name: 'Home Address',
        text: 'Home Address',
      }),
      makeEl({
        id: 'e4',
        role: 'dd',
        tag: 'dd',
        interactive: false,
        name: '42 MG Road, Vizag',
        text: '42 MG Road, Vizag',
      }),
      makeEl({
        id: 'e5',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'L',
        text: 'Applicant Name: Ramesh Rao',
      }),
      makeEl({ id: 'e6', role: 'th', tag: 'th', interactive: false, name: 'Price', text: 'Price' }),
      makeEl({
        id: 'e7',
        role: 'td',
        tag: 'td',
        interactive: false,
        name: 'Rs. 1499',
        text: 'Rs. 1499',
      }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    expect(res.sanitizedObs?.elements[1]?.text).toBe('[NAME_1]');
    expect(res.sanitizedObs?.elements[3]?.text).toBe('[ADDRESS_1]');
    expect(res.sanitizedObs?.elements[4]?.text).toBe('Applicant Name: [NAME_2]');
    expect(res.sanitizedObs?.elements[6]?.text).toBe('Rs. 1499');
  });

  it('A6: blocks outbound CLOUD_* sends on detector failure by default; keeps role/interactive/state only in allowDegradedMode', async () => {
    const crash: PrivacyDetector = {
      id: 'crash',
      layer: 'regex',
      detect() {
        throw new Error('boom');
      },
    };
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        role: 'button',
        tag: 'div',
        interactive: true,
        name: 'Log In',
        state: { disabled: false },
      }),
      makeEl({ id: 'e2', name: 'Email', value: 'alice@example.org' }),
    ]);

    const blockedRes = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
      detectors: [crash],
    });
    expect(blockedRes.blocked).toBe(true);
    expect(blockedRes.blockReason).toMatch(/detector/i);
    expect(blockedRes.sanitizedObs).toBeUndefined();

    const degradedRes = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1', allowDegradedMode: true },
      detectors: [crash],
    });
    expect(degradedRes.blocked).toBe(false);
    expect(degradedRes.sanitizedObs?.downgradedToStructureOnly).toBe(true);
    expect(degradedRes.sanitizedObs?.elements[0]?.role).toBe('button');
    expect(degradedRes.sanitizedObs?.elements[0]?.interactive).toBe(true);
    expect(degradedRes.sanitizedObs?.elements[1]?.valueState).toBe('filled');
    expect(degradedRes.sanitizedObs?.promptText).not.toContain('alice@example.org');
  });

  it('A7 & A9: resets counters when vault is empty and allows Direct mode Off', async () => {
    const snap = makeSnap([
      makeEl({ id: 'e1', name: 'Password', inputType: 'password', value: 'Secret!9' }),
    ]);
    const r1 = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });
    const r2 = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });
    expect(r1.sanitizedObs?.elements[0]?.value).toBe('[PASSWORD_1]');
    expect(r2.sanitizedObs?.elements[0]?.value).toBe('[PASSWORD_1]');

    const directOff = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'http://localhost:1234/v1', keepSecretRefs: false },
    });
    expect(directOff.sanitizedObs?.elements[0]?.value).toBe('Secret!9');
  });
});

describe('P3.1 complete detector suite (positive + negative + context rules)', () => {
  it('covers Indian IDs, financial tokens, DOB, IPv4, SSN, autocomplete, and custom patterns without breaking decoys', async () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Govt IDs',
        text: 'Voter XYZ1234567 | DL MH14 20110062821 | Car AP 39 CD 4567 & 22 BH 1234 AB | Passport Z9876543',
      }),
      makeEl({
        id: 'e2',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Financial',
        text: 'UPI asha@okicici | IFSC SBIN0001234 | A/C 00451234567890 | GSTIN 27AABCU9603R1ZM | TAN BLRA12345B',
      }),
      makeEl({
        id: 'e3',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'DOB 1999-05-14 | IP 192.168.10.25 | Key sk-1234567890abcdefghij | VID 2345 6789 0123 4567 | ABHA 12-3456-7890-1234 | UAN 100900123456 | PRAN 110022334455 | SSN 123-45-6789 | Roll ROLL-240199',
        text: 'DOB 1999-05-14 | IP 192.168.10.25 | Key sk-1234567890abcdefghij | VID 2345 6789 0123 4567 | ABHA 12-3456-7890-1234 | UAN 100900123456 | PRAN 110022334455 | SSN 123-45-6789 | Roll ROLL-240199',
      }),
      makeEl({
        id: 'e4',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Negative decoys',
        text: 'Order #T1234567 | Bad plate XX12AB1234 | Date 2026-12-14 | ISBN 978-0-13-110362-7 | Semver v2.1.4 | Bad SSN 000-12-3456 | Bare 123456789012',
      }),
      makeEl({
        id: 'e5',
        name: 'Given Name',
        autocomplete: 'given-name',
        value: 'Asha',
      }),
      makeEl({
        id: 'e6',
        name: 'Street',
        autocomplete: 'street-address',
        value: '42 MG Road',
      }),
    ]);

    const { findings } = await runDetectorsFailClosed(snap, {
      customPatterns: [{ label: 'ROLL', pattern: 'ROLL-\\d{6}' }],
    });

    const classes = new Set(findings.map((f) => f.class));
    for (const expected of [
      'VOTER_ID',
      'DL',
      'VEHICLE',
      'PASSPORT',
      'UPI',
      'IFSC',
      'BANK_ACCOUNT',
      'GSTIN',
      'TAN',
      'DOB',
      'TOKEN',
      'IPV4',
      'AADHAAR_VID',
      'ABHA',
      'UAN',
      'PRAN',
      'SSN',
      'CUSTOM',
      'NAME',
      'ADDRESS',
    ] as const) {
      expect(classes.has(expected), `Expected class ${expected}`).toBe(true);
    }

    // Negative decoys element e4 must produce 0 findings.
    expect(findings.filter((f) => f.elementId === 'e4')).toHaveLength(0);

    // 12-digit Aadhaar/UAN/PRAN detectors must not slice substrings of VID/ABHA or bleed across `|`.
    const e3Findings = findings.filter((f) => f.elementId === 'e3');
    expect(e3Findings.some((f) => f.class === 'AADHAAR')).toBe(false);
    expect(e3Findings.filter((f) => f.class === 'UAN')).toHaveLength(1);
    expect(e3Findings.filter((f) => f.class === 'PRAN')).toHaveLength(1);
  });

  it('sanitizes frames[0].title when frame.title matches snapshot.title and omits raw subframe titles', async () => {
    const base = makeSnap(
      [makeEl({ id: 'e1', name: 'Continue', role: 'button', tag: 'button' })],
      'https://mail.example.com/inbox',
      'Inbox - secret.user@example.com',
    );
    const snap: PageSnapshot = {
      ...base,
      frames: [
        ...base.frames,
        {
          frameId: 1,
          parentFrameId: 0,
          url: 'https://mail.example.com/sub?email=sub@example.com',
          title: 'Subframe raw.title@example.com',
          origin: 'https://mail.example.com',
          isTop: false,
        },
      ],
    };
    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });
    const serialized = JSON.stringify(res.sanitizedObs);
    expect(serialized).not.toContain('secret.user@example.com');
    expect(serialized).not.toContain('raw.title@example.com');
    expect(serialized).not.toContain('sub@example.com');
    expect(res.sanitizedObs?.frames[0]?.title).toContain('[EMAIL_1]');
  });

  it('ports pii_reference upgrades: Unicode normalization, expanded tokens/PEM, APAAR ID, TG plates, landline/0-mobile, ABHA address, UDYAM, ESIC/CKYC/IMEI/MAC, and relation names while preserving decoys', async () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Unicode',
        text: 'आधार: २३४५ ६७८९ ०१२४ | zero-width 2345\u200b6789\u200b0124 | जन्म: 14/02/1999',
      }),
      makeEl({
        id: 'e2',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Secrets',
        text: '-----BEGIN RSA PRIVATE KEY----- | gsk_abcdefghijklmnopqrstuvwxyz123456 | hf_abcdefghijklmnopqrstuvwxyz123456 | nvapi-abcdefghijklmnopqrstuvwxyz123456 | api_key = abcd1234efgh5678ijkl',
      }),
      makeEl({
        id: 'e3',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'APAAR & IDs',
        text: 'APAAR ID: 4123 5678 9012 | ESIC 12345678901234567 | CKYC 12345678901234 | UDYAM-KA-01-1234567 | IMEI 356938035643809 | MAC 00:1A:2B:3C:4D:5E | ABHA asha.k@abdm',
      }),
      makeEl({
        id: 'e4',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Phones & Plates & Relation Name',
        text: 'Vehicle TG07AB1234 | Mob 09123456789 | Landline 040-23456789 | S/o Ramesh Kumar',
      }),
      makeEl({
        id: 'e5',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'Reference Decoys',
        text: 'APAAR zero 000000000000 | part QWERT5678P shipped | AS 12 people | uuid 550e8400-e29b-41d4-a716-446655440000 | sha 9fceb02d0ae598e95dc970b74767f19372d61af8 | bare 4123 5678 9012',
      }),
    ]);

    const res = await sanitizeSnapshotWithGate({
      snapshot: snap,
      policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
    });

    const p0 = res.sanitizedObs?.elements[0]?.text ?? '';
    expect(p0).toContain('[AADHAAR_1]');
    expect(p0).toContain('[DOB_1]');

    const p1 = res.sanitizedObs?.elements[1]?.text ?? '';
    expect(p1).not.toContain('BEGIN RSA PRIVATE KEY');
    expect(p1).not.toContain('gsk_');
    expect(p1).not.toContain('hf_');
    expect(p1).not.toContain('nvapi-');
    expect(p1).not.toContain('abcd1234efgh5678ijkl');

    const p2 = res.sanitizedObs?.elements[2]?.text ?? '';
    expect(p2).toContain('[APAAR_1]');
    expect(p2).toContain('[ESIC_1]');
    expect(p2).toContain('[CKYC_1]');
    expect(p2).toContain('[UDYAM_1]');
    expect(p2).toContain('[DEVICE_ID_1]');
    expect(p2).toContain('[ABHA_1]');

    const p3 = res.sanitizedObs?.elements[3]?.text ?? '';
    expect(p3).toContain('[VEHICLE_1]');
    expect(p3).toContain('[PHONE_1]');
    expect(p3).toContain('[PHONE_2]');
    expect(p3).toContain('S/o [NAME_1]');

    // Decoys must remain untouched!
    expect(res.sanitizedObs?.elements[4]?.text).toBe(
      'APAAR zero 000000000000 | part QWERT5678P shipped | AS 12 people | uuid 550e8400-e29b-41d4-a716-446655440000 | sha 9fceb02d0ae598e95dc970b74767f19372d61af8 | bare 4123 5678 9012',
    );
  });
});

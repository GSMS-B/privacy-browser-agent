import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JSDOM as JsdomCtor } from 'jsdom';
import {
  PRIVACY_DETECTORS,
  runDetectorsFailClosed,
  sanitizeSnapshotWithGate,
  type CustomPatternRule,
  type PiiClass,
  type PrivacyDetector,
} from '../packages/core/src/index';
import { buildSnapshot } from '../packages/perception-dom/src/index';

interface CanarySpec {
  class: PiiClass;
  value: string;
}

interface FixtureCase {
  name: string;
  file: string;
  url: string;
  canaries: CanarySpec[];
  mustSurvive?: string[];
  urlTitleLeakStrings?: string[];
  customPatterns?: CustomPatternRule[];
}

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = resolve(EVAL_DIR, '../fixtures/pii');
const requireFromDom = createRequire(resolve(EVAL_DIR, '../packages/perception-dom/package.json'));
const { JSDOM } = requireFromDom('jsdom') as { JSDOM: typeof JsdomCtor };

const FIXTURE_CASES: FixtureCase[] = [
  {
    name: 'Indian KYC Form',
    file: 'kyc-indian.html',
    url: 'https://bank-fixture.test/kyc',
    canaries: [
      { class: 'EMAIL', value: 'canary.kyc.01@example.org' },
      { class: 'PHONE', value: '+91 98765 43210' },
      { class: 'AADHAAR', value: '2345 6789 0124' },
      { class: 'PAN', value: 'ABCDE1234F' },
      { class: 'OTP', value: '849201' },
      { class: 'PASSWORD', value: 'KycPass!Canary01' },
      { class: 'AADHAAR', value: '2345 6789 0125' },
    ],
    mustSurvive: ['Ticket #10429', '2026-12-14', '0345 6789 0124'],
  },
  {
    name: 'Payment Checkout',
    file: 'checkout-payment.html',
    url: 'https://shop-fixture.test/checkout',
    canaries: [
      { class: 'CARD', value: '4111 1111 1111 1111' },
      { class: 'CARD_EXPIRY', value: '10 / 38' },
      { class: 'CVV', value: '742' },
      { class: 'EMAIL', value: 'canary.billing.02@example.net' },
      { class: 'PHONE', value: '+91 91234 56789' },
      { class: 'PHONE', value: '+1 (555) 234-5678' },
      { class: 'CARD', value: '4111-1111-1111-1112' },
    ],
    mustSurvive: ['Rs. 1499'],
  },
  {
    name: 'Profile Table',
    file: 'profile-mixed.html',
    url: 'https://profile-fixture.test/account',
    canaries: [
      { class: 'NAME', value: 'Rohan Canary' },
      { class: 'AADHAAR', value: '4912-3456-7893' },
      { class: 'PAN', value: 'QWERT5678P' },
      { class: 'CARD', value: '5500-0000-0000-0004' },
      { class: 'EMAIL', value: 'canary.profile.03@example.in' },
    ],
  },
  {
    name: 'Indian Govt & Financial IDs',
    file: 'indian-gov-ids.html',
    url: 'https://gov-fixture.test/verify',
    canaries: [
      { class: 'DL', value: 'MH14 20110062821' },
      { class: 'VEHICLE', value: 'AP 39 CD 4567' },
      { class: 'VOTER_ID', value: 'XYZ1234567' },
      { class: 'PASSPORT', value: 'Z9876543' },
      { class: 'IFSC', value: 'SBIN0001234' },
      { class: 'UPI', value: 'asha.rao@okicici' },
    ],
    mustSurvive: ['Order #T1024', 'XX12AB1234', 'Ref #9901'],
  },
  {
    name: 'URL, Title, Tokens & Context IDs',
    file: 'url-title-tokens.html',
    url: 'https://app.example.test/users/canary.path@example.net/orders/987654321?email=canary.url@example.org&token=secret_tok_99#frag=secret_frag',
    canaries: [
      { class: 'ADDRESS', value: '42 MG Road, Vizag' },
      { class: 'BANK_ACCOUNT', value: '00451234567890' },
      { class: 'GSTIN', value: '27AABCU9603R1ZM' },
      { class: 'TAN', value: 'BLRA12345B' },
      { class: 'DOB', value: '1999-05-14' },
      { class: 'IPV4', value: '192.168.10.25' },
      {
        class: 'TOKEN',
        value:
          'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMSJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
      },
      { class: 'TOKEN', value: 'sk-proj-1234567890abcdef1234' },
      { class: 'TOKEN', value: 'AIzaSyDummyKey1234567890abcdef' },
      { class: 'AADHAAR_VID', value: '2345 6789 0123 4567' },
      { class: 'APAAR', value: '4123 5678 9012' },
      { class: 'ABHA', value: '12-3456-7890-1234' },
      { class: 'UAN', value: '100900123456' },
      { class: 'PRAN', value: '110022334455' },
      { class: 'ESIC', value: '12345678901234567' },
      { class: 'CKYC', value: '12345678901234' },
      { class: 'UDYAM', value: 'UDYAM-KA-01-1234567' },
      { class: 'DEVICE_ID', value: '00:1A:2B:3C:4D:5E' },
      { class: 'SSN', value: '123-45-6789' },
      { class: 'CUSTOM', value: 'ROLL-240199' },
      { class: 'SECRET', value: 'BlueMango42' },
    ],
    urlTitleLeakStrings: [
      'canary.title@example.com',
      'AKIAIOSFODNN7EXAMPLE',
      'canary.path@example.net',
      'canary.url@example.org',
      'secret_tok_99',
      'secret_frag',
    ],
    customPatterns: [{ label: 'ROLL', pattern: 'ROLL-\\d{6}' }],
  },
  {
    name: 'Must Not Redact Decoys',
    file: 'must-not-redact.html',
    url: 'https://catalog.example.test/items?page=1',
    canaries: [],
    mustSurvive: [
      'Rs. 1499',
      '$49.99',
      'ORD-88291',
      '2026-12-14',
      '14/02/2026',
      '978-0-13-110362-7',
      '1797313189090',
      'v2.1.4',
      'XX12AB1234',
      '000-12-3456',
    ],
  },
];

const ALL_CLASSES: PiiClass[] = [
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
  'GSTIN',
  'UDYAM',
  'TAN',
  'OTP',
  'UPI',
  'IFSC',
  'BANK_ACCOUNT',
  'VEHICLE',
  'DL',
  'VOTER_ID',
  'PASSPORT',
  'DOB',
  'IPV4',
  'DEVICE_ID',
  'ABHA',
  'UAN',
  'PRAN',
  'ESIC',
  'CKYC',
  'SSN',
  'CUSTOM',
  'SECRET',
];

export async function runPrivacyEval(): Promise<{ leakCount: number; failClosedPassed: boolean }> {
  const stats = new Map<PiiClass, { tp: number; fp: number; fn: number }>();
  for (const cls of ALL_CLASSES) {
    stats.set(cls, { tp: 0, fp: 0, fn: 0 });
  }

  let totalCanaries = 0;
  let leakCount = 0;
  let failClosedPassed = true;

  for (const fixture of FIXTURE_CASES) {
    const html = readFileSync(resolve(FIXTURES_DIR, fixture.file), 'utf8');
    const dom = new JSDOM(html, { url: fixture.url });
    const snapshot = buildSnapshot(dom.window.document);

    const detected = await runDetectorsFailClosed(snapshot, {
      customPatterns: fixture.customPatterns,
    });
    const elMap = new Map(snapshot.elements.map((el) => [el.id, el]));

    // Deduplicate structure + regex overlapping hits on the same element value into one logical detection per value.
    const uniqueDetections = new Map<string, { class: PiiClass; matched: string }>();
    for (const f of detected.findings) {
      const el = elMap.get(f.elementId);
      const raw = el?.[f.field];
      if (!raw) continue;
      const matched =
        f.start !== undefined && f.end !== undefined ? raw.slice(f.start, f.end) : raw;
      const key = `${f.elementId}|${f.class}|${matched}`;
      if (!uniqueDetections.has(key)) {
        uniqueDetections.set(key, { class: f.class, matched });
      }
    }

    const expectedRemaining = [...fixture.canaries];
    for (const pred of uniqueDetections.values()) {
      const bucket = stats.get(pred.class)!;
      const matchIdx = expectedRemaining.findIndex(
        (exp) => exp.class === pred.class && exp.value === pred.matched,
      );
      if (matchIdx >= 0) {
        bucket.tp += 1;
        expectedRemaining.splice(matchIdx, 1);
      } else {
        bucket.fp += 1;
        console.error(`FP in ${fixture.name}: class=${pred.class} matched="${pred.matched}"`);
      }
    }
    for (const missed of expectedRemaining) {
      stats.get(missed.class)!.fn += 1;
      console.error(`FN in ${fixture.name}: class=${missed.class} expected="${missed.value}"`);
    }

    // Verify Balanced & Strict sanitized payloads have 0 canary or URL/title leaks and decoys survive.
    for (const policyInput of [
      { endpointUrl: 'https://openrouter.ai/api/v1', customPatterns: fixture.customPatterns },
      {
        endpointUrl: 'https://api.openai.com/v1',
        isPaidTier: true,
        customPatterns: fixture.customPatterns,
      },
    ]) {
      const result = await sanitizeSnapshotWithGate({ snapshot, policyInput });
      if (result.blocked || !result.sanitizedObs) {
        failClosedPassed = false;
        continue;
      }
      const serialized = `${result.sanitizedObs.promptText}\n${JSON.stringify(result.sanitizedObs)}`;
      const isStrict = policyInput.endpointUrl.includes('openrouter');

      for (const canary of fixture.canaries) {
        if (isStrict) totalCanaries += 1;
        if (serialized.includes(canary.value)) {
          leakCount += 1;
          console.error(
            `LEAK in ${fixture.name} (${result.policyDecision.privacyLevel}): class=${canary.class}`,
          );
        }
      }
      for (const secretStr of fixture.urlTitleLeakStrings ?? []) {
        if (isStrict) totalCanaries += 1;
        if (serialized.includes(secretStr)) {
          leakCount += 1;
          console.error(`URL/TITLE LEAK in ${fixture.name}: ${secretStr}`);
        }
      }
      for (const safeStr of fixture.mustSurvive ?? []) {
        if (!serialized.includes(safeStr)) {
          console.error(`OVER-REDACTION in ${fixture.name}: missing safe decoy "${safeStr}"`);
        }
      }
    }

    // Verify fail-closed BLOCK on Cloud default + degraded structure-only when explicitly opted in.
    const crashingDetector: PrivacyDetector = {
      id: 'crashing-test-detector',
      layer: 'regex',
      detect() {
        throw new Error('Simulated crash');
      },
    };
    const blockedRes = await sanitizeSnapshotWithGate({
      snapshot,
      policyInput: { endpointUrl: 'https://api.openai.com/v1', isPaidTier: true },
      detectors: [...PRIVACY_DETECTORS, crashingDetector],
    });
    if (!blockedRes.blocked || blockedRes.sanitizedObs !== undefined) {
      failClosedPassed = false;
    }

    const degradedRes = await sanitizeSnapshotWithGate({
      snapshot,
      policyInput: {
        endpointUrl: 'https://api.openai.com/v1',
        isPaidTier: true,
        allowDegradedMode: true,
      },
      detectors: [...PRIVACY_DETECTORS, crashingDetector],
    });
    if (degradedRes.blocked || !degradedRes.sanitizedObs?.downgradedToStructureOnly) {
      failClosedPassed = false;
    } else {
      const fcSerialized = `${degradedRes.sanitizedObs.promptText}\n${JSON.stringify(degradedRes.sanitizedObs)}`;
      for (const canary of [
        ...fixture.canaries.map((c) => c.value),
        ...(fixture.urlTitleLeakStrings ?? []),
      ]) {
        if (fcSerialized.includes(canary)) {
          failClosedPassed = false;
          leakCount += 1;
        }
      }
    }
  }

  console.log('\n=== Phase 3.1 Privacy Evaluation (fixtures/pii) ===');
  console.log('Class        | TP | FP | FN | Precision | Recall');
  console.log('-------------+----+----+----+-----------+-------');
  for (const cls of ALL_CLASSES) {
    const { tp, fp, fn } = stats.get(cls)!;
    if (tp === 0 && fp === 0 && fn === 0) continue;
    const prec = tp + fp > 0 ? ((tp / (tp + fp)) * 100).toFixed(1) : 'N/A';
    const rec = tp + fn > 0 ? ((tp / (tp + fn)) * 100).toFixed(1) : 'N/A';
    console.log(
      `${cls.padEnd(12)} | ${String(tp).padStart(2)} | ${String(fp).padStart(2)} | ${String(fn).padStart(2)} | ${prec.padStart(8)}% | ${rec.padStart(5)}%`,
    );
  }
  console.log('---------------------------------------------------');
  console.log(`Total canaries checked : ${totalCanaries}`);
  console.log(`Leak count             : ${leakCount}`);
  console.log(`Fail-closed test       : ${failClosedPassed ? 'PASS' : 'FAIL'}`);

  return { leakCount, failClosedPassed };
}

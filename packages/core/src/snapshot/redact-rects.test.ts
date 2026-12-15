import { describe, expect, it } from 'vitest';
import type { Finding, PolicyDecision } from '../contracts/privacy';
import type { Element, PageSnapshot } from '../contracts/snapshot';
import { evaluatePolicyGate } from '../policy/gate';
import { computeRedactedScreenshotRects } from './redact-rects';

function makeEl(overrides: Partial<Element>): Element {
  return {
    id: 'e1',
    frameId: 0,
    role: 'textbox',
    tag: 'input',
    name: 'Field',
    state: {},
    bbox: { x: 10, y: 20, width: 200, height: 30 },
    visible: true,
    interactive: true,
    fingerprint: 'input|textbox|Field|0|form',
    source: 'dom',
    ...overrides,
  };
}

function makeSnap(
  elements: Element[],
  viewportOverrides: Partial<PageSnapshot['viewport']> = {},
): PageSnapshot {
  return {
    url: 'https://example.com/login',
    title: 'Login',
    timestamp: 1700000000000,
    viewport: {
      width: 1000,
      height: 700,
      scrollX: 0,
      scrollY: 0,
      devicePixelRatio: 1,
      ...viewportOverrides,
    },
    frames: [
      { frameId: 0, url: 'https://example.com/login', origin: 'https://example.com', isTop: true },
    ],
    elements,
    hash: 'h1234567',
  };
}

const STRICT_POLICY: PolicyDecision = evaluatePolicyGate({
  endpointUrl: 'https://openrouter.ai/api/v1',
});

const BALANCED_POLICY: PolicyDecision = evaluatePolicyGate({
  endpointUrl: 'https://api.openai.com/v1',
  isPaidTier: true,
});

const DIRECT_OFF_POLICY: PolicyDecision = evaluatePolicyGate({
  endpointUrl: 'http://localhost:1234/v1',
  keepSecretRefs: false,
});

describe('computeRedactedScreenshotRects', () => {
  it('always blacks out password fields even when empty or in Direct Off mode', () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        name: 'Password',
        inputType: 'password',
        value: '',
        bbox: { x: 20, y: 40, width: 180, height: 32 },
      }),
      makeEl({
        id: 'e2',
        name: 'Search',
        inputType: 'text',
        value: 'hello',
        bbox: { x: 20, y: 100, width: 180, height: 32 },
      }),
    ]);
    const rects = computeRedactedScreenshotRects({
      snapshot: snap,
      policyDecision: DIRECT_OFF_POLICY,
      findings: [],
      screenshotSize: { width: 1000, height: 700 },
    });
    expect(rects).toEqual([{ x: 20, y: 40, width: 180, height: 32 }]);
  });

  it('masks filled inputs and finding elements in Strict, and only finding/password elements in Balanced', () => {
    const snap = makeSnap([
      makeEl({
        id: 'e1',
        name: 'Password',
        inputType: 'password',
        value: 'pw',
        bbox: { x: 10, y: 10, width: 100, height: 20 },
      }),
      makeEl({
        id: 'e2',
        name: 'Display Name',
        value: 'Alice',
        bbox: { x: 10, y: 50, width: 100, height: 20 },
      }),
      makeEl({
        id: 'e3',
        name: 'Search Box',
        value: '',
        bbox: { x: 10, y: 90, width: 100, height: 20 },
      }),
      makeEl({
        id: 'e4',
        role: 'p',
        tag: 'p',
        interactive: false,
        name: 'alice@example.com',
        text: 'alice@example.com',
        bbox: { x: 10, y: 130, width: 150, height: 20 },
      }),
    ]);
    const findings: Finding[] = [
      {
        elementId: 'e1',
        field: 'value',
        start: 0,
        end: 2,
        class: 'SECRET',
        confidence: 0.99,
        detector: 'structure',
        layer: 'structure',
      },
      {
        elementId: 'e4',
        field: 'text',
        start: 0,
        end: 17,
        class: 'EMAIL',
        confidence: 0.98,
        detector: 'email',
        layer: 'regex',
      },
    ];

    const strictRects = computeRedactedScreenshotRects({
      snapshot: snap,
      policyDecision: STRICT_POLICY,
      findings,
      screenshotSize: { width: 1000, height: 700 },
    });
    expect(strictRects).toHaveLength(3); // e1 (password), e2 (filled input), e4 (finding); excludes empty e3

    const balancedRects = computeRedactedScreenshotRects({
      snapshot: snap,
      policyDecision: BALANCED_POLICY,
      findings,
      screenshotSize: { width: 1000, height: 700 },
    });
    expect(balancedRects).toHaveLength(2); // e1 (password+finding), e4 (email finding); leaves non-sensitive filled e2
  });

  it('aligns redaction rectangles at 150% zoom + 2x DPR and clips offscreen elements', () => {
    // 1000x700 CSS viewport zoomed at 150% on 2x DPR -> physical screenshot is 3000x2100 (scale = 3.0)
    const snap = makeSnap(
      [
        makeEl({
          id: 'e1',
          name: 'Password',
          inputType: 'password',
          bbox: { x: 100, y: 50, width: 200, height: 30 },
        }),
        makeEl({
          id: 'e2',
          name: 'Offscreen Pw',
          inputType: 'password',
          bbox: { x: 100, y: 900, width: 200, height: 30 },
        }),
      ],
      { devicePixelRatio: 2 },
    );
    const rects = computeRedactedScreenshotRects({
      snapshot: snap,
      policyDecision: STRICT_POLICY,
      findings: [],
      screenshotSize: { width: 3000, height: 2100 },
    });
    expect(rects).toEqual([{ x: 300, y: 150, width: 600, height: 90 }]);
  });
});

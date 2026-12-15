import { describe, expect, it } from 'vitest';
import {
  computeRedactedScreenshotRects,
  evaluatePolicyGate,
  type Element,
  type PageSnapshot,
  type PolicyDecision,
} from '@privacy-agent/core';
import { maskRgbaRectangles } from './screenshot-redactor';

function fillSolidImage(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = 255;
  }
  return buf;
}

describe('maskRgbaRectangles', () => {
  it('blacks out every pixel inside masked rectangles (rgb 0,0,0 alpha 255) while preserving outside pixels', () => {
    const width = 100;
    const height = 60;
    const raw = fillSolidImage(width, height, 240, 120, 45);

    const masked = maskRgbaRectangles(raw, width, height, [
      { x: 10, y: 15, width: 20, height: 10 },
    ]);

    // Source buffer stays unmodified (returns fresh buffer, zero in-place leak surprises).
    expect(raw[0]).toBe(240);

    // Every pixel inside [10..29, 15..24] must be exact black (0, 0, 0, 255).
    for (let y = 15; y < 25; y += 1) {
      for (let x = 10; x < 30; x += 1) {
        const idx = (y * width + x) * 4;
        expect(masked[idx]).toBe(0);
        expect(masked[idx + 1]).toBe(0);
        expect(masked[idx + 2]).toBe(0);
        expect(masked[idx + 3]).toBe(255);
      }
    }

    // Outside pixels retain original color.
    const outsideIdx = (5 * width + 5) * 4;
    expect(masked[outsideIdx]).toBe(240);
    expect(masked[outsideIdx + 1]).toBe(120);
    expect(masked[outsideIdx + 2]).toBe(45);
  });

  it('masks exact zoomed rectangles computed for 150% zoom screenshots', () => {
    const cssViewport = { width: 100, height: 80, scrollX: 0, scrollY: 0, devicePixelRatio: 1 };
    const screenshotSize = { width: 150, height: 120 }; // 150% zoom
    const pwEl: Element = {
      id: 'e1',
      frameId: 0,
      role: 'textbox',
      tag: 'input',
      name: 'Password',
      inputType: 'password',
      value: 'hunter2',
      state: {},
      bbox: { x: 20, y: 10, width: 40, height: 10 },
      visible: true,
      interactive: true,
      fingerprint: 'input|textbox|Password|0|form',
      source: 'dom',
    };
    const snap: PageSnapshot = {
      url: 'https://example.com/login',
      title: 'Login',
      timestamp: 1700000000000,
      viewport: cssViewport,
      frames: [
        {
          frameId: 0,
          url: 'https://example.com/login',
          origin: 'https://example.com',
          isTop: true,
        },
      ],
      elements: [pwEl],
      hash: 'h1234567',
    };
    const policy: PolicyDecision = evaluatePolicyGate({
      endpointUrl: 'https://openrouter.ai/api/v1',
    });

    const rects = computeRedactedScreenshotRects({
      snapshot: snap,
      policyDecision: policy,
      findings: [],
      screenshotSize,
    });
    expect(rects).toEqual([{ x: 30, y: 15, width: 60, height: 15 }]);

    const raw = fillSolidImage(screenshotSize.width, screenshotSize.height, 255, 255, 255);
    const masked = maskRgbaRectangles(raw, screenshotSize.width, screenshotSize.height, rects);

    // Corner inside scaled box (30, 15) and far corner (89, 29) are pure black.
    for (const [px, py] of [
      [30, 15],
      [60, 22],
      [89, 29],
    ]) {
      const idx = (py! * screenshotSize.width + px!) * 4;
      expect(masked[idx]).toBe(0);
      expect(masked[idx + 1]).toBe(0);
      expect(masked[idx + 2]).toBe(0);
      expect(masked[idx + 3]).toBe(255);
    }

    // Immediate pixel outside box (29, 15) and (90, 30) remain white.
    for (const [px, py] of [
      [29, 15],
      [90, 30],
    ]) {
      const idx = (py! * screenshotSize.width + px!) * 4;
      expect(masked[idx]).toBe(255);
    }
  });
});

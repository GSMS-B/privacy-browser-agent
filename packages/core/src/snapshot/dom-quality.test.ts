import { describe, expect, it } from 'vitest';
import type { Element } from '../index';
import { computeDomQuality } from '../index';

function makeBoxElement(
  id: string,
  bbox: { x: number; y: number; width: number; height: number },
  visible = true,
): Element {
  return {
    id,
    frameId: 0,
    role: 'button',
    tag: 'button',
    name: id,
    state: {},
    bbox,
    visible,
    interactive: true,
    fingerprint: `button|button|${id}|0|div`,
    source: 'dom',
  };
}

describe('computeDomQuality', () => {
  const viewport = { width: 1000, height: 800, scrollX: 0, scrollY: 0 };

  it('marks normal content-rich DOM pages with 0 canvases as not canvas-based', () => {
    const elements = [
      makeBoxElement('e1', { x: 0, y: 0, width: 1000, height: 200 }),
      makeBoxElement('e2', { x: 0, y: 200, width: 1000, height: 200 }),
    ];

    const quality = computeDomQuality({ viewport, elements, canvasBboxes: [] });
    expect(quality.canvasCount).toBe(0);
    expect(quality.canvasAreaCoverage).toBe(0);
    expect(quality.visibleAreaCoverage).toBeGreaterThanOrEqual(0.45);
    expect(quality.visibleAreaCoverage).toBeLessThanOrEqual(1);
    expect(quality.likelyCanvasPage).toBe(false);
  });

  it('never exceeds 1.0 visibleAreaCoverage when DOM elements overlap', () => {
    const overlapping = [
      makeBoxElement('e1', { x: 0, y: 0, width: 1000, height: 800 }),
      makeBoxElement('e2', { x: 0, y: 0, width: 1000, height: 800 }),
    ];
    const quality = computeDomQuality({ viewport, elements: overlapping, canvasBboxes: [] });
    expect(quality.visibleAreaCoverage).toBeLessThanOrEqual(1);
  });

  it('flags Google Docs / Canva style pages where large <canvas> dominates despite toolbar DOM', () => {
    const toolbar = [
      makeBoxElement('e1', { x: 0, y: 0, width: 1000, height: 80 }),
      makeBoxElement('e2', { x: 0, y: 80, width: 160, height: 720 }),
    ];
    const canvasBboxes = [{ x: 160, y: 80, width: 840, height: 720 }];

    const quality = computeDomQuality({ viewport, elements: toolbar, canvasBboxes });
    expect(quality.canvasCount).toBe(1);
    expect(quality.canvasAreaCoverage).toBeGreaterThanOrEqual(0.7);
    expect(quality.likelyCanvasPage).toBe(true);
    expect(quality.reason).toContain('canvas');
  });

  it('flags Canva-style multi-canvas editor even when DOM toolbars cover 50% and canvas covers ~11%', () => {
    const toolbar = [
      makeBoxElement('e1', { x: 0, y: 0, width: 1000, height: 60 }),
      makeBoxElement('e2', { x: 0, y: 60, width: 400, height: 740 }),
    ];
    const canvasBboxes = [
      { x: 520, y: 200, width: 320, height: 220 },
      { x: 520, y: 620, width: 100, height: 60 },
      { x: 640, y: 620, width: 100, height: 60 },
    ];

    const quality = computeDomQuality({ viewport, elements: toolbar, canvasBboxes });
    expect(quality.canvasCount).toBe(3);
    expect(quality.canvasAreaCoverage).toBeGreaterThanOrEqual(0.08);
    expect(quality.likelyCanvasPage).toBe(true);
  });
});

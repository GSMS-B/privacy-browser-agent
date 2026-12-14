import { describe, expect, it } from 'vitest';
import {
  computeScreenshotScale,
  cssBboxToScreenshotBbox,
  pageBboxToViewportBbox,
  viewportBboxToPageBbox,
} from '../index';

describe('screenshot coordinate math', () => {
  it('converts between viewport-relative and scroll-offset page coordinates', () => {
    const viewport = { width: 1200, height: 800, scrollX: 40, scrollY: 500, devicePixelRatio: 1 };
    const vpBox = { x: 100, y: 150, width: 200, height: 40 };

    const pageBox = viewportBboxToPageBbox(vpBox, viewport);
    expect(pageBox).toEqual({ x: 140, y: 650, width: 200, height: 40 });

    const roundTrip = pageBboxToViewportBbox(pageBox, viewport);
    expect(roundTrip).toEqual(vpBox);
  });

  it('computes scale accurately for 1x, 2x DPR, and 150% browser zoom', () => {
    const scale1x = computeScreenshotScale(
      { width: 1280, height: 720, scrollX: 0, scrollY: 0, devicePixelRatio: 1 },
      { width: 1280, height: 720 },
    );
    expect(scale1x).toEqual({ scaleX: 1, scaleY: 1 });

    const scale2x = computeScreenshotScale(
      { width: 1280, height: 720, scrollX: 0, scrollY: 0, devicePixelRatio: 2 },
      { width: 2560, height: 1440 },
    );
    expect(scale2x).toEqual({ scaleX: 2, scaleY: 2 });

    // At 150% browser zoom on a 1280x720 CSS layout at 1x OS display, innerWidth shrinks to ~853.33px
    // while captureVisibleTab returns 1280x720 physical pixels -> ratio matches DPR 1.5.
    const scaleZoom150 = computeScreenshotScale(
      { width: 853.333, height: 480, scrollX: 0, scrollY: 0, devicePixelRatio: 1.5 },
      { width: 1280, height: 720 },
    );
    expect(scaleZoom150.scaleX).toBeCloseTo(1.5, 2);
    expect(scaleZoom150.scaleY).toBeCloseTo(1.5, 2);
  });

  it('aligns zoomed + scrolled CSS bboxes into physical screenshot pixels and clips edges', () => {
    const viewport = {
      width: 800,
      height: 600,
      scrollX: 0,
      scrollY: 300,
      devicePixelRatio: 1.5,
    };
    const screenshot = { width: 1200, height: 900 };

    // Viewport-relative element at (100, 200) -> (150, 300) at 1.5x zoom.
    const vpResult = cssBboxToScreenshotBbox(
      { x: 100, y: 200, width: 80, height: 40 },
      viewport,
      screenshot,
    );
    expect(vpResult).toEqual({ x: 150, y: 300, width: 120, height: 60 });

    // Page-absolute element at y=500 when scrollY=300 -> viewport y=200 -> screenshot y=300.
    const absResult = cssBboxToScreenshotBbox(
      { x: 100, y: 500, width: 80, height: 40 },
      viewport,
      screenshot,
      { isPageAbsolute: true },
    );
    expect(absResult).toEqual({ x: 150, y: 300, width: 120, height: 60 });

    // Offscreen element below viewport returns null.
    const offscreen = cssBboxToScreenshotBbox(
      { x: 10, y: 700, width: 100, height: 30 },
      viewport,
      screenshot,
    );
    expect(offscreen).toBeNull();

    // Partially clipped at top edge clamps y to 0 and shrinks height.
    const clipped = cssBboxToScreenshotBbox(
      { x: 10, y: -10, width: 100, height: 30 },
      viewport,
      screenshot,
    );
    expect(clipped).toEqual({ x: 15, y: 0, width: 150, height: 30 });
  });
});

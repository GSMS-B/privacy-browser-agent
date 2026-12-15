import {
  computeRedactedScreenshotRects,
  type BBox,
  type Finding,
  type PageSnapshot,
  type PolicyDecision,
} from '@privacy-agent/core';
import { renderSnapshotOverlay } from './overlay';

/**
 * Returns a fresh RGBA buffer where every pixel inside `rects` is overwritten
 * with solid opaque black (#000000, alpha 255), leaving zero original bytes in masked regions.
 */
export function maskRgbaRectangles(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rects: readonly BBox[],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (width <= 0 || height <= 0 || rects.length === 0) {
    return out;
  }

  for (const rect of rects) {
    const startX = Math.max(0, Math.floor(rect.x));
    const startY = Math.max(0, Math.floor(rect.y));
    const endX = Math.min(width, Math.ceil(rect.x + rect.width));
    const endY = Math.min(height, Math.ceil(rect.y + rect.height));
    for (let y = startY; y < endY; y += 1) {
      const rowOffset = y * width * 4;
      for (let x = startX; x < endX; x += 1) {
        const idx = rowOffset + x * 4;
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 255;
      }
    }
  }

  return out;
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode screenshot PNG for redaction.'));
    img.src = dataUrl;
  });
}

/**
 * Renders a fresh PNG with solid `#000000` black rectangles written directly into a
 * new pixel buffer so original secret pixels never exist inside masked boxes.
 */
export async function redactScreenshot(
  screenshotDataUrl: string,
  snapshot: PageSnapshot,
  policyDecision: PolicyDecision,
  findings: readonly Finding[],
): Promise<string> {
  const img = await loadImage(screenshotDataUrl);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) {
    throw new Error('Could not initialize 2D canvas context for screenshot redaction.');
  }
  srcCtx.drawImage(img, 0, 0);
  const srcImageData = srcCtx.getImageData(0, 0, width, height);

  const rects = computeRedactedScreenshotRects({
    snapshot,
    policyDecision,
    findings,
    screenshotSize: { width, height },
  });
  const maskedPixels = maskRgbaRectangles(srcImageData.data, width, height, rects);

  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.width = width;
  cleanCanvas.height = height;
  const cleanCtx = cleanCanvas.getContext('2d');
  if (!cleanCtx) {
    throw new Error('Could not initialize clean canvas context for screenshot output.');
  }
  const cleanImageData = cleanCtx.createImageData(width, height);
  cleanImageData.data.set(maskedPixels);
  cleanCtx.putImageData(cleanImageData, 0, 0);

  return cleanCanvas.toDataURL('image/png');
}

/** Draws numbered element boxes over an already-redacted screenshot PNG. */
export async function renderRedactedSnapshotOverlay(
  redactedScreenshotDataUrl: string,
  snapshot: PageSnapshot,
): Promise<string> {
  return renderSnapshotOverlay(redactedScreenshotDataUrl, snapshot);
}

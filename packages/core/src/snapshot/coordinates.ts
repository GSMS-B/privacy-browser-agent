import type { BBox, Viewport } from '../contracts/snapshot';

export interface PixelSize {
  width: number;
  height: number;
}

export interface ScreenshotScale {
  scaleX: number;
  scaleY: number;
}

export interface CoordinateTransformOptions {
  /** Set true when input bbox is page-absolute (needs scrollX/scrollY subtracted). */
  isPageAbsolute?: boolean;
}

/** Converts a viewport-relative CSS bbox into page-absolute CSS coordinates. */
export function viewportBboxToPageBbox(bbox: BBox, viewport: Viewport): BBox {
  return {
    x: Number((bbox.x + viewport.scrollX).toFixed(2)),
    y: Number((bbox.y + viewport.scrollY).toFixed(2)),
    width: bbox.width,
    height: bbox.height,
  };
}

/** Converts a page-absolute CSS bbox into viewport-relative CSS coordinates. */
export function pageBboxToViewportBbox(pageBbox: BBox, viewport: Viewport): BBox {
  return {
    x: Number((pageBbox.x - viewport.scrollX).toFixed(2)),
    y: Number((pageBbox.y - viewport.scrollY).toFixed(2)),
    width: pageBbox.width,
    height: pageBbox.height,
  };
}

/**
 * Computes physical-pixel scale factors from CSS viewport to captured screenshot.
 * Deriving scale from screenshotSize / viewport handles both OS DPR and browser zoom (e.g. 150%).
 */
export function computeScreenshotScale(viewport: Viewport, screenshot: PixelSize): ScreenshotScale {
  const fallbackDpr = viewport.devicePixelRatio ?? 1;
  const scaleX = viewport.width > 0 ? screenshot.width / viewport.width : fallbackDpr;
  const scaleY = viewport.height > 0 ? screenshot.height / viewport.height : fallbackDpr;
  return { scaleX, scaleY };
}

/**
 * Maps a CSS-pixel bounding box into physical screenshot pixels, accounting for
 * devicePixelRatio, zoom scaling, and optional scroll offset, then clips to the
 * visible screenshot bounds. Returns null when completely outside the screenshot.
 */
export function cssBboxToScreenshotBbox(
  bbox: BBox,
  viewport: Viewport,
  screenshot: PixelSize,
  options: CoordinateTransformOptions = {},
): BBox | null {
  if (screenshot.width <= 0 || screenshot.height <= 0 || bbox.width <= 0 || bbox.height <= 0) {
    return null;
  }

  const vpBox = options.isPageAbsolute ? pageBboxToViewportBbox(bbox, viewport) : bbox;
  const { scaleX, scaleY } = computeScreenshotScale(viewport, screenshot);

  const rawLeft = vpBox.x * scaleX;
  const rawTop = vpBox.y * scaleY;
  const rawRight = (vpBox.x + vpBox.width) * scaleX;
  const rawBottom = (vpBox.y + vpBox.height) * scaleY;

  const left = Math.max(0, Math.round(rawLeft));
  const top = Math.max(0, Math.round(rawTop));
  const right = Math.min(screenshot.width, Math.round(rawRight));
  const bottom = Math.min(screenshot.height, Math.round(rawBottom));

  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) {
    return null;
  }

  return { x: left, y: top, width, height };
}

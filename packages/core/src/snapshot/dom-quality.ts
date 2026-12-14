import type { BBox, DomQuality, Element, Viewport } from '../contracts/snapshot';

export interface ComputeDomQualityInput {
  viewport: Viewport;
  elements: Element[];
  canvasBboxes: BBox[];
}

const GRID_COLS = 40;
const GRID_ROWS = 24;

/**
 * Estimates non-overlapping coverage share in [0, 1] over the visible viewport
 * using a fixed occupancy grid so overlapping DOM boxes never exceed 1.0.
 */
function measureViewportCoverage(boxes: BBox[], viewport: Viewport): number {
  if (viewport.width <= 0 || viewport.height <= 0 || boxes.length === 0) {
    return 0;
  }

  const totalCells = GRID_COLS * GRID_ROWS;
  const occupied = new Uint8Array(totalCells);
  const cellW = viewport.width / GRID_COLS;
  const cellH = viewport.height / GRID_ROWS;

  for (const box of boxes) {
    if (box.width <= 0 || box.height <= 0) {
      continue;
    }
    const x0 = Math.max(0, Math.floor(box.x / cellW));
    const y0 = Math.max(0, Math.floor(box.y / cellH));
    const x1 = Math.min(GRID_COLS - 1, Math.floor((box.x + box.width - 0.01) / cellW));
    const y1 = Math.min(GRID_ROWS - 1, Math.floor((box.y + box.height - 0.01) / cellH));

    if (x1 < x0 || y1 < y0) {
      continue;
    }
    for (let r = y0; r <= y1; r += 1) {
      const rowOffset = r * GRID_COLS;
      for (let c = x0; c <= x1; c += 1) {
        occupied[rowOffset + c] = 1;
      }
    }
  }

  let hitCount = 0;
  for (let i = 0; i < totalCells; i += 1) {
    if (occupied[i] === 1) {
      hitCount += 1;
    }
  }
  return Number((hitCount / totalCells).toFixed(3));
}

/**
 * Computes DOM quality metrics: visible viewport coverage by DOM elements,
 * <canvas> count & coverage, and a "likely canvas page" flag for apps such as
 * Google Docs and Canva.
 */
export function computeDomQuality(input: ComputeDomQualityInput): DomQuality {
  const visibleDomBoxes = input.elements
    .filter((el) => el.visible && el.source === 'dom')
    .map((el) => el.bbox);

  const visibleAreaCoverage = measureViewportCoverage(visibleDomBoxes, input.viewport);
  const canvasAreaCoverage = measureViewportCoverage(input.canvasBboxes, input.viewport);
  const canvasCount = input.canvasBboxes.length;

  let likelyCanvasPage = false;
  let reason: string | undefined;

  if (canvasAreaCoverage >= 0.1) {
    likelyCanvasPage = true;
    reason = `Likely canvas page: ${canvasCount} <canvas> element(s) cover ${Math.round(canvasAreaCoverage * 100)}% of the viewport.`;
  } else if (canvasCount >= 3 && canvasAreaCoverage >= 0.05) {
    likelyCanvasPage = true;
    reason = `Likely canvas editor: ${canvasCount} <canvas> elements cover ${Math.round(canvasAreaCoverage * 100)}% of the viewport.`;
  } else if (canvasCount > 0 && visibleAreaCoverage < 0.15) {
    likelyCanvasPage = true;
    reason = `Likely canvas page: sparse DOM (${Math.round(visibleAreaCoverage * 100)}% coverage) with ${canvasCount} <canvas> element(s).`;
  } else if (visibleAreaCoverage < 0.03 && input.elements.length < 5) {
    likelyCanvasPage = true;
    reason = 'Likely canvas/non-DOM page: almost no visible DOM elements detected.';
  }

  return {
    visibleAreaCoverage,
    canvasCount,
    canvasAreaCoverage,
    likelyCanvasPage,
    ...(reason !== undefined ? { reason } : {}),
  };
}

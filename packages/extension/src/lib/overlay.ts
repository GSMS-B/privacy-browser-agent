import { cssBboxToScreenshotBbox, type Element, type PageSnapshot } from '@privacy-agent/core';

export interface OverlayColorStyle {
  stroke: string;
  fill: string;
  badgeBg: string;
}

const CONTROL_ROLES = new Set([
  'button',
  'textbox',
  'searchbox',
  'combobox',
  'checkbox',
  'radio',
  'switch',
  'select',
  'slider',
  'spinbutton',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'listbox',
]);

/** Chooses box color by element source and interactivity. */
export function getOverlayStyle(el: Element): OverlayColorStyle {
  if (el.source === 'vision') {
    return { stroke: '#a855f7', fill: 'rgba(168, 85, 247, 0.10)', badgeBg: '#7e22ce' };
  }
  if (el.interactive) {
    if (CONTROL_ROLES.has(el.role)) {
      return { stroke: '#16a34a', fill: 'rgba(22, 163, 74, 0.10)', badgeBg: '#15803d' };
    }
    return { stroke: '#2563eb', fill: 'rgba(37, 99, 235, 0.08)', badgeBg: '#1d4ed8' };
  }
  return { stroke: '#d97706', fill: 'rgba(217, 119, 6, 0.07)', badgeBg: '#b45309' };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode screenshot PNG for overlay.'));
    img.src = dataUrl;
  });
}

/**
 * Draws numbered element bounding boxes onto the captured screenshot PNG using
 * DPR/zoom/scroll-aligned coordinates and returns an annotated PNG data URL.
 */
export async function renderSnapshotOverlay(
  screenshotDataUrl: string,
  snapshot: PageSnapshot,
): Promise<string> {
  const img = await loadImage(screenshotDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for overlay.');
  }

  ctx.drawImage(img, 0, 0);

  const dpr = snapshot.viewport.devicePixelRatio ?? 1;
  const fontSize = Math.max(11, Math.round(11 * Math.min(dpr, 2)));
  ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
  ctx.textBaseline = 'top';

  const screenshotSize = { width: canvas.width, height: canvas.height };
  for (const el of snapshot.elements) {
    const box = cssBboxToScreenshotBbox(el.bbox, snapshot.viewport, screenshotSize);
    if (!box) {
      continue;
    }

    const style = getOverlayStyle(el);
    ctx.fillStyle = style.fill;
    ctx.fillRect(box.x, box.y, box.width, box.height);

    ctx.lineWidth = Math.max(1.5, Math.min(3, dpr));
    ctx.strokeStyle = style.stroke;
    ctx.strokeRect(box.x, box.y, box.width, box.height);

    const label = el.id;
    const textMetrics = ctx.measureText(label);
    const padX = 4;
    const padY = 2;
    const badgeW = Math.ceil(textMetrics.width) + padX * 2;
    const badgeH = fontSize + padY * 2;
    const badgeX = Math.max(0, Math.min(canvas.width - badgeW, box.x));
    const badgeY = box.y >= badgeH ? box.y - badgeH : Math.min(canvas.height - badgeH, box.y);

    ctx.fillStyle = style.badgeBg;
    ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, badgeX + padX, badgeY + padY);
  }

  return canvas.toDataURL('image/png');
}

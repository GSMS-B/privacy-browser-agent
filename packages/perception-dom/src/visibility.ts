import type { BBox } from '@privacy-agent/core';

const ZERO_RECT_BBOX: BBox = { x: 0, y: 0, width: 0, height: 0 };

function normalizeClip(value: string): string {
  return value.replace(/\s+/g, '').toLowerCase();
}

/** Detects common CSS sr-only / visually-hidden clipping patterns. */
export function isVisuallyHiddenClip(style: CSSStyleDeclaration): boolean {
  const clip = normalizeClip(style.clip ?? '');
  if (clip === 'rect(0px,0px,0px,0px)' || clip === 'rect(0,0,0,0)') {
    return true;
  }
  const clipPath = normalizeClip(style.clipPath ?? '');
  if (clipPath.startsWith('inset(50%)') || clipPath.startsWith('inset(100%)')) {
    return true;
  }
  const w = Number.parseFloat(style.width);
  const h = Number.parseFloat(style.height);
  if (style.overflow === 'hidden' && w <= 1 && h <= 1 && !Number.isNaN(w) && !Number.isNaN(h)) {
    return true;
  }
  return false;
}

/**
 * Custom-styled checkboxes/radios (e.g. Wikipedia Codex, Tailwind, MUI) often
 * hide the native <input> with opacity:0 on top of a styled visual indicator.
 */
function isOpacityZeroControl(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return type === 'checkbox' || type === 'radio';
  }
  const role = el.getAttribute('role')?.toLowerCase();
  return role === 'checkbox' || role === 'radio' || role === 'switch';
}

/** Checks CSS and ARIA attributes to detect hidden elements reliably. */
export function isElementHidden(el: Element, win: Window, isTargetElement = false): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
    return true;
  }
  const style = win.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.visibility === 'collapse'
  ) {
    return true;
  }
  if (style.opacity === '0' && !(isTargetElement && isOpacityZeroControl(el))) {
    return true;
  }
  return isVisuallyHiddenClip(style);
}

/** Reads CSS-pixel bounding box safely. */
export function getBBox(el: Element): BBox {
  const rect = el.getBoundingClientRect();
  return {
    x: Number(rect.x.toFixed(1)),
    y: Number(rect.y.toFixed(1)),
    width: Math.max(0, Number(rect.width.toFixed(1))),
    height: Math.max(0, Number(rect.height.toFixed(1))),
  };
}

/**
 * Checks whether `ancestor` is an ancestor of `node` across shadow DOM boundaries.
 */
function isComposedAncestor(ancestor: Element, node: Node | null): boolean {
  let current: Node | null = node;
  while (current) {
    if (current === ancestor) {
      return true;
    }
    if (current.parentNode) {
      current = current.parentNode;
    } else if (typeof ShadowRoot !== 'undefined' && current instanceof ShadowRoot) {
      current = current.host;
    } else {
      current = null;
    }
  }
  return false;
}

/**
 * Determines whether an element is visible (style, layout size when layout
 * exists, and non-occlusion at its center point).
 */
export function isElementVisible(el: Element, doc: Document, win: Window): boolean {
  let cur: Node | null = el;
  while (cur) {
    if (cur.nodeType === 1) {
      if (isElementHidden(cur as Element, win, cur === el)) {
        return false;
      }
    }
    if (cur.parentNode) {
      cur = cur.parentNode;
    } else if (typeof ShadowRoot !== 'undefined' && cur instanceof ShadowRoot) {
      cur = cur.host;
    } else {
      cur = null;
    }
  }

  const bbox = getBBox(el);
  const rootRect = doc.documentElement?.getBoundingClientRect();
  const hasLayoutEngine = Boolean(rootRect && (rootRect.width > 0 || rootRect.height > 0));

  if (hasLayoutEngine && (bbox.width <= 0 || bbox.height <= 0)) {
    return false;
  }

  if (
    hasLayoutEngine &&
    typeof doc.elementFromPoint === 'function' &&
    bbox.width > 0 &&
    bbox.height > 0
  ) {
    const cx = bbox.x + bbox.width / 2;
    const cy = bbox.y + bbox.height / 2;
    const inViewport =
      cx >= 0 && cy >= 0 && cx <= (win.innerWidth || 1280) && cy <= (win.innerHeight || 720);
    if (inViewport) {
      const hit = doc.elementFromPoint(cx, cy);
      if (hit && !isComposedAncestor(el, hit) && !isComposedAncestor(hit, el)) {
        // Custom checkbox/radio overlays inside the same <label> are not occlusion.
        const sharedLabel = isOpacityZeroControl(el) ? el.closest('label') : null;
        if (!sharedLabel || !sharedLabel.contains(hit)) {
          return false;
        }
      }
    }
  }

  return true;
}

export function getSafeBBox(el: Element): BBox {
  try {
    return getBBox(el);
  } catch {
    return ZERO_RECT_BBOX;
  }
}

import {
  PageSnapshotSchema,
  computeDomQuality,
  estimateTokens,
  hashSnapshot,
  type BBox,
  type Element as SnapshotElement,
  type FrameInfo,
  type PageSnapshot,
  type Viewport,
} from '@privacy-agent/core';
import { extractVisibleText, resolveAccessibleName } from './accessible-name';
import {
  computeFingerprint,
  extractState,
  extractValue,
  inferRole,
  isInformativeElement,
  isInteractiveElement,
} from './role-state';
import { getSafeBBox, isElementHidden, isElementVisible } from './visibility';

export interface BuildSnapshotOptions {
  /** Frame identifier assigned by chrome.scripting (0 = top frame). */
  frameId?: number;
  /** Parent frame identifier when known. */
  parentFrameId?: number;
  /** Maximum characters kept per element text/name. */
  maxTextLength?: number;
  /** Include non-visible elements in the output (defaults to false). */
  includeInvisible?: boolean;
  /** Optional hook (e.g. chrome.dom.openOrClosedShadowRoot) to reach closed shadow roots. */
  getClosedShadowRoot?: (el: Element) => ShadowRoot | null;
}

const SKIP_SUBTREE_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'null';
  }
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

function offsetBBox(bbox: BBox, offsetX: number, offsetY: number): BBox {
  if (offsetX === 0 && offsetY === 0) {
    return bbox;
  }
  return {
    x: Number((bbox.x + offsetX).toFixed(1)),
    y: Number((bbox.y + offsetY).toFixed(1)),
    width: bbox.width,
    height: bbox.height,
  };
}

/**
 * Builds a structured, Zod-validated PageSnapshot from a live Document,
 * traversing open/closed shadow roots and accessible same-origin iframes.
 */
export function buildSnapshot(doc: Document, options: BuildSnapshotOptions = {}): PageSnapshot {
  if (!doc || !doc.documentElement) {
    throw new Error('buildSnapshot requires a valid Document');
  }

  const rootWin = doc.defaultView ?? globalThis.window;
  const topFrameId = options.frameId ?? 0;
  const maxTextLength = options.maxTextLength ?? 200;
  const includeInvisible = options.includeInvisible ?? false;

  const frames: FrameInfo[] = [];
  const elements: SnapshotElement[] = [];
  const canvasBboxes: BBox[] = [];
  let nextElId = 1;
  let nextSubFrameId = topFrameId === 0 ? 1 : topFrameId * 100 + 1;

  function resolveShadowRoot(el: Element): ShadowRoot | null {
    if (el.shadowRoot) {
      return el.shadowRoot;
    }
    if (options.getClosedShadowRoot) {
      try {
        return options.getClosedShadowRoot(el);
      } catch {
        return null;
      }
    }
    return null;
  }

  function visitDocument(
    curDoc: Document,
    curWin: Window,
    frameId: number,
    parentFrameId: number | undefined,
    isTop: boolean,
    offsetX: number,
    offsetY: number,
  ): void {
    const url = curDoc.location?.href || 'about:blank';
    frames.push({
      frameId,
      ...(parentFrameId !== undefined ? { parentFrameId } : {}),
      url,
      ...(curDoc.title ? { title: curDoc.title } : {}),
      origin: safeOrigin(url),
      isTop,
    });

    const visitedNodes = new Set<Node>();

    function walkNode(node: Node): void {
      if (visitedNodes.has(node)) {
        return;
      }
      visitedNodes.add(node);

      if (node.nodeType === 1) {
        const el = node as Element;
        const tag = el.tagName.toLowerCase();
        if (SKIP_SUBTREE_TAGS.has(el.tagName.toUpperCase())) {
          return;
        }

        if (tag === 'canvas' && !isElementHidden(el, curWin)) {
          const canvasRect = getSafeBBox(el);
          if (canvasRect.width > 0 && canvasRect.height > 0) {
            canvasBboxes.push(offsetBBox(canvasRect, offsetX, offsetY));
          } else {
            // Fallback using canvas intrinsic attributes only if layout bbox is 0 in JSDOM
            const attrW = Number((el as HTMLCanvasElement).width || 0);
            const attrH = Number((el as HTMLCanvasElement).height || 0);
            const rootRect = curDoc.documentElement?.getBoundingClientRect();
            const hasLayout = Boolean(rootRect && (rootRect.width > 0 || rootRect.height > 0));
            if (!hasLayout && attrW > 0 && attrH > 0) {
              canvasBboxes.push({ x: offsetX, y: offsetY, width: attrW, height: attrH });
            }
          }
        }

        const role = inferRole(el, curWin);
        const interactive = isInteractiveElement(el, role, curWin);
        const informative = !interactive && isInformativeElement(el, role);

        if (interactive || informative) {
          const visible = isElementVisible(el, curDoc, curWin);
          if (visible || includeInvisible) {
            const rawName = resolveAccessibleName(el, curDoc, curWin);
            const name = truncate(rawName, maxTextLength);
            const rawText = interactive ? undefined : extractVisibleText(el, curWin);
            const text = rawText ? truncate(rawText, maxTextLength) : undefined;
            const value = extractValue(el);
            const placeholder = el.getAttribute('placeholder')?.trim() || undefined;
            const inputType =
              tag === 'input' ? ((el as HTMLInputElement).type || 'text').toLowerCase() : undefined;
            const autocomplete = el.getAttribute('autocomplete')?.trim() || undefined;
            const fieldName = el.getAttribute('name')?.trim() || undefined;

            if (interactive || name.length > 0 || (text && text.length > 0)) {
              const id = `e${nextElId}`;
              nextElId += 1;
              elements.push({
                id,
                frameId,
                role,
                tag,
                name,
                ...(text !== undefined ? { text } : {}),
                ...(value !== undefined ? { value: truncate(value, maxTextLength) } : {}),
                ...(placeholder !== undefined ? { placeholder } : {}),
                ...(inputType !== undefined ? { inputType } : {}),
                ...(autocomplete !== undefined ? { autocomplete } : {}),
                ...(fieldName !== undefined ? { fieldName } : {}),
                state: extractState(el, curDoc),
                bbox: offsetBBox(getSafeBBox(el), offsetX, offsetY),
                visible,
                interactive,
                fingerprint: computeFingerprint(el, role, name),
                source: 'dom',
              });
            }
          }
        }

        const shadowRoot = resolveShadowRoot(el);
        if (shadowRoot) {
          for (const shadowChild of Array.from(shadowRoot.childNodes)) {
            walkNode(shadowChild);
          }
        }

        if (tag === 'iframe') {
          try {
            const iframe = el as HTMLIFrameElement;
            const childDoc = iframe.contentDocument;
            if (childDoc && childDoc.documentElement) {
              const iframeRect = getSafeBBox(el);
              const childFrameId = nextSubFrameId;
              nextSubFrameId += 1;
              visitDocument(
                childDoc,
                childDoc.defaultView ?? curWin,
                childFrameId,
                frameId,
                false,
                offsetX + iframeRect.x,
                offsetY + iframeRect.y,
              );
            }
          } catch {
            // Cross-origin iframes are handled separately via allFrames injection.
          }
        }
      }

      for (const child of Array.from(node.childNodes)) {
        walkNode(child);
      }
    }

    if (curDoc.body) {
      walkNode(curDoc.body);
    } else if (curDoc.documentElement) {
      walkNode(curDoc.documentElement);
    }
  }

  visitDocument(doc, rootWin, topFrameId, options.parentFrameId, topFrameId === 0, 0, 0);

  const url = doc.location?.href || 'about:blank';
  const viewport: Viewport = {
    width: Math.max(0, rootWin?.innerWidth ?? 1280),
    height: Math.max(0, rootWin?.innerHeight ?? 720),
    scrollX: rootWin?.scrollX ?? 0,
    scrollY: rootWin?.scrollY ?? 0,
    devicePixelRatio:
      typeof rootWin?.devicePixelRatio === 'number' && rootWin.devicePixelRatio > 0
        ? rootWin.devicePixelRatio
        : 1,
  };

  const domQuality = computeDomQuality({ viewport, elements, canvasBboxes });

  const snapshotBase: PageSnapshot = {
    url,
    title: doc.title || '',
    timestamp: Date.now(),
    viewport,
    frames,
    elements,
    hash: '',
    domQuality,
  };

  const hash = hashSnapshot(snapshotBase);
  const withHash: PageSnapshot = { ...snapshotBase, hash };
  const withTokens: PageSnapshot = {
    ...withHash,
    estimatedTokens: estimateTokens(withHash),
  };

  return PageSnapshotSchema.parse(withTokens);
}

import {
  PageSnapshotSchema,
  estimateTokens,
  hashSnapshot,
  type Element as SnapshotElement,
  type FrameInfo,
  type PageSnapshot,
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
import { getSafeBBox, isElementVisible } from './visibility';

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
                state: extractState(el, curDoc),
                bbox: getSafeBBox(el),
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
              const childFrameId = nextSubFrameId;
              nextSubFrameId += 1;
              visitDocument(childDoc, childDoc.defaultView ?? curWin, childFrameId, frameId, false);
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

  visitDocument(doc, rootWin, topFrameId, options.parentFrameId, topFrameId === 0);

  const url = doc.location?.href || 'about:blank';
  const snapshotBase: PageSnapshot = {
    url,
    title: doc.title || '',
    timestamp: Date.now(),
    viewport: {
      width: Math.max(0, rootWin?.innerWidth ?? 1280),
      height: Math.max(0, rootWin?.innerHeight ?? 720),
      scrollX: rootWin?.scrollX ?? 0,
      scrollY: rootWin?.scrollY ?? 0,
    },
    frames,
    elements,
    hash: '',
  };

  const hash = hashSnapshot(snapshotBase);
  const withHash: PageSnapshot = { ...snapshotBase, hash };
  const withTokens: PageSnapshot = {
    ...withHash,
    estimatedTokens: estimateTokens(withHash),
  };

  return PageSnapshotSchema.parse(withTokens);
}

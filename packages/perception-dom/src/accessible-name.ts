import { isElementHidden } from './visibility';

const IGNORED_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

function collapseSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Extracts only visible descendant text (plus img alt and svg aria-label/title),
 * stripping hidden/aria-hidden/sr-only subtrees to block hidden prompt injection.
 */
export function extractVisibleText(node: Node, win: Window): string {
  if (node.nodeType === 3) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== 1) {
    return '';
  }
  const el = node as Element;
  const upperTag = el.tagName.toUpperCase();
  if (IGNORED_TEXT_TAGS.has(upperTag)) {
    return '';
  }
  if (isElementHidden(el, win)) {
    return '';
  }
  if (upperTag === 'IMG') {
    return collapseSpaces(el.getAttribute('alt') ?? '');
  }
  if (upperTag === 'SVG') {
    const svgLabel = el.getAttribute('aria-label');
    if (svgLabel && svgLabel.trim()) {
      return collapseSpaces(svgLabel);
    }
    const titleEl = el.querySelector('title');
    return collapseSpaces(titleEl?.textContent ?? '');
  }

  const parts: string[] = [];
  for (const child of Array.from(el.childNodes)) {
    const chunk = extractVisibleText(child, win);
    if (chunk.length > 0) {
      parts.push(chunk);
    }
  }
  return collapseSpaces(parts.join(' '));
}

function findElementByIdInScope(el: Element, id: string, doc: Document): Element | null {
  const root = el.getRootNode?.();
  if (root && 'getElementById' in root && typeof root.getElementById === 'function') {
    const found = (root as Document | ShadowRoot).getElementById(id);
    if (found) {
      return found;
    }
  }
  return doc.getElementById(id);
}

function findExplicitLabelFor(el: Element, doc: Document, win: Window): string {
  const id = el.getAttribute('id');
  if (id) {
    const root = el.getRootNode?.();
    const container = root && 'querySelectorAll' in root ? (root as Document | ShadowRoot) : doc;
    for (const label of Array.from(container.querySelectorAll('label[for]'))) {
      if (label.getAttribute('for') === id) {
        const text = extractVisibleText(label, win);
        if (text) {
          return text;
        }
      }
    }
  }

  const wrappingLabel = el.closest('label');
  if (wrappingLabel) {
    const cloneParts: string[] = [];
    for (const child of Array.from(wrappingLabel.childNodes)) {
      if (child !== el) {
        const txt = extractVisibleText(child, win);
        if (txt) {
          cloneParts.push(txt);
        }
      }
    }
    const combined = collapseSpaces(cloneParts.join(' '));
    if (combined) {
      return combined;
    }
  }

  return '';
}

/**
 * Resolves accessible name in standard priority order:
 * aria-labelledby -> aria-label -> label[for]/wrapping label -> alt -> visible text/img alt/svg title -> title -> placeholder.
 */
export function resolveAccessibleName(el: Element, doc: Document, win: Window): string {
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const texts = labelledBy
      .trim()
      .split(/\s+/)
      .map((refId) => findElementByIdInScope(el, refId, doc))
      .filter((refEl): refEl is Element => refEl !== null)
      .map((refEl) => extractVisibleText(refEl, win))
      .filter((t) => t.length > 0);
    if (texts.length > 0) {
      return collapseSpaces(texts.join(' '));
    }
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) {
    return collapseSpaces(ariaLabel);
  }

  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'select' || tag === 'textarea') {
    const labelText = findExplicitLabelFor(el, doc, win);
    if (labelText) {
      return labelText;
    }
  }

  const alt = el.getAttribute('alt');
  if (alt && alt.trim()) {
    return collapseSpaces(alt);
  }

  if (tag === 'input') {
    const input = el as HTMLInputElement;
    const inputType = (input.type || 'text').toLowerCase();
    if (
      (inputType === 'button' || inputType === 'submit' || inputType === 'reset') &&
      input.value.trim()
    ) {
      return collapseSpaces(input.value);
    }
  }

  const visibleText = extractVisibleText(el, win);
  if (visibleText && tag !== 'select' && tag !== 'textarea') {
    return visibleText;
  }

  const title = el.getAttribute('title');
  if (title && title.trim()) {
    return collapseSpaces(title);
  }

  const placeholder = el.getAttribute('placeholder');
  if (placeholder && placeholder.trim()) {
    return collapseSpaces(placeholder);
  }

  return '';
}

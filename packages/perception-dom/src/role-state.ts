import type { ElementState } from '@privacy-agent/core';
import { extractVisibleText } from './accessible-name';

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'slider',
  'spinbutton',
]);

const INFORMATIVE_ROLES = new Set(['heading', 'img', 'status', 'alert']);
const INFORMATIVE_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'img',
  'p',
  'li',
  'blockquote',
  'figcaption',
  'td',
  'th',
  'dt',
  'dd',
]);

const POINTER_CANDIDATE_TAGS = new Set(['div', 'span', 'li', 'article', 'section', 'td', 'figure']);

const NATIVE_INTERACTIVE_SELECTOR =
  'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="menuitem"], [role="tab"]';

function inferInputRole(input: HTMLInputElement): string {
  const type = (input.type || 'text').toLowerCase();
  switch (type) {
    case 'button':
    case 'submit':
    case 'reset':
    case 'image':
      return 'button';
    case 'checkbox':
      return 'checkbox';
    case 'radio':
      return 'radio';
    case 'search':
      return 'searchbox';
    case 'range':
      return 'slider';
    case 'number':
      return 'spinbutton';
    default:
      return 'textbox';
  }
}

/**
 * Detects clickable non-semantic cards/buttons (e.g. `<div style="cursor:pointer">`)
 * while skipping giant containers that wrap real interactive elements and avoiding
 * duplicate inner `<span>` children that only inherit `cursor: pointer`.
 */
export function isPointerClickableElement(el: Element, win: Window): boolean {
  const tag = el.tagName.toLowerCase();
  if (!POINTER_CANDIDATE_TAGS.has(tag)) {
    return false;
  }
  const style = win.getComputedStyle(el);
  if (style.cursor !== 'pointer') {
    return false;
  }
  // Never create a duplicate pointer target inside a native interactive control or label.
  if (el.closest(NATIVE_INTERACTIVE_SELECTOR) !== null || el.closest('label') !== null) {
    return false;
  }
  if (el.querySelector(NATIVE_INTERACTIVE_SELECTOR) !== null) {
    return false;
  }
  const text = el.getAttribute('aria-label')?.trim() || extractVisibleText(el, win);
  if (!text || text.length > 180) {
    return false;
  }
  // If an ancestor without native interactive descendants already has cursor:pointer,
  // that ancestor owns the click target so this inner child shouldn't duplicate it.
  let parent = el.parentElement;
  while (parent && parent.tagName.toLowerCase() !== 'body') {
    const pTag = parent.tagName.toLowerCase();
    if (
      POINTER_CANDIDATE_TAGS.has(pTag) &&
      win.getComputedStyle(parent).cursor === 'pointer' &&
      parent.querySelector(NATIVE_INTERACTIVE_SELECTOR) === null
    ) {
      const parentText =
        parent.getAttribute('aria-label')?.trim() || extractVisibleText(parent, win);
      if (parentText && parentText.length <= 180) {
        return false;
      }
    }
    parent = parent.parentElement;
  }
  return true;
}

function hasInteractiveTabIndex(el: Element): boolean {
  const raw = el.getAttribute('tabindex');
  if (raw === null) {
    return false;
  }
  const parsed = Number.parseInt(raw, 10);
  return !Number.isNaN(parsed) && parsed >= 0;
}

/** Resolves ARIA role or native HTML semantic role for an element. */
export function inferRole(el: Element, win?: Window): string {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0]?.toLowerCase();
  if (explicit) {
    return explicit;
  }

  const tag = el.tagName.toLowerCase();
  switch (tag) {
    case 'a':
      return el.hasAttribute('href') ? 'link' : 'generic';
    case 'button':
    case 'summary':
      return 'button';
    case 'input':
      return inferInputRole(el as HTMLInputElement);
    case 'select':
      return 'combobox';
    case 'textarea':
      return 'textbox';
    case 'img':
      return 'img';
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return 'heading';
    default:
      if (win && isPointerClickableElement(el, win)) {
        return 'button';
      }
      if (hasInteractiveTabIndex(el)) {
        return 'button';
      }
      return tag;
  }
}

export function isInteractiveElement(el: Element, role: string, win?: Window): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    return (el as HTMLInputElement).type.toLowerCase() !== 'hidden';
  }
  if (tag === 'button' || tag === 'select' || tag === 'textarea' || tag === 'summary') {
    return true;
  }
  if (tag === 'a' && el.hasAttribute('href')) {
    return true;
  }
  if (INTERACTIVE_ROLES.has(role)) {
    return true;
  }
  const contentEditable = el.getAttribute('contenteditable');
  if (contentEditable === '' || contentEditable === 'true') {
    return true;
  }
  if (win && isPointerClickableElement(el, win)) {
    return true;
  }
  if (hasInteractiveTabIndex(el) && el.querySelector(NATIVE_INTERACTIVE_SELECTOR) === null) {
    return true;
  }
  return false;
}

const LEAF_BLOCK_EXCLUSION_SELECTOR = `${NATIVE_INTERACTIVE_SELECTOR}, label, h1, h2, h3, h4, h5, h6, p, li, td, th, dt, dd, figcaption, blockquote`;
const NESTED_CONTAINER_SELECTOR =
  'div, p, li, ul, ol, table, section, article, h1, h2, h3, h4, h5, h6';

function hasDirectNonEmptyText(el: Element): boolean {
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3 && child.textContent && child.textContent.trim().length > 0) {
      return true;
    }
  }
  return false;
}

function isLeafTextBlock(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag !== 'div' && tag !== 'span') {
    return false;
  }
  if (el.closest(LEAF_BLOCK_EXCLUSION_SELECTOR) !== null) {
    return false;
  }
  if (el.querySelector(NATIVE_INTERACTIVE_SELECTOR) !== null) {
    return false;
  }
  if (el.children.length > 0) {
    if (!hasDirectNonEmptyText(el) || el.querySelector(NESTED_CONTAINER_SELECTOR) !== null) {
      return false;
    }
  }
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length >= 2 && text.length <= 300 && /[A-Za-z0-9]/.test(text);
}

export function isInformativeElement(el: Element, role: string): boolean {
  const tag = el.tagName.toLowerCase();
  if (INFORMATIVE_ROLES.has(role)) {
    return true;
  }
  if (isLeafTextBlock(el)) {
    return true;
  }
  if (!INFORMATIVE_TAGS.has(tag)) {
    return false;
  }
  // Avoid duplicating whole wrapper text if the block holds interactive controls.
  if (
    tag !== 'img' &&
    !/^h[1-6]$/.test(tag) &&
    el.querySelector(NATIVE_INTERACTIVE_SELECTOR) !== null
  ) {
    return false;
  }
  return true;
}

/** Extracts interactive state booleans only when explicitly present/applicable. */
export function extractState(el: Element, doc: Document): ElementState {
  const state: ElementState = {};
  const disabled = el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
  if (disabled) {
    state.disabled = true;
  }

  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const input = el as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    if (type === 'checkbox' || type === 'radio') {
      state.checked = input.checked;
    }
    if (input.readOnly) {
      state.readonly = true;
    }
    if (input.required) {
      state.required = true;
    }
  } else if (tag === 'textarea') {
    const ta = el as HTMLTextAreaElement;
    if (ta.readOnly) {
      state.readonly = true;
    }
    if (ta.required) {
      state.required = true;
    }
  } else if (tag === 'select') {
    const sel = el as HTMLSelectElement;
    if (sel.required) {
      state.required = true;
    }
  }

  const ariaChecked = el.getAttribute('aria-checked');
  if (ariaChecked === 'true') {
    state.checked = true;
  } else if (ariaChecked === 'false') {
    state.checked = false;
  }

  const ariaExpanded = el.getAttribute('aria-expanded');
  if (ariaExpanded === 'true') {
    state.expanded = true;
  } else if (ariaExpanded === 'false') {
    state.expanded = false;
  }

  const ariaSelected = el.getAttribute('aria-selected');
  if (ariaSelected === 'true') {
    state.selected = true;
  }

  if (doc.activeElement === el) {
    state.focused = true;
  }

  return state;
}

/** Extracts current control value (Phase 1 reads raw DOM state; privacy comes in Phase 3). */
export function extractValue(el: Element): string | undefined {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const input = el as HTMLInputElement;
    const type = (input.type || 'text').toLowerCase();
    if (
      type === 'button' ||
      type === 'submit' ||
      type === 'reset' ||
      type === 'checkbox' ||
      type === 'radio'
    ) {
      return undefined;
    }
    return input.value;
  }
  if (tag === 'textarea') {
    return (el as HTMLTextAreaElement).value;
  }
  if (tag === 'select') {
    return (el as HTMLSelectElement).value;
  }
  return undefined;
}

/** Builds a deterministic structural fingerprint for re-resolving stale IDs later. */
export function computeFingerprint(el: Element, role: string, name: string): string {
  const tag = el.tagName.toLowerCase();
  const parent = el.parentElement;
  let nthOfType = 0;
  if (parent) {
    const siblings = Array.from(parent.children).filter(
      (child) => child.tagName.toLowerCase() === tag,
    );
    nthOfType = Math.max(0, siblings.indexOf(el));
  }
  const parentHint = parent ? parent.tagName.toLowerCase() : 'root';
  const normalizedName = name.slice(0, 48).replace(/\|/g, '/');
  return `${tag}|${role}|${normalizedName}|${nthOfType}|${parentHint}`;
}

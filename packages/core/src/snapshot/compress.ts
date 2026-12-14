import type { Element, PageSnapshot, Viewport } from '../contracts/snapshot';
import { hashSnapshot } from './hash';
import {
  estimatePromptTokens,
  estimateTextTokens,
  formatElementLine,
  formatSnapshotHeader,
} from './tokens';

export interface CompressSnapshotOptions {
  /** Target token budget (default 2000; hard cap ~3500 per PROJECT_CONTEXT). */
  tokenBudget?: number;
  /** Maximum characters allowed for text/name/value fields after compaction. */
  maxFieldLength?: number;
}

const DEFAULT_TOKEN_BUDGET = 2000;
const DEFAULT_MAX_FIELD_LENGTH = 140;

const CONTROL_ROLES = new Set([
  'button',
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

function truncateField(value: string | undefined, maxLen: number): string | undefined {
  if (value === undefined || value.length <= maxLen) {
    return value;
  }
  if (maxLen <= 3) {
    return value.slice(0, maxLen);
  }
  return `${value.slice(0, maxLen - 3)}...`;
}

function compactElement(el: Element, maxLen: number): Element {
  const truncatedLabel = truncateField(el.label, maxLen);
  const truncatedText = truncateField(el.text, maxLen);
  const truncatedValue = truncateField(el.value, maxLen);
  return {
    ...el,
    name: truncateField(el.name, maxLen) ?? '',
    ...(truncatedLabel !== undefined ? { label: truncatedLabel } : {}),
    ...(truncatedText !== undefined ? { text: truncatedText } : {}),
    ...(truncatedValue !== undefined ? { value: truncatedValue } : {}),
  };
}

/**
 * Scores elements so viewport form controls/buttons come first, then viewport
 * links, then viewport informative blocks, followed by near-viewport and offscreen.
 */
function viewportPriorityScore(el: Element, viewport: Viewport): number {
  const { x, y, width, height } = el.bbox;
  const inHoriz = x + width >= 0 && x <= viewport.width;
  const inVert = y + height >= 0 && y <= viewport.height;
  const inViewport = el.visible && inHoriz && inVert && (width > 0 || height > 0);
  const roleRank = CONTROL_ROLES.has(el.role) ? 0 : el.interactive ? 1 : 2;

  if (inViewport) {
    return roleRank;
  }

  const nearVert = y + height >= -viewport.height && y <= viewport.height * 2;
  if (el.visible && nearVert) {
    return 3 + roleRank;
  }

  return 6 + roleRank;
}

/**
 * Compresses a PageSnapshot to fit within a compact prompt token budget,
 * prioritizing viewport controls first and recording truncation metadata.
 */
export function compressSnapshot(
  snapshot: PageSnapshot,
  options: CompressSnapshotOptions = {},
): PageSnapshot {
  const tokenBudget = options.tokenBudget ?? DEFAULT_TOKEN_BUDGET;
  if (tokenBudget <= 0) {
    throw new RangeError(`tokenBudget must be positive, received ${tokenBudget}`);
  }
  const maxFieldLength = options.maxFieldLength ?? DEFAULT_MAX_FIELD_LENGTH;

  const totalCount = snapshot.elements.length;
  const compacted = snapshot.elements.map((el, index) => ({
    el: compactElement(el, maxFieldLength),
    score: viewportPriorityScore(el, snapshot.viewport),
    index,
  }));

  compacted.sort((a, b) => a.score - b.score || a.index - b.index);

  const headerText = `${formatSnapshotHeader(snapshot)}\n`;
  let usedTokens = estimateTextTokens(headerText);
  const kept: Element[] = [];
  let truncated = false;

  for (const item of compacted) {
    const lineTokens = estimateTextTokens(`${formatElementLine(item.el)}\n`);
    if (usedTokens + lineTokens <= tokenBudget) {
      kept.push(item.el);
      usedTokens += lineTokens;
    } else {
      truncated = true;
    }
  }

  // Re-order kept elements back to original DOM sequence for natural reading.
  const indexById = new Map(snapshot.elements.map((el, idx) => [el.id, idx]));
  kept.sort((a, b) => (indexById.get(a.id) ?? 0) - (indexById.get(b.id) ?? 0));

  const result: PageSnapshot = {
    ...snapshot,
    elements: kept,
    truncated,
    totalElementsBeforeBudget: totalCount,
    hash: '',
  };
  const hash = hashSnapshot(result);
  const withHash: PageSnapshot = { ...result, hash };
  return {
    ...withHash,
    estimatedTokens: estimatePromptTokens(withHash),
  };
}

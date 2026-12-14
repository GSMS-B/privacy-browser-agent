import type { Element, PageSnapshot } from '../contracts/snapshot';

/** Approximates LLM tokens using ~4 characters per token as specified in budgets. */
export function estimateTextTokens(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  return Math.ceil(text.length / 4);
}

/** Estimates tokens for either a raw string or a serialized PageSnapshot. */
export function estimateTokens(input: string | PageSnapshot): number {
  if (typeof input === 'string') {
    return estimateTextTokens(input);
  }
  return estimateTextTokens(JSON.stringify(input));
}

function formatElementStateFlags(el: Element): string {
  const flags: string[] = [];
  if (el.frameId > 0) flags.push(`f${el.frameId}`);
  if (el.state.disabled) flags.push('disabled');
  if (el.state.checked === true) flags.push('checked');
  if (el.state.checked === false) flags.push('unchecked');
  if (el.state.selected) flags.push('selected');
  if (el.state.expanded === true) flags.push('expanded');
  if (el.state.expanded === false) flags.push('collapsed');
  if (el.state.required) flags.push('required');
  if (el.state.readonly) flags.push('readonly');
  return flags.length > 0 ? ` ${flags.join(' ')}` : '';
}

/** Formats a single element into the compact line representation sent to LLMs. */
export function formatElementLine(el: Element): string {
  const flags = formatElementStateFlags(el);
  const label = el.name || el.placeholder || el.tag;
  const valPart = el.value ? ` val=${JSON.stringify(el.value)}` : '';
  const textPart = el.text && el.text !== el.name ? ` text=${JSON.stringify(el.text)}` : '';
  return `${el.id} [${el.role}${flags}] ${JSON.stringify(label)}${valPart}${textPart}`;
}

/** Formats the snapshot header (URL, title, viewport) without elements. */
export function formatSnapshotHeader(snapshot: PageSnapshot): string {
  const { width, height, scrollX, scrollY } = snapshot.viewport;
  return [
    `URL: ${snapshot.url}`,
    `Title: ${snapshot.title}`,
    `Viewport: ${width}x${height} scroll(${scrollX},${scrollY})`,
    'Elements:',
  ].join('\n');
}

/**
 * Formats a PageSnapshot into the compact line-oriented representation used
 * for LLM prompts (~9-12 tokens per element instead of ~60 for raw JSON).
 */
export function formatSnapshotForPrompt(snapshot: PageSnapshot): string {
  const header = formatSnapshotHeader(snapshot);
  if (snapshot.elements.length === 0) {
    return `${header}\n(none)`;
  }
  const lines = snapshot.elements.map((el) => formatElementLine(el));
  return `${header}\n${lines.join('\n')}`;
}

/** Estimates LLM prompt tokens (~chars/4) for the compact prompt representation. */
export function estimatePromptTokens(snapshot: PageSnapshot): number {
  return estimateTextTokens(formatSnapshotForPrompt(snapshot));
}

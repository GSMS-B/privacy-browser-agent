import { describe, expect, it } from 'vitest';
import type { Element, PageSnapshot } from '../index';
import {
  compressSnapshot,
  diffSnapshots,
  estimatePromptTokens,
  estimateTokens,
  formatSnapshotForPrompt,
  hashSnapshot,
  mergeFrameSnapshots,
} from '../index';

function makeElement(overrides: Partial<Element> & { id: string; name: string }): Element {
  return {
    frameId: 0,
    role: 'button',
    tag: 'button',
    state: {},
    bbox: { x: 10, y: 10, width: 100, height: 32 },
    visible: true,
    interactive: true,
    fingerprint: `button|button|${overrides.name}|0|body`,
    source: 'dom',
    ...overrides,
  };
}

function makeSnapshot(elements: Element[], url = 'https://example.com'): PageSnapshot {
  const base: PageSnapshot = {
    url,
    title: 'Example',
    timestamp: 1700000000000,
    viewport: { width: 1280, height: 720, scrollX: 0, scrollY: 0 },
    frames: [{ frameId: 0, url, origin: 'https://example.com', isTop: true }],
    elements,
    hash: '',
  };
  return {
    ...base,
    hash: hashSnapshot(base),
  };
}

describe('snapshot utilities', () => {
  it('estimates tokens using ~chars/4', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
    const snap = makeSnapshot([makeElement({ id: 'e1', name: 'Continue' })]);
    expect(estimateTokens(snap)).toBeGreaterThan(5);
  });

  it('produces deterministic hashes independent of timestamp', () => {
    const a = makeSnapshot([makeElement({ id: 'e1', name: 'Login' })]);
    const b = { ...makeSnapshot([makeElement({ id: 'e1', name: 'Login' })]), timestamp: 99999 };
    expect(hashSnapshot(a)).toBe(hashSnapshot(b));

    const c = makeSnapshot([makeElement({ id: 'e1', name: 'Logout' })]);
    expect(hashSnapshot(a)).not.toBe(hashSnapshot(c));
  });

  it('compressSnapshot prioritizes viewport elements over offscreen elements within budget', () => {
    const offscreen = Array.from({ length: 20 }, (_, i) =>
      makeElement({
        id: `e${i + 1}`,
        name: `Offscreen item ${i + 1} with a fairly long descriptive label`,
        bbox: { x: 10, y: 3000 + i * 50, width: 200, height: 32 },
        fingerprint: `button|button|off-${i}|${i}|main`,
      }),
    );
    const inViewport = makeElement({
      id: 'e21',
      name: 'Primary Submit',
      bbox: { x: 100, y: 200, width: 120, height: 40 },
      fingerprint: 'button|button|Primary Submit|0|form',
    });

    const full = makeSnapshot([...offscreen, inViewport]);
    const compressed = compressSnapshot(full, { tokenBudget: 200 });

    expect(compressed.truncated).toBe(true);
    expect(compressed.totalElementsBeforeBudget).toBe(21);
    expect(compressed.estimatedTokens).toBeLessThanOrEqual(200);
    expect(compressed.elements.some((el) => el.name === 'Primary Submit')).toBe(true);
    expect(compressed.elements.length).toBeLessThan(21);
  });

  it('throws RangeError when tokenBudget <= 0', () => {
    const snap = makeSnapshot([]);
    expect(() => compressSnapshot(snap, { tokenBudget: 0 })).toThrow(RangeError);
  });

  it('diffs added, changed, and removed elements across snapshots', () => {
    const prev = makeSnapshot([
      makeElement({ id: 'e1', name: 'Username', tag: 'input', role: 'textbox', value: '' }),
      makeElement({ id: 'e2', name: 'Cancel' }),
    ]);
    const next = makeSnapshot([
      makeElement({ id: 'e1', name: 'Username', tag: 'input', role: 'textbox', value: 'alice' }),
      makeElement({ id: 'e3', name: 'Submit' }),
    ]);

    const diff = diffSnapshots(prev, next);
    expect(diff.previousHash).toBe(prev.hash);
    expect(diff.currentHash).toBe(next.hash);
    expect(diff.unchangedCount).toBe(0);
    expect(diff.changed.map((e) => e.id)).toEqual(['e1']);
    expect(diff.added.map((e) => e.id)).toEqual(['e3']);
    expect(diff.removedIds).toEqual(['e2']);
  });

  it('merges frame snapshots with unique sequential ids', () => {
    const top = makeSnapshot([makeElement({ id: 'e1', frameId: 0, name: 'Top Btn' })]);
    const child: PageSnapshot = {
      url: 'https://example.com/frame',
      title: 'Frame',
      timestamp: 1700000000000,
      viewport: { width: 400, height: 300, scrollX: 0, scrollY: 0 },
      frames: [
        {
          frameId: 12,
          parentFrameId: 0,
          url: 'https://example.com/frame',
          origin: 'https://example.com',
          isTop: false,
        },
      ],
      elements: [makeElement({ id: 'e1', frameId: 12, name: 'Frame Btn' })],
      hash: 'framehash',
    };

    const merged = mergeFrameSnapshots([top, child]);
    expect(merged.frames).toHaveLength(2);
    expect(merged.elements.map((e) => e.id)).toEqual(['e1', 'e2']);
    expect(merged.elements[1]?.frameId).toBe(12);
  });

  it('fits 100+ typical viewport elements inside a 2000-token budget using compact prompt format', () => {
    const manyViewport = Array.from({ length: 150 }, (_, i) =>
      makeElement({
        id: `e${i + 1}`,
        role: i % 5 === 0 ? 'button' : 'link',
        tag: i % 5 === 0 ? 'button' : 'a',
        name: `Action ${i + 1}`,
        bbox: { x: 20, y: 40 + (i % 20) * 25, width: 120, height: 22 },
        fingerprint: `el|${i}`,
      }),
    );

    const full = makeSnapshot(manyViewport);
    const promptText = formatSnapshotForPrompt(full);
    expect(promptText).toContain('e1 [button] "Action 1"');
    expect(estimatePromptTokens(full)).toBeLessThan(2000);

    const compressed = compressSnapshot(full, { tokenBudget: 2000 });
    expect(compressed.elements.length).toBeGreaterThanOrEqual(140);
    expect(compressed.estimatedTokens).toBeLessThanOrEqual(2000);
  });

  it('prioritizes viewport controls (radio/button/textbox) ahead of viewport links', () => {
    const links = Array.from({ length: 40 }, (_, i) =>
      makeElement({
        id: `e${i + 1}`,
        role: 'link',
        tag: 'a',
        name: `Sidebar link with long label ${i + 1} for navigation`,
        bbox: { x: 10, y: 50 + i * 10, width: 140, height: 18 },
        fingerprint: `a|link|${i}`,
      }),
    );
    const radio = makeElement({
      id: 'e41',
      role: 'radio',
      tag: 'input',
      name: 'Wide',
      state: { checked: false },
      bbox: { x: 900, y: 260, width: 18, height: 18 },
      fingerprint: 'input|radio|Wide|0|label',
    });

    const compressed = compressSnapshot(makeSnapshot([...links, radio]), { tokenBudget: 150 });
    expect(compressed.elements.some((e) => e.name === 'Wide' && e.role === 'radio')).toBe(true);
  });
});

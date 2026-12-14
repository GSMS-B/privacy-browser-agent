import { describe, expect, it } from 'vitest';
import type { Element } from '@privacy-agent/core';
import { getOverlayStyle } from './overlay';

function makeEl(overrides: Partial<Element>): Element {
  return {
    id: 'e1',
    frameId: 0,
    role: 'button',
    tag: 'button',
    name: 'Test',
    state: {},
    bbox: { x: 0, y: 0, width: 40, height: 20 },
    visible: true,
    interactive: true,
    fingerprint: 'fp',
    source: 'dom',
    ...overrides,
  };
}

describe('overlay coloring by source and interactive control role', () => {
  it('colors buttons, tabs, and menuitems as green controls, and only links as blue', () => {
    expect(getOverlayStyle(makeEl({ role: 'button' })).stroke).toBe('#16a34a');
    expect(getOverlayStyle(makeEl({ role: 'tab' })).stroke).toBe('#16a34a');
    expect(getOverlayStyle(makeEl({ role: 'menuitem' })).stroke).toBe('#16a34a');
    expect(getOverlayStyle(makeEl({ role: 'link', tag: 'a' })).stroke).toBe('#2563eb');
  });

  it('colors informative elements amber and vision elements purple', () => {
    expect(getOverlayStyle(makeEl({ role: 'heading', interactive: false })).stroke).toBe('#d97706');
    expect(getOverlayStyle(makeEl({ source: 'vision' })).stroke).toBe('#a855f7');
  });
});

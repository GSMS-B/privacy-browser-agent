import { describe, expect, it } from 'vitest';
import {
  CaptureAxTreeRequestSchema,
  CaptureAxTreeResponseSchema,
  CapturePageRequestSchema,
  CapturePageResponseSchema,
  ElementSchema,
  PageSnapshotSchema,
} from '../index';

describe('Phase 1 snapshot contracts', () => {
  const sampleElement = {
    id: 'e1',
    frameId: 0,
    role: 'button',
    tag: 'button',
    name: 'Sign in',
    state: { disabled: false },
    bbox: { x: 10, y: 20, width: 100, height: 36 },
    visible: true,
    interactive: true,
    fingerprint: 'button|button|Sign in|0|form',
    source: 'dom' as const,
  };

  it('validates a complete PageSnapshot payload', () => {
    const parsed = PageSnapshotSchema.parse({
      url: 'https://example.com/login',
      title: 'Login',
      timestamp: 1700000000000,
      viewport: { width: 1280, height: 720, scrollX: 0, scrollY: 0 },
      frames: [
        {
          frameId: 0,
          url: 'https://example.com/login',
          origin: 'https://example.com',
          isTop: true,
        },
      ],
      elements: [sampleElement],
      hash: 'a1b2c3d4',
      estimatedTokens: 42,
    });

    expect(parsed.elements).toHaveLength(1);
    expect(parsed.elements[0]?.id).toBe('e1');
  });

  it('rejects malformed elements and invalid source values', () => {
    expect(ElementSchema.safeParse({ ...sampleElement, source: 'magic' }).success).toBe(false);
    expect(
      ElementSchema.safeParse({ ...sampleElement, bbox: { x: 0, y: 0, width: -5, height: 10 } })
        .success,
    ).toBe(false);
  });

  it('validates typed capture page and axtree messages', () => {
    const req = CapturePageRequestSchema.parse({
      type: 'CAPTURE_PAGE',
      requestId: 'req-1',
      timestamp: 1700000000000,
    });
    expect(req.type).toBe('CAPTURE_PAGE');

    const res = CapturePageResponseSchema.parse({
      type: 'CAPTURE_PAGE_RESULT',
      requestId: 'req-1',
      ok: false,
      error: 'Restricted page',
    });
    expect(res.ok).toBe(false);

    expect(
      CaptureAxTreeRequestSchema.safeParse({
        type: 'CAPTURE_AX_TREE',
        requestId: 'req-2',
        timestamp: 1700000000000,
      }).success,
    ).toBe(true);

    expect(
      CaptureAxTreeResponseSchema.safeParse({
        type: 'CAPTURE_AX_TREE_RESULT',
        requestId: 'req-2',
        ok: true,
        nodes: [{ nodeId: '1', role: { value: 'RootWebArea' } }],
      }).success,
    ).toBe(true);
  });
});

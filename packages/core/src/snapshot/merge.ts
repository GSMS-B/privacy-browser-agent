import type { Element, FrameInfo, PageSnapshot } from '../contracts/snapshot';
import { hashSnapshot } from './hash';
import { estimateTokens } from './tokens';

/**
 * Merges snapshots captured across multiple browser frames into one PageSnapshot
 * with globally unique sequential element IDs (e1, e2, ...).
 */
export function mergeFrameSnapshots(frameSnapshots: PageSnapshot[]): PageSnapshot {
  if (frameSnapshots.length === 0) {
    throw new Error('mergeFrameSnapshots requires at least one frame snapshot');
  }

  const topSnapshot =
    frameSnapshots.find((s) => s.frames.some((f) => f.isTop)) ?? frameSnapshots[0]!;

  const frameMap = new Map<number, FrameInfo>();
  const mergedElements: Element[] = [];
  let nextId = 1;

  for (const snap of frameSnapshots) {
    for (const frame of snap.frames) {
      if (!frameMap.has(frame.frameId)) {
        frameMap.set(frame.frameId, frame);
      }
    }
    for (const el of snap.elements) {
      mergedElements.push({
        ...el,
        id: `e${nextId}`,
      });
      nextId += 1;
    }
  }

  const frames = Array.from(frameMap.values()).sort((a, b) => a.frameId - b.frameId);
  const mergedBase: PageSnapshot = {
    url: topSnapshot.url,
    title: topSnapshot.title,
    timestamp: topSnapshot.timestamp,
    viewport: topSnapshot.viewport,
    frames,
    elements: mergedElements,
    hash: '',
    ...(topSnapshot.domQuality !== undefined ? { domQuality: topSnapshot.domQuality } : {}),
  };

  const hash = hashSnapshot(mergedBase);
  const withHash: PageSnapshot = { ...mergedBase, hash };
  return {
    ...withHash,
    estimatedTokens: estimateTokens(withHash),
  };
}

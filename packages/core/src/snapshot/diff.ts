import type { Element, PageSnapshot, SnapshotDiff } from '../contracts/snapshot';

function elementSignature(el: Element): string {
  return JSON.stringify({
    role: el.role,
    name: el.name,
    value: el.value ?? '',
    text: el.text ?? '',
    state: el.state,
    visible: el.visible,
  });
}

/**
 * Computes added, changed, and removed elements between two PageSnapshots
 * keyed by element fingerprint (with duplicate-fingerprint disambiguation).
 */
export function diffSnapshots(previous: PageSnapshot, current: PageSnapshot): SnapshotDiff {
  const prevQueues = new Map<string, Element[]>();
  for (const el of previous.elements) {
    const queue = prevQueues.get(el.fingerprint) ?? [];
    queue.push(el);
    prevQueues.set(el.fingerprint, queue);
  }

  const added: Element[] = [];
  const changed: Element[] = [];
  let unchangedCount = 0;

  for (const currEl of current.elements) {
    const queue = prevQueues.get(currEl.fingerprint);
    const prevEl = queue?.shift();
    if (!prevEl) {
      added.push(currEl);
    } else if (elementSignature(prevEl) !== elementSignature(currEl)) {
      changed.push(currEl);
    } else {
      unchangedCount += 1;
    }
  }

  const removedIds: string[] = [];
  for (const remaining of prevQueues.values()) {
    for (const el of remaining) {
      removedIds.push(el.id);
    }
  }

  return {
    previousHash: previous.hash,
    currentHash: current.hash,
    unchangedCount,
    added,
    changed,
    removedIds,
  };
}

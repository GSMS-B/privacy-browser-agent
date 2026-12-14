import type { PageSnapshot } from '../contracts/snapshot';

/**
 * Computes a deterministic pure-JS FNV-1a dual-32-bit hex hash so core stays
 * independent of Node crypto and browser SubtleCrypto APIs.
 */
function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Produces a stable snapshot hash over URL, frames, and semantic element fields.
 * Intentionally excludes timestamp so identical DOM states yield identical hashes.
 */
export function hashSnapshot(snapshot: PageSnapshot): string {
  const canonical = JSON.stringify({
    url: snapshot.url,
    title: snapshot.title,
    frames: snapshot.frames.map((f) => ({
      frameId: f.frameId,
      url: f.url,
      isTop: f.isTop,
    })),
    elements: snapshot.elements.map((el) => ({
      frameId: el.frameId,
      role: el.role,
      tag: el.tag,
      name: el.name,
      value: el.value,
      state: el.state,
      visible: el.visible,
      interactive: el.interactive,
      fingerprint: el.fingerprint,
    })),
  });
  return fnv1aHex(canonical);
}

export interface StabilityOptions {
  /** Quiet window with no DOM mutations before resolving (ms). */
  quietMs?: number;
  /** Maximum time to wait for DOM mutations to settle (ms). */
  timeoutMs?: number;
}

export interface StabilityResult {
  settled: boolean;
  waitedMs: number;
}

/**
 * Waits for a short DOM quiet window so SPA renders and late dynamic content
 * settle before taking a snapshot.
 */
export function waitForDomStability(
  doc: Document,
  options: StabilityOptions = {},
): Promise<StabilityResult> {
  const quietMs = options.quietMs ?? 120;
  const timeoutMs = options.timeoutMs ?? 1200;
  const start = Date.now();
  const target = doc.body ?? doc.documentElement;

  if (!target || typeof MutationObserver === 'undefined') {
    return Promise.resolve({ settled: true, waitedMs: 0 });
  }

  return new Promise((resolve) => {
    let finished = false;
    let quietTimer: ReturnType<typeof setTimeout> | null = null;
    let maxTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = (settled: boolean) => {
      if (finished) {
        return;
      }
      finished = true;
      observer.disconnect();
      if (quietTimer !== null) {
        clearTimeout(quietTimer);
      }
      if (maxTimer !== null) {
        clearTimeout(maxTimer);
      }
      resolve({ settled, waitedMs: Date.now() - start });
    };

    const scheduleQuiet = () => {
      if (quietTimer !== null) {
        clearTimeout(quietTimer);
      }
      quietTimer = setTimeout(() => cleanup(true), quietMs);
    };

    const observer = new MutationObserver(() => {
      scheduleQuiet();
    });

    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });

    scheduleQuiet();
    maxTimer = setTimeout(() => cleanup(false), timeoutMs);
  });
}

import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { buildSnapshot, waitForDomStability } from '@privacy-agent/perception-dom';

type ChromeDomGlobal = {
  chrome?: {
    dom?: {
      openOrClosedShadowRoot?: (el: Element) => ShadowRoot | null;
    };
  };
  __privacyAgentCapture?: () => Promise<unknown>;
};

export default defineUnlistedScript(() => {
  const g = globalThis as unknown as ChromeDomGlobal;
  g.__privacyAgentCapture = async () => {
    await waitForDomStability(document, { quietMs: 120, timeoutMs: 1200 });
    const getClosedShadowRoot = (el: Element): ShadowRoot | null => {
      try {
        return g.chrome?.dom?.openOrClosedShadowRoot?.(el) ?? null;
      } catch {
        return null;
      }
    };
    return buildSnapshot(document, { frameId: 0, getClosedShadowRoot });
  };
});

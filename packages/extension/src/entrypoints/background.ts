import {
  CaptureAxTreeRequestSchema,
  CaptureAxTreeResponseSchema,
  CapturePageRequestSchema,
  CapturePageResponseSchema,
  PageSnapshotSchema,
  compressSnapshot,
  diffSnapshots,
  mergeFrameSnapshots,
  type PageSnapshot,
} from '@privacy-agent/core';
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { formatCaptureError, isRestrictedUrl } from '../lib/tab-guard';

const CAPTURE_TIMEOUT_MS = 4500;
const previousByTab = new Map<number, PageSnapshot>();

async function getActiveTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab || tab.id === undefined) {
    throw new Error('No active browser tab found.');
  }
  if (isRestrictedUrl(tab.url)) {
    throw new Error(`Cannot inspect restricted browser page: ${tab.url}`);
  }
  return tab;
}

function normalizeFrameSnapshot(rawSnapshot: PageSnapshot, chromeFrameId: number): PageSnapshot {
  if (chromeFrameId === 0) {
    return rawSnapshot;
  }
  // Offset nested same-origin subframes so frame IDs stay distinct across chrome.scripting frames.
  const baseId = chromeFrameId;
  return {
    ...rawSnapshot,
    frames: rawSnapshot.frames.map((frame, index) => ({
      ...frame,
      frameId: index === 0 ? baseId : baseId * 100 + index,
      parentFrameId: index === 0 ? 0 : baseId,
      isTop: false,
    })),
    elements: rawSnapshot.elements.map((el) => ({
      ...el,
      frameId: el.frameId === 0 ? baseId : baseId * 100 + el.frameId,
    })),
  };
}

async function handleCapturePage(requestId: string) {
  try {
    const tab = await getActiveTab();
    const tabId = tab.id!;

    await browser.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['/page-reader.js'],
    });

    const results = await Promise.race([
      browser.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: async () => {
          const g = globalThis as unknown as {
            __privacyAgentCapture?: () => Promise<unknown>;
          };
          if (typeof g.__privacyAgentCapture !== 'function') {
            return null;
          }
          return g.__privacyAgentCapture();
        },
      }),
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => reject(new Error('Page capture timed out.')), CAPTURE_TIMEOUT_MS);
      }),
    ]);

    const frameSnapshots: PageSnapshot[] = [];
    for (const entry of results) {
      if (entry.result === null || entry.result === undefined) {
        continue;
      }
      const parsed = PageSnapshotSchema.safeParse(entry.result);
      if (parsed.success) {
        frameSnapshots.push(normalizeFrameSnapshot(parsed.data, entry.frameId ?? 0));
      }
    }

    if (frameSnapshots.length === 0) {
      throw new Error('No accessible frame returned a valid snapshot.');
    }

    const merged = mergeFrameSnapshots(frameSnapshots);
    const compressed = compressSnapshot(merged, { tokenBudget: 2000 });
    const prev = previousByTab.get(tabId);
    const diff = prev ? diffSnapshots(prev, compressed) : undefined;
    previousByTab.set(tabId, compressed);

    return CapturePageResponseSchema.parse({
      type: 'CAPTURE_PAGE_RESULT',
      requestId,
      ok: true,
      snapshot: compressed,
      ...(diff !== undefined ? { diff } : {}),
    });
  } catch (err) {
    return CapturePageResponseSchema.parse({
      type: 'CAPTURE_PAGE_RESULT',
      requestId,
      ok: false,
      error: formatCaptureError(err),
    });
  }
}

async function handleCaptureAxTree(requestId: string) {
  if (import.meta.env.VITE_DEV_DEBUGGER !== 'true') {
    return CaptureAxTreeResponseSchema.parse({
      type: 'CAPTURE_AX_TREE_RESULT',
      requestId,
      ok: false,
      error: 'Accessibility tree capture is only enabled in devdebugger builds.',
    });
  }

  let attachedTabId: number | null = null;
  try {
    const tab = await getActiveTab();
    const tabId = tab.id!;
    const target = { tabId };

    await browser.debugger.attach(target, '1.3');
    attachedTabId = tabId;

    await browser.debugger.sendCommand(target, 'Accessibility.enable');
    const result = (await browser.debugger.sendCommand(target, 'Accessibility.getFullAXTree')) as
      { nodes?: unknown[] } | undefined;

    return CaptureAxTreeResponseSchema.parse({
      type: 'CAPTURE_AX_TREE_RESULT',
      requestId,
      ok: true,
      nodes: result?.nodes ?? [],
    });
  } catch (err) {
    return CaptureAxTreeResponseSchema.parse({
      type: 'CAPTURE_AX_TREE_RESULT',
      requestId,
      ok: false,
      error: formatCaptureError(err),
    });
  } finally {
    if (attachedTabId !== null) {
      await browser.debugger.detach({ tabId: attachedTabId }).catch(() => {});
    }
  }
}

export default defineBackground(() => {
  // Handle action clicks manually so clicking the toolbar icon grants activeTab
  // on the current page AND opens the side panel without toggling it closed.
  void browser.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false }).catch(() => {});

  browser.action?.onClicked?.addListener((tab) => {
    if (tab.windowId !== undefined) {
      void browser.sidePanel?.open?.({ windowId: tab.windowId }).catch(() => {});
    }
  });

  browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const pageReq = CapturePageRequestSchema.safeParse(message);
    if (pageReq.success) {
      void handleCapturePage(pageReq.data.requestId).then(sendResponse);
      return true;
    }

    const axReq = CaptureAxTreeRequestSchema.safeParse(message);
    if (axReq.success) {
      void handleCaptureAxTree(axReq.data.requestId).then(sendResponse);
      return true;
    }

    return false;
  });
});

import {
  CaptureAxTreeRequestSchema,
  CaptureAxTreeResponseSchema,
  CapturePageRequestSchema,
  CapturePageResponseSchema,
  ExportDebugBundleRequestSchema,
  ExportDebugBundleResponseSchema,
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
  const totalStart = performance.now();
  try {
    const tab = await getActiveTab();
    const tabId = tab.id!;
    const domStart = performance.now();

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
    const domMs = Number((performance.now() - domStart).toFixed(1));

    const shotStart = performance.now();
    const screenshotDataUrl = await browser.tabs.captureVisibleTab(tab.windowId, {
      format: 'png',
    });
    const screenshotMs = Number((performance.now() - shotStart).toFixed(1));
    const totalMs = Number((performance.now() - totalStart).toFixed(1));

    return CapturePageResponseSchema.parse({
      type: 'CAPTURE_PAGE_RESULT',
      requestId,
      ok: true,
      snapshot: compressed,
      ...(diff !== undefined ? { diff } : {}),
      screenshotDataUrl,
      timings: { domMs, screenshotMs, totalMs },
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

function toJsonDataUrl(payload: unknown): string {
  const text = JSON.stringify(payload, null, 2);
  return `data:application/json;charset=utf-8,${encodeURIComponent(text)}`;
}

async function handleExportDebugBundle(
  request: ReturnType<typeof ExportDebugBundleRequestSchema.parse>,
) {
  if (import.meta.env.VITE_DEV_DEBUGGER !== 'true') {
    return ExportDebugBundleResponseSchema.parse({
      type: 'EXPORT_DEBUG_BUNDLE_RESULT',
      requestId: request.requestId,
      ok: false,
      error: 'Debug export is only enabled in devdebugger builds.',
    });
  }

  try {
    const safeTs = request.folderTimestamp.replace(/[^0-9A-Za-z_-]/g, '-');
    const folder = `agent-debug/${safeTs}`;
    const meta = {
      url: request.snapshot.url,
      title: request.snapshot.title,
      viewport: request.snapshot.viewport,
      devicePixelRatio: request.snapshot.viewport.devicePixelRatio ?? 1,
      domQuality: request.snapshot.domQuality ?? null,
      timings: request.timings ?? null,
      exportedAt: new Date(request.timestamp).toISOString(),
    };

    const files: Array<{ filename: string; url: string }> = [
      { filename: `${folder}/snapshot.json`, url: toJsonDataUrl(request.snapshot) },
      { filename: `${folder}/screenshot.png`, url: request.screenshotDataUrl },
      { filename: `${folder}/overlay.png`, url: request.overlayDataUrl },
      { filename: `${folder}/meta.json`, url: toJsonDataUrl(meta) },
    ];

    for (const file of files) {
      await browser.downloads.download({
        filename: file.filename,
        url: file.url,
        saveAs: false,
        conflictAction: 'uniquify',
      });
    }

    return ExportDebugBundleResponseSchema.parse({
      type: 'EXPORT_DEBUG_BUNDLE_RESULT',
      requestId: request.requestId,
      ok: true,
      folder: `Downloads/${folder}/`,
    });
  } catch (err) {
    return ExportDebugBundleResponseSchema.parse({
      type: 'EXPORT_DEBUG_BUNDLE_RESULT',
      requestId: request.requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export default defineBackground(() => {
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

    const debugReq = ExportDebugBundleRequestSchema.safeParse(message);
    if (debugReq.success) {
      void handleExportDebugBundle(debugReq.data).then(sendResponse);
      return true;
    }

    return false;
  });
});

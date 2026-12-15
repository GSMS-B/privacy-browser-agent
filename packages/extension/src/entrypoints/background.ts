import {
  CaptureAxTreeRequestSchema,
  CaptureAxTreeResponseSchema,
  CapturePageRequestSchema,
  CapturePageResponseSchema,
  ClearVaultRequestSchema,
  ClearVaultResponseSchema,
  DeleteProviderRequestSchema,
  DeleteProviderResponseSchema,
  ExportDebugBundleRequestSchema,
  ExportDebugBundleResponseSchema,
  GetVaultRequestSchema,
  GetVaultResponseSchema,
  ListProvidersRequestSchema,
  ListProvidersResponseSchema,
  OpenAICompatibleAdapter,
  PageSnapshotSchema,
  SaveProviderRequestSchema,
  SaveProviderResponseSchema,
  TestProviderConnectionRequestSchema,
  TestProviderConnectionResponseSchema,
  TestProviderModelRequestSchema,
  TestProviderModelResponseSchema,
  compressSnapshot,
  diffSnapshots,
  mergeFrameSnapshots,
  runProviderModelEval,
  sanitizeSnapshotWithGate,
  scrubProviderSecrets,
  type CapturePageRequest,
  type PageSnapshot,
  type SaveProviderRequest,
} from '@privacy-agent/core';
import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { createChromeLocalProviderStore } from '../lib/provider-store';
import { formatCaptureError, isRestrictedUrl } from '../lib/tab-guard';
import { createChromeSessionVault } from '../lib/vault';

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

async function handleCapturePage(request: CapturePageRequest) {
  const { requestId } = request;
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

    const vault = createChromeSessionVault();
    const existingVaultMap = await vault.getAll();
    const policyInput = request.privacyPolicy ?? { endpointUrl: 'https://openrouter.ai/api/v1' };
    const privacyResult = await sanitizeSnapshotWithGate({
      snapshot: compressed,
      policyInput,
      existingVaultMap,
    });
    await vault.putMany(privacyResult.vaultEntries);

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
      ...(privacyResult.sanitizedObs !== undefined
        ? { sanitizedObs: privacyResult.sanitizedObs }
        : {}),
      policyDecision: privacyResult.policyDecision,
      findings: privacyResult.findings,
      findingsSummary: privacyResult.findingsSummary,
      blocked: privacyResult.blocked,
      ...(privacyResult.blockReason !== undefined
        ? { blockReason: privacyResult.blockReason }
        : {}),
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

async function handleGetVault(requestId: string) {
  try {
    const entries = await createChromeSessionVault().getAll();
    return GetVaultResponseSchema.parse({
      type: 'GET_VAULT_RESULT',
      requestId,
      ok: true,
      entries,
    });
  } catch (err) {
    return GetVaultResponseSchema.parse({
      type: 'GET_VAULT_RESULT',
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleClearVault(requestId: string) {
  try {
    const clearedEntries = await createChromeSessionVault().clear();
    return ClearVaultResponseSchema.parse({
      type: 'CLEAR_VAULT_RESULT',
      requestId,
      ok: true,
      clearedEntries,
    });
  } catch (err) {
    return ClearVaultResponseSchema.parse({
      type: 'CLEAR_VAULT_RESULT',
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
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
      { filename: `${folder}/snapshot.raw.json`, url: toJsonDataUrl(request.snapshot) },
      ...(request.sanitizedObs !== undefined
        ? [
            {
              filename: `${folder}/snapshot.sanitized.json`,
              url: toJsonDataUrl(request.sanitizedObs),
            },
          ]
        : []),
      { filename: `${folder}/screenshot.raw.png`, url: request.screenshotDataUrl },
      { filename: `${folder}/overlay.raw.png`, url: request.overlayDataUrl },
      ...(request.redactedScreenshotDataUrl !== undefined
        ? [
            {
              filename: `${folder}/screenshot.redacted.png`,
              url: request.redactedScreenshotDataUrl,
            },
          ]
        : []),
      ...(request.redactedOverlayDataUrl !== undefined
        ? [{ filename: `${folder}/overlay.redacted.png`, url: request.redactedOverlayDataUrl }]
        : []),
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

async function handleListProviders(requestId: string) {
  try {
    const store = createChromeLocalProviderStore();
    const providers = await store.listPublic();
    return ListProvidersResponseSchema.parse({
      type: 'LIST_PROVIDERS_RESULT',
      requestId,
      ok: true,
      providers,
    });
  } catch (err) {
    return ListProvidersResponseSchema.parse({
      type: 'LIST_PROVIDERS_RESULT',
      requestId,
      ok: false,
      error: scrubProviderSecrets(err instanceof Error ? err.message : String(err), []),
    });
  }
}

async function handleSaveProvider(req: SaveProviderRequest) {
  try {
    const store = createChromeLocalProviderStore();
    const provider = await store.save(req.provider, {
      keepExistingKeyIfEmpty: req.keepExistingKeyIfEmpty,
    });
    return SaveProviderResponseSchema.parse({
      type: 'SAVE_PROVIDER_RESULT',
      requestId: req.requestId,
      ok: true,
      provider,
    });
  } catch (err) {
    const secrets = req.provider.apiKey ? [req.provider.apiKey] : [];
    return SaveProviderResponseSchema.parse({
      type: 'SAVE_PROVIDER_RESULT',
      requestId: req.requestId,
      ok: false,
      error: scrubProviderSecrets(err instanceof Error ? err.message : String(err), secrets),
    });
  }
}

async function handleDeleteProvider(requestId: string, providerId: string) {
  try {
    const store = createChromeLocalProviderStore();
    await store.remove(providerId);
    return DeleteProviderResponseSchema.parse({
      type: 'DELETE_PROVIDER_RESULT',
      requestId,
      ok: true,
    });
  } catch (err) {
    return DeleteProviderResponseSchema.parse({
      type: 'DELETE_PROVIDER_RESULT',
      requestId,
      ok: false,
      error: scrubProviderSecrets(err instanceof Error ? err.message : String(err), []),
    });
  }
}

async function handleTestProviderConnection(requestId: string, providerId: string) {
  let providerApiKey: string | undefined;
  try {
    const store = createChromeLocalProviderStore();
    const provider = await store.getDecrypted(providerId);
    if (!provider) {
      return TestProviderConnectionResponseSchema.parse({
        type: 'TEST_PROVIDER_CONNECTION_RESULT',
        requestId,
        ok: false,
        error: `Provider "${providerId}" was not found.`,
      });
    }
    providerApiKey = provider.apiKey;
    const adapter = new OpenAICompatibleAdapter();
    const result = await adapter.listModels(provider, 12_000);
    return TestProviderConnectionResponseSchema.parse({
      type: 'TEST_PROVIDER_CONNECTION_RESULT',
      requestId,
      ok: result.ok,
      ...(result.models.length > 0 ? { models: result.models } : {}),
      latencyMs: result.latencyMs,
      ...(result.error !== undefined ? { error: result.error } : {}),
    });
  } catch (err) {
    return TestProviderConnectionResponseSchema.parse({
      type: 'TEST_PROVIDER_CONNECTION_RESULT',
      requestId,
      ok: false,
      error: scrubProviderSecrets(
        err instanceof Error ? err.message : String(err),
        providerApiKey ? [providerApiKey] : [],
      ),
    });
  }
}

async function handleTestProviderModel(requestId: string, providerId: string) {
  let providerApiKey: string | undefined;
  try {
    const store = createChromeLocalProviderStore();
    const provider = await store.getDecrypted(providerId);
    if (!provider) {
      return TestProviderModelResponseSchema.parse({
        type: 'TEST_PROVIDER_MODEL_RESULT',
        requestId,
        ok: false,
        error: `Provider "${providerId}" was not found.`,
      });
    }
    providerApiKey = provider.apiKey;
    const adapter = new OpenAICompatibleAdapter();
    const evalResult = await runProviderModelEval(adapter, provider);
    return TestProviderModelResponseSchema.parse({
      type: 'TEST_PROVIDER_MODEL_RESULT',
      requestId,
      ok: evalResult.ok,
      evalResult,
      ...(evalResult.error !== undefined ? { error: evalResult.error } : {}),
    });
  } catch (err) {
    return TestProviderModelResponseSchema.parse({
      type: 'TEST_PROVIDER_MODEL_RESULT',
      requestId,
      ok: false,
      error: scrubProviderSecrets(
        err instanceof Error ? err.message : String(err),
        providerApiKey ? [providerApiKey] : [],
      ),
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
      void handleCapturePage(pageReq.data).then(sendResponse);
      return true;
    }

    const clearReq = ClearVaultRequestSchema.safeParse(message);
    if (clearReq.success) {
      void handleClearVault(clearReq.data.requestId).then(sendResponse);
      return true;
    }

    const getVaultReq = GetVaultRequestSchema.safeParse(message);
    if (getVaultReq.success) {
      void handleGetVault(getVaultReq.data.requestId).then(sendResponse);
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

    const listProvidersReq = ListProvidersRequestSchema.safeParse(message);
    if (listProvidersReq.success) {
      void handleListProviders(listProvidersReq.data.requestId).then(sendResponse);
      return true;
    }

    const saveProviderReq = SaveProviderRequestSchema.safeParse(message);
    if (saveProviderReq.success) {
      void handleSaveProvider(saveProviderReq.data).then(sendResponse);
      return true;
    }

    const deleteProviderReq = DeleteProviderRequestSchema.safeParse(message);
    if (deleteProviderReq.success) {
      void handleDeleteProvider(
        deleteProviderReq.data.requestId,
        deleteProviderReq.data.providerId,
      ).then(sendResponse);
      return true;
    }

    const testConnReq = TestProviderConnectionRequestSchema.safeParse(message);
    if (testConnReq.success) {
      void handleTestProviderConnection(
        testConnReq.data.requestId,
        testConnReq.data.providerId,
      ).then(sendResponse);
      return true;
    }

    const testModelReq = TestProviderModelRequestSchema.safeParse(message);
    if (testModelReq.success) {
      void handleTestProviderModel(testModelReq.data.requestId, testModelReq.data.providerId).then(
        sendResponse,
      );
      return true;
    }

    return false;
  });
});

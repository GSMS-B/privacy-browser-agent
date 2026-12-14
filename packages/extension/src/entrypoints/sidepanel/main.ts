import {
  CaptureAxTreeResponseSchema,
  CapturePageResponseSchema,
  ExportDebugBundleResponseSchema,
  parsePackageHealth,
  type CaptureAxTreeRequest,
  type CapturePageRequest,
  type CaptureTimings,
  type ExportDebugBundleRequest,
  type PageSnapshot,
  type SnapshotDiff,
} from '@privacy-agent/core';
import { sendTypedRequest } from '../../lib/messaging';
import { renderSnapshotOverlay } from '../../lib/overlay';

const coreStatusEl = document.getElementById('core-status');
const captureBtn = document.getElementById('capture-btn') as HTMLButtonElement | null;
const downloadBtn = document.getElementById('download-btn') as HTMLButtonElement | null;
const downloadOverlayBtn = document.getElementById(
  'download-overlay-btn',
) as HTMLButtonElement | null;
const exportDebugBtn = document.getElementById('export-debug-btn') as HTMLButtonElement | null;
const axtreeBtn = document.getElementById('axtree-btn') as HTMLButtonElement | null;
const statusBox = document.getElementById('status-box');
const canvasWarningEl = document.getElementById('canvas-warning');
const statElementsEl = document.getElementById('stat-elements');
const statTokensEl = document.getElementById('stat-tokens');
const statQualityEl = document.getElementById('stat-quality');
const statDiffEl = document.getElementById('stat-diff');
const overlaySection = document.getElementById('overlay-section');
const overlayPreviewEl = document.getElementById('overlay-preview') as HTMLImageElement | null;
const filterInput = document.getElementById('filter-input') as HTMLInputElement | null;
const elementListEl = document.getElementById('element-list');

let latestSnapshot: PageSnapshot | null = null;
let latestScreenshotUrl: string | null = null;
let latestOverlayUrl: string | null = null;
let latestTimings: CaptureTimings | undefined;

const isDevBuild = import.meta.env.VITE_DEV_DEBUGGER === 'true';

if (coreStatusEl) {
  const health = parsePackageHealth({ package: '@privacy-agent/core', ready: true });
  coreStatusEl.textContent = health.ready
    ? isDevBuild
      ? 'Screens v2 (Dev Debug)'
      : 'Screens v2'
    : 'Error';
}

if (isDevBuild) {
  axtreeBtn?.classList.remove('hidden');
  exportDebugBtn?.classList.remove('hidden');
}

function setStatus(message: string, isError = false): void {
  if (!statusBox) {
    return;
  }
  statusBox.textContent = message;
  statusBox.classList.toggle('error', isError);
}

function downloadBlobUrl(filename: string, url: string, revokeAfter = false): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  if (revokeAfter) {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function downloadJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlobUrl(filename, URL.createObjectURL(blob), true);
}

function formatFolderTimestamp(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

function renderElements(snapshot: PageSnapshot | null, query: string): void {
  if (!elementListEl) {
    return;
  }
  elementListEl.textContent = '';
  if (!snapshot) {
    return;
  }

  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? snapshot.elements.filter(
        (el) =>
          el.id.toLowerCase().includes(needle) ||
          el.role.toLowerCase().includes(needle) ||
          el.name.toLowerCase().includes(needle),
      )
    : snapshot.elements;

  for (const el of filtered) {
    const li = document.createElement('li');
    li.className = 'element-row';

    const idSpan = document.createElement('span');
    idSpan.className = 'el-id';
    idSpan.textContent = el.id;

    const roleSpan = document.createElement('span');
    roleSpan.className = 'el-role';
    roleSpan.textContent = el.frameId > 0 ? `${el.role} [f${el.frameId}]` : el.role;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'el-name';
    const displayName = el.name || el.text || el.placeholder || `(${el.tag})`;
    nameSpan.textContent = el.value ? `${displayName} = "${el.value}"` : displayName;

    li.append(idSpan, roleSpan, nameSpan);
    elementListEl.appendChild(li);
  }
}

function renderStats(snapshot: PageSnapshot, diff?: SnapshotDiff): void {
  if (statElementsEl) {
    const total = snapshot.totalElementsBeforeBudget;
    statElementsEl.textContent =
      snapshot.truncated && total !== undefined
        ? `${snapshot.elements.length} / ${total}`
        : `${snapshot.elements.length}`;
  }
  if (statTokensEl) {
    statTokensEl.textContent = `${snapshot.estimatedTokens ?? 0}`;
  }
  if (statQualityEl) {
    const q = snapshot.domQuality;
    statQualityEl.textContent = q
      ? `${Math.round(q.visibleAreaCoverage * 100)}% DOM / ${q.canvasCount} canvas`
      : '-';
  }
  if (statDiffEl) {
    const dpr = snapshot.viewport.devicePixelRatio ?? 1;
    const diffPart = diff
      ? `+${diff.added.length} ~${diff.changed.length} -${diff.removedIds.length}`
      : 'initial';
    statDiffEl.textContent = `${dpr.toFixed(2)}x | ${diffPart}`;
  }

  if (canvasWarningEl) {
    const q = snapshot.domQuality;
    if (q?.likelyCanvasPage) {
      canvasWarningEl.textContent = q.reason ?? 'Likely canvas page';
      canvasWarningEl.classList.remove('hidden');
    } else {
      canvasWarningEl.classList.add('hidden');
    }
  }
}

async function capturePage(): Promise<void> {
  if (captureBtn) {
    captureBtn.disabled = true;
  }
  setStatus('Capturing page snapshot and screenshot...');

  try {
    const request: CapturePageRequest = {
      type: 'CAPTURE_PAGE',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    const response = await sendTypedRequest(request, CapturePageResponseSchema, 8000);
    if (!response.ok || !response.snapshot) {
      throw new Error(response.error ?? 'Unknown capture failure.');
    }

    const snapshot = response.snapshot;
    latestSnapshot = snapshot;
    latestScreenshotUrl = response.screenshotDataUrl ?? null;
    latestTimings = response.timings;
    latestOverlayUrl = latestScreenshotUrl
      ? await renderSnapshotOverlay(latestScreenshotUrl, snapshot)
      : null;

    if (downloadBtn) downloadBtn.disabled = false;
    if (downloadOverlayBtn) downloadOverlayBtn.disabled = !latestOverlayUrl;
    if (exportDebugBtn) exportDebugBtn.disabled = !(latestScreenshotUrl && latestOverlayUrl);

    if (overlaySection && overlayPreviewEl && latestOverlayUrl) {
      overlayPreviewEl.src = latestOverlayUrl;
      overlaySection.classList.remove('hidden');
    }

    renderStats(snapshot, response.diff);
    renderElements(snapshot, filterInput?.value ?? '');
    setStatus(`Captured ${snapshot.url}`);
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  } finally {
    if (captureBtn) {
      captureBtn.disabled = false;
    }
  }
}

async function exportDebugBundle(): Promise<void> {
  if (!latestSnapshot || !latestScreenshotUrl || !latestOverlayUrl) {
    return;
  }
  if (exportDebugBtn) exportDebugBtn.disabled = true;
  setStatus('Exporting debug bundle to Downloads/agent-debug/...');

  try {
    const request: ExportDebugBundleRequest = {
      type: 'EXPORT_DEBUG_BUNDLE',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      folderTimestamp: formatFolderTimestamp(),
      snapshot: latestSnapshot,
      screenshotDataUrl: latestScreenshotUrl,
      overlayDataUrl: latestOverlayUrl,
      ...(latestTimings !== undefined ? { timings: latestTimings } : {}),
    };
    const response = await sendTypedRequest(request, ExportDebugBundleResponseSchema, 8000);
    if (!response.ok) {
      throw new Error(response.error ?? 'Debug export failed.');
    }
    setStatus(`Saved debug bundle to ${response.folder}`);
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  } finally {
    if (exportDebugBtn) exportDebugBtn.disabled = false;
  }
}

async function captureAxTree(): Promise<void> {
  if (axtreeBtn) {
    axtreeBtn.disabled = true;
  }
  setStatus('Capturing Chrome accessibility tree via debugger...');

  try {
    const request: CaptureAxTreeRequest = {
      type: 'CAPTURE_AX_TREE',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    const response = await sendTypedRequest(request, CaptureAxTreeResponseSchema, 8000);
    if (!response.ok || !response.nodes) {
      throw new Error(response.error ?? 'Accessibility tree capture failed.');
    }
    downloadJson('axtree.json', {
      capturedAt: new Date().toISOString(),
      nodeCount: response.nodes.length,
      nodes: response.nodes,
    });
    setStatus(`Downloaded axtree.json (${response.nodes.length} AX nodes).`);
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  } finally {
    if (axtreeBtn) {
      axtreeBtn.disabled = false;
    }
  }
}

captureBtn?.addEventListener('click', () => {
  void capturePage();
});

downloadBtn?.addEventListener('click', () => {
  if (latestSnapshot) {
    downloadJson('snapshot.json', latestSnapshot);
  }
});

downloadOverlayBtn?.addEventListener('click', () => {
  if (latestOverlayUrl) {
    downloadBlobUrl('overlay.png', latestOverlayUrl);
  }
});

exportDebugBtn?.addEventListener('click', () => {
  void exportDebugBundle();
});

axtreeBtn?.addEventListener('click', () => {
  void captureAxTree();
});

filterInput?.addEventListener('input', () => {
  renderElements(latestSnapshot, filterInput.value);
});

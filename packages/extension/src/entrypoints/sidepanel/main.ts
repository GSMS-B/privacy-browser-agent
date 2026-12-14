import {
  CaptureAxTreeResponseSchema,
  CapturePageResponseSchema,
  parsePackageHealth,
  type CaptureAxTreeRequest,
  type CapturePageRequest,
  type PageSnapshot,
  type SnapshotDiff,
} from '@privacy-agent/core';
import { sendTypedRequest } from '../../lib/messaging';

const coreStatusEl = document.getElementById('core-status');
const captureBtn = document.getElementById('capture-btn') as HTMLButtonElement | null;
const downloadBtn = document.getElementById('download-btn') as HTMLButtonElement | null;
const axtreeBtn = document.getElementById('axtree-btn') as HTMLButtonElement | null;
const statusBox = document.getElementById('status-box');
const statElementsEl = document.getElementById('stat-elements');
const statTokensEl = document.getElementById('stat-tokens');
const statHashEl = document.getElementById('stat-hash');
const statDiffEl = document.getElementById('stat-diff');
const filterInput = document.getElementById('filter-input') as HTMLInputElement | null;
const elementListEl = document.getElementById('element-list');

let latestSnapshot: PageSnapshot | null = null;

if (coreStatusEl) {
  const health = parsePackageHealth({ package: '@privacy-agent/core', ready: true });
  coreStatusEl.textContent = health.ready ? 'Eyes v1' : 'Error';
}

if (axtreeBtn && import.meta.env.VITE_DEV_DEBUGGER === 'true') {
  axtreeBtn.classList.remove('hidden');
}

function setStatus(message: string, isError = false): void {
  if (!statusBox) {
    return;
  }
  statusBox.textContent = message;
  statusBox.classList.toggle('error', isError);
}

function downloadJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  if (statHashEl) {
    statHashEl.textContent = `${snapshot.frames.length}f / ${snapshot.hash.slice(0, 8)}`;
  }
  if (statDiffEl) {
    statDiffEl.textContent = diff
      ? `+${diff.added.length} ~${diff.changed.length} -${diff.removedIds.length}`
      : 'initial';
  }
}

async function capturePage(): Promise<void> {
  if (captureBtn) {
    captureBtn.disabled = true;
  }
  setStatus('Capturing active tab...');

  try {
    const request: CapturePageRequest = {
      type: 'CAPTURE_PAGE',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    const response = await sendTypedRequest(request, CapturePageResponseSchema, 6000);
    if (!response.ok || !response.snapshot) {
      throw new Error(response.error ?? 'Unknown capture failure.');
    }

    const snapshot = response.snapshot;
    latestSnapshot = snapshot;
    if (downloadBtn) {
      downloadBtn.disabled = false;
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

axtreeBtn?.addEventListener('click', () => {
  void captureAxTree();
});

filterInput?.addEventListener('input', () => {
  renderElements(latestSnapshot, filterInput.value);
});

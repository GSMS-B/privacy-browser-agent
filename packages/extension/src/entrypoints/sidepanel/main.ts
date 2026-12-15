import {
  CaptureAxTreeResponseSchema,
  CapturePageResponseSchema,
  ClearVaultResponseSchema,
  ExportDebugBundleResponseSchema,
  GetVaultResponseSchema,
  parsePackageHealth,
  type CaptureAxTreeRequest,
  type CapturePageRequest,
  type CaptureTimings,
  type ClearVaultRequest,
  type CustomPatternRule,
  type ExportDebugBundleRequest,
  type FindingsSummary,
  type GetVaultRequest,
  type PageSnapshot,
  type PolicyDecision,
  type PolicyPreviewInput,
  type SanitizedObs,
} from '@privacy-agent/core';
import { browser } from 'wxt/browser';
import { sendTypedRequest } from '../../lib/messaging';
import { renderSnapshotOverlay } from '../../lib/overlay';
import { redactScreenshot, renderRedactedSnapshotOverlay } from '../../lib/screenshot-redactor';

const coreStatusEl = document.getElementById('core-status');
const openOptionsBtn = document.getElementById('open-options-btn') as HTMLButtonElement | null;
const policyPresetEl = document.getElementById('policy-preset') as HTMLSelectElement | null;
const directSecretModeEl = document.getElementById(
  'direct-secret-mode',
) as HTMLSelectElement | null;
const customPatternsEl = document.getElementById(
  'custom-patterns-input',
) as HTMLInputElement | null;
const simulateFailEl = document.getElementById('simulate-fail-closed') as HTMLInputElement | null;
const allowDegradedEl = document.getElementById('allow-degraded-mode') as HTMLInputElement | null;
const revealVaultEl = document.getElementById('reveal-vault-values') as HTMLInputElement | null;
const vaultCountEl = document.getElementById('vault-count');
const vaultListEl = document.getElementById('vault-list');
const captureBtn = document.getElementById('capture-btn') as HTMLButtonElement | null;
const clearVaultBtn = document.getElementById('clear-vault-btn') as HTMLButtonElement | null;
const downloadSanitizedBtn = document.getElementById(
  'download-sanitized-btn',
) as HTMLButtonElement | null;
const downloadRedactedShotBtn = document.getElementById(
  'download-redacted-shot-btn',
) as HTMLButtonElement | null;
const downloadRedactedOverlayBtn = document.getElementById(
  'download-redacted-overlay-btn',
) as HTMLButtonElement | null;
const downloadBtn = document.getElementById('download-btn') as HTMLButtonElement | null;
const downloadOverlayBtn = document.getElementById(
  'download-overlay-btn',
) as HTMLButtonElement | null;
const exportDebugBtn = document.getElementById('export-debug-btn') as HTMLButtonElement | null;
const axtreeBtn = document.getElementById('axtree-btn') as HTMLButtonElement | null;
const statusBox = document.getElementById('status-box');
const privacyBannerEl = document.getElementById('privacy-banner');
const canvasWarningEl = document.getElementById('canvas-warning');
const statElementsEl = document.getElementById('stat-elements');
const statTokensEl = document.getElementById('stat-tokens');
const statQualityEl = document.getElementById('stat-quality');
const statDiffEl = document.getElementById('stat-diff');
const tabCompareBtn = document.getElementById('tab-compare') as HTMLButtonElement | null;
const tabPayloadBtn = document.getElementById('tab-payload') as HTMLButtonElement | null;
const tabOverlayBtn = document.getElementById('tab-overlay') as HTMLButtonElement | null;
const viewCompareEl = document.getElementById('view-compare');
const viewPayloadEl = document.getElementById('view-payload');
const viewOverlayEl = document.getElementById('view-overlay');
const onlyRedactedEl = document.getElementById('only-redacted') as HTMLInputElement | null;
const showRawOverlayEl = document.getElementById('show-raw-overlay') as HTMLInputElement | null;
const filterInput = document.getElementById('filter-input') as HTMLInputElement | null;
const elementListEl = document.getElementById('element-list');
const exactPayloadTextEl = document.getElementById('exact-payload-text');
const exactPayloadJsonEl = document.getElementById('exact-payload-json');
const overlayPreviewEl = document.getElementById('overlay-preview') as HTMLImageElement | null;

let latestSnapshot: PageSnapshot | null = null;
let latestSanitizedObs: SanitizedObs | null = null;
let latestScreenshotUrl: string | null = null;
let latestOverlayUrl: string | null = null;
let latestRedactedScreenshotUrl: string | null = null;
let latestRedactedOverlayUrl: string | null = null;
let latestTimings: CaptureTimings | undefined;
let latestVaultEntries: Record<string, string> = {};

const isDevBuild = import.meta.env.VITE_DEV_DEBUGGER === 'true';

if (coreStatusEl) {
  const health = parsePackageHealth({ package: '@privacy-agent/core', ready: true });
  coreStatusEl.textContent = health.ready
    ? isDevBuild
      ? 'Providers v4 (Dev Debug)'
      : 'Providers v4'
    : 'Error';
}

openOptionsBtn?.addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
});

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

function setActiveTab(tab: 'compare' | 'payload' | 'overlay'): void {
  tabCompareBtn?.classList.toggle('active', tab === 'compare');
  tabPayloadBtn?.classList.toggle('active', tab === 'payload');
  tabOverlayBtn?.classList.toggle('active', tab === 'overlay');
  viewCompareEl?.classList.toggle('hidden', tab !== 'compare');
  viewPayloadEl?.classList.toggle('hidden', tab !== 'payload');
  viewOverlayEl?.classList.toggle('hidden', tab !== 'overlay');
}

function parseCustomPatterns(raw: string): CustomPatternRule[] {
  const rules: CustomPatternRule[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const label = trimmed.slice(0, eqIdx).trim();
    const pattern = trimmed.slice(eqIdx + 1).trim();
    if (label && pattern) {
      rules.push({ label, pattern });
    }
  }
  return rules;
}

function buildPolicyPreviewInput(): PolicyPreviewInput {
  const preset = policyPresetEl?.value ?? 'cloud_free';
  const simulateDetectorFailure = Boolean(simulateFailEl?.checked);
  const allowDegradedMode = Boolean(allowDegradedEl?.checked);
  const keepSecretRefs = (directSecretModeEl?.value ?? 'secrets_only') !== 'off';
  const customPatterns = parseCustomPatterns(customPatternsEl?.value ?? '');
  const common = {
    simulateDetectorFailure,
    allowDegradedMode,
    ...(customPatterns.length > 0 ? { customPatterns } : {}),
  };

  switch (preset) {
    case 'cloud_paid':
      return {
        endpointUrl: 'https://api.openai.com/v1/chat/completions',
        isPaidTier: true,
        ...common,
      };
    case 'localhost':
      return {
        endpointUrl: 'http://localhost:1234/v1/chat/completions',
        keepSecretRefs,
        ...common,
      };
    case 'lan_untrusted':
      return {
        endpointUrl: 'http://192.168.1.50:1234/v1/chat/completions',
        ...common,
      };
    default:
      return {
        endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
        ...common,
      };
  }
}

function formatElementPreview(el: {
  name: string;
  text?: string | undefined;
  value?: string | undefined;
  placeholder?: string | undefined;
  tag: string;
  valueState?: string | undefined;
}): string {
  const label = el.name || el.text || el.placeholder || `(${el.tag})`;
  const parts = [label];
  if (el.value !== undefined && el.value.length > 0) {
    parts.push(`val="${el.value}"`);
  }
  if (el.valueState !== undefined) {
    parts.push(`[${el.valueState}]`);
  }
  return parts.join(' ');
}

function renderBeforeAfter(
  beforeSnap: PageSnapshot | null,
  afterObs: SanitizedObs | null,
  query: string,
  blocked = false,
): void {
  if (!elementListEl) {
    return;
  }
  elementListEl.textContent = '';
  if (!beforeSnap) {
    return;
  }

  const afterById = new Map((afterObs?.elements ?? []).map((el) => [el.id, el]));
  const needle = query.trim().toLowerCase();
  const showOnlyRedacted = Boolean(onlyRedactedEl?.checked);

  for (const rawEl of beforeSnap.elements) {
    const sanEl = afterById.get(rawEl.id);
    const beforeStr = formatElementPreview(rawEl);
    const afterStr = blocked
      ? '(BLOCKED — not sent)'
      : sanEl
        ? formatElementPreview(sanEl)
        : beforeStr;
    const rawVal = rawEl.value && rawEl.value.length > 0 ? rawEl.value : undefined;
    const sanVal = sanEl?.value && sanEl.value.length > 0 ? sanEl.value : undefined;
    const rawPlaceholder =
      rawEl.placeholder && rawEl.placeholder.length > 0 ? rawEl.placeholder : undefined;
    const sanPlaceholder =
      sanEl?.placeholder && sanEl.placeholder.length > 0 ? sanEl.placeholder : undefined;
    const isChanged =
      !blocked &&
      sanEl !== undefined &&
      (sanEl.name !== rawEl.name ||
        sanEl.text !== rawEl.text ||
        rawVal !== sanVal ||
        rawPlaceholder !== sanPlaceholder);

    if (showOnlyRedacted && !isChanged) {
      continue;
    }
    if (
      needle &&
      !rawEl.id.toLowerCase().includes(needle) &&
      !rawEl.role.toLowerCase().includes(needle) &&
      !beforeStr.toLowerCase().includes(needle) &&
      !afterStr.toLowerCase().includes(needle)
    ) {
      continue;
    }

    const li = document.createElement('li');
    li.className = isChanged ? 'compare-row changed' : 'compare-row';

    const head = document.createElement('div');
    head.className = 'row-head';

    const left = document.createElement('span');
    const idSpan = document.createElement('span');
    idSpan.className = 'el-id';
    idSpan.textContent = `${rawEl.id} `;
    const roleSpan = document.createElement('span');
    roleSpan.className = 'el-role';
    roleSpan.textContent = rawEl.frameId > 0 ? `${rawEl.role} [f${rawEl.frameId}]` : rawEl.role;
    left.append(idSpan, roleSpan);
    head.appendChild(left);

    if (isChanged) {
      const badge = document.createElement('span');
      badge.className = 'pill';
      badge.textContent = 'REDACTED';
      head.appendChild(badge);
    }

    const grid = document.createElement('div');
    grid.className = 'diff-grid';

    const beforeCell = document.createElement('div');
    beforeCell.className = 'diff-cell';
    const beforeLabel = document.createElement('span');
    beforeLabel.className = 'diff-label';
    beforeLabel.textContent = 'Before (local DOM)';
    const beforeVal = document.createTextNode(beforeStr);
    beforeCell.append(beforeLabel, beforeVal);

    const afterCell = document.createElement('div');
    afterCell.className = 'diff-cell';
    const afterLabel = document.createElement('span');
    afterLabel.className = 'diff-label';
    afterLabel.textContent = 'After (outbound)';
    const afterVal = document.createTextNode(afterStr);
    afterCell.append(afterLabel, afterVal);

    grid.append(beforeCell, afterCell);
    li.append(head, grid);
    elementListEl.appendChild(li);
  }
}

function renderSummary(
  snapshot: PageSnapshot,
  sanitizedObs?: SanitizedObs,
  policyDecision?: PolicyDecision,
  findingsSummary?: FindingsSummary,
  blocked = false,
  blockReason?: string,
): void {
  if (statElementsEl) {
    statElementsEl.textContent = blocked
      ? `${snapshot.elements.length} / BLOCKED`
      : `${snapshot.elements.length} / ${sanitizedObs?.elements.length ?? snapshot.elements.length}`;
  }
  if (statTokensEl) {
    statTokensEl.textContent = blocked ? '0' : `${sanitizedObs?.estimatedTokens ?? 0}`;
  }
  if (statQualityEl) {
    const q = snapshot.domQuality;
    statQualityEl.textContent = q
      ? `${Math.round(q.visibleAreaCoverage * 100)}% DOM / ${q.canvasCount} canvas`
      : '-';
  }
  if (statDiffEl) {
    const dpr = snapshot.viewport.devicePixelRatio ?? 1;
    const redactions = sanitizedObs?.redactionCount ?? 0;
    statDiffEl.textContent = blocked
      ? `BLOCKED | ${dpr.toFixed(2)}x`
      : `${redactions} masked | ${dpr.toFixed(2)}x`;
  }

  if (privacyBannerEl && policyDecision) {
    privacyBannerEl.classList.remove('hidden', 'shield-ok', 'shield-block');
    if (blocked) {
      privacyBannerEl.classList.add('shield-block');
      privacyBannerEl.textContent =
        blockReason ?? 'Outbound send blocked: privacy detector failed (fail-closed).';
    } else if (sanitizedObs?.downgradedToStructureOnly) {
      privacyBannerEl.textContent = `DEGRADED STRUCTURE-ONLY (${policyDecision.trustZone}): roles/states only (no text/values sent). Failed: ${findingsSummary?.failedDetectors.join(', ')}`;
    } else if (sanitizedObs) {
      const classCounts =
        findingsSummary?.countsByClass.map((c) => `${c.class}:${c.count}`).join(', ') || 'none';
      privacyBannerEl.classList.add('shield-ok');
      privacyBannerEl.textContent = `Shield: ${policyDecision.trustZone} -> ${policyDecision.privacyLevel} | Detectors: ${classCounts} | Unique masked: ${sanitizedObs.redactionCount}`;
    }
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

  if (exactPayloadTextEl) {
    exactPayloadTextEl.textContent = blocked
      ? `BLOCKED BY FAIL-CLOSED SHIELD: ${blockReason ?? 'detector failure'}`
      : (sanitizedObs?.promptText ?? '(unavailable)');
  }
  if (exactPayloadJsonEl) {
    exactPayloadJsonEl.textContent = blocked
      ? '(nothing serialized or sent)'
      : sanitizedObs
        ? JSON.stringify(sanitizedObs, null, 2)
        : '(unavailable)';
  }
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

function renderVaultEntries(): void {
  const entries = Object.entries(latestVaultEntries);
  if (vaultCountEl) {
    vaultCountEl.textContent = `${entries.length} saved`;
  }
  if (!vaultListEl) {
    return;
  }
  vaultListEl.replaceChildren();
  if (entries.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'muted';
    empty.textContent = '(vault empty — capture a page to store placeholders)';
    vaultListEl.appendChild(empty);
    return;
  }
  const reveal = Boolean(revealVaultEl?.checked);
  for (const [placeholder, rawValue] of entries) {
    const li = document.createElement('li');
    li.className = 'vault-item';
    const keySpan = document.createElement('span');
    keySpan.className = 'vault-key';
    keySpan.textContent = placeholder;
    const valSpan = document.createElement('span');
    valSpan.className = 'vault-val';
    valSpan.textContent = reveal ? rawValue : `•••• (${rawValue.length} chars)`;
    li.append(keySpan, valSpan);
    vaultListEl.appendChild(li);
  }
}

async function refreshVaultView(): Promise<void> {
  try {
    const request: GetVaultRequest = {
      type: 'GET_VAULT',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    const response = await sendTypedRequest(request, GetVaultResponseSchema, 4000);
    if (response.ok && response.entries) {
      latestVaultEntries = response.entries;
      renderVaultEntries();
    }
  } catch {
    // Sidepanel vault refresh is non-fatal if background restarts between actions.
  }
}

function updateOverlayPreviewImage(): void {
  if (!overlayPreviewEl) {
    return;
  }
  const showRaw = Boolean(showRawOverlayEl?.checked);
  const src = showRaw ? latestOverlayUrl : (latestRedactedOverlayUrl ?? latestOverlayUrl);
  if (src) {
    overlayPreviewEl.src = src;
  }
}

async function capturePage(): Promise<void> {
  if (captureBtn) {
    captureBtn.disabled = true;
  }
  setStatus('Capturing page and applying Shield 3.2 privacy gate...');

  try {
    const request: CapturePageRequest = {
      type: 'CAPTURE_PAGE',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
      privacyPolicy: buildPolicyPreviewInput(),
    };
    const response = await sendTypedRequest(request, CapturePageResponseSchema, 8000);
    if (!response.ok || !response.snapshot) {
      throw new Error(response.error ?? 'Unknown capture failure.');
    }

    latestSnapshot = response.snapshot;
    latestSanitizedObs = response.sanitizedObs ?? null;
    latestScreenshotUrl = response.screenshotDataUrl ?? null;
    latestTimings = response.timings;
    latestOverlayUrl = latestScreenshotUrl
      ? await renderSnapshotOverlay(latestScreenshotUrl, response.snapshot)
      : null;

    if (latestScreenshotUrl && response.policyDecision) {
      latestRedactedScreenshotUrl = await redactScreenshot(
        latestScreenshotUrl,
        response.snapshot,
        response.policyDecision,
        response.findings ?? [],
      );
      latestRedactedOverlayUrl = await renderRedactedSnapshotOverlay(
        latestRedactedScreenshotUrl,
        response.snapshot,
      );
    } else {
      latestRedactedScreenshotUrl = null;
      latestRedactedOverlayUrl = null;
    }

    const isBlocked = Boolean(response.blocked);
    if (downloadSanitizedBtn) downloadSanitizedBtn.disabled = !latestSanitizedObs || isBlocked;
    if (downloadRedactedShotBtn) downloadRedactedShotBtn.disabled = !latestRedactedScreenshotUrl;
    if (downloadRedactedOverlayBtn) downloadRedactedOverlayBtn.disabled = !latestRedactedOverlayUrl;
    if (downloadBtn) downloadBtn.disabled = false;
    if (downloadOverlayBtn) downloadOverlayBtn.disabled = !latestOverlayUrl;
    if (exportDebugBtn) exportDebugBtn.disabled = !(latestScreenshotUrl && latestOverlayUrl);
    updateOverlayPreviewImage();

    renderSummary(
      response.snapshot,
      response.sanitizedObs,
      response.policyDecision,
      response.findingsSummary,
      isBlocked,
      response.blockReason,
    );
    renderBeforeAfter(response.snapshot, latestSanitizedObs, filterInput?.value ?? '', isBlocked);
    await refreshVaultView();
    const displayUrl = response.sanitizedObs?.url ?? response.snapshot.url;
    setStatus(
      isBlocked ? `Blocked outbound payload for ${displayUrl}` : `Captured ${displayUrl}`,
      isBlocked,
    );
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  } finally {
    if (captureBtn) {
      captureBtn.disabled = false;
    }
  }
}

async function clearSessionVault(): Promise<void> {
  if (clearVaultBtn) clearVaultBtn.disabled = true;
  try {
    const request: ClearVaultRequest = {
      type: 'CLEAR_VAULT',
      requestId: crypto.randomUUID(),
      timestamp: Date.now(),
    };
    const response = await sendTypedRequest(request, ClearVaultResponseSchema, 5000);
    if (!response.ok) {
      throw new Error(response.error ?? 'Failed to clear vault.');
    }
    setStatus(`Session vault wiped (${response.clearedEntries ?? 0} entries removed).`);
    latestVaultEntries = {};
    renderVaultEntries();
  } catch (err) {
    setStatus(err instanceof Error ? err.message : String(err), true);
  } finally {
    if (clearVaultBtn) clearVaultBtn.disabled = false;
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
      ...(latestSanitizedObs ? { sanitizedObs: latestSanitizedObs } : {}),
      screenshotDataUrl: latestScreenshotUrl,
      overlayDataUrl: latestOverlayUrl,
      ...(latestRedactedScreenshotUrl
        ? { redactedScreenshotDataUrl: latestRedactedScreenshotUrl }
        : {}),
      ...(latestRedactedOverlayUrl ? { redactedOverlayDataUrl: latestRedactedOverlayUrl } : {}),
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
  if (axtreeBtn) axtreeBtn.disabled = true;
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
    if (axtreeBtn) axtreeBtn.disabled = false;
  }
}

captureBtn?.addEventListener('click', () => void capturePage());
clearVaultBtn?.addEventListener('click', () => void clearSessionVault());
for (const el of [policyPresetEl, directSecretModeEl, simulateFailEl, allowDegradedEl]) {
  el?.addEventListener('change', () => {
    if (latestSnapshot && !captureBtn?.disabled) {
      void capturePage();
    }
  });
}

tabCompareBtn?.addEventListener('click', () => setActiveTab('compare'));
tabPayloadBtn?.addEventListener('click', () => setActiveTab('payload'));
tabOverlayBtn?.addEventListener('click', () => setActiveTab('overlay'));

downloadSanitizedBtn?.addEventListener('click', () => {
  if (latestSanitizedObs) downloadJson('snapshot.sanitized.json', latestSanitizedObs);
});
downloadRedactedShotBtn?.addEventListener('click', () => {
  if (latestRedactedScreenshotUrl) {
    downloadBlobUrl('screenshot.redacted.png', latestRedactedScreenshotUrl);
  }
});
downloadRedactedOverlayBtn?.addEventListener('click', () => {
  if (latestRedactedOverlayUrl) {
    downloadBlobUrl('overlay.redacted.png', latestRedactedOverlayUrl);
  }
});
downloadBtn?.addEventListener('click', () => {
  if (latestSnapshot) downloadJson('snapshot.raw.json', latestSnapshot);
});
downloadOverlayBtn?.addEventListener('click', () => {
  if (latestOverlayUrl) downloadBlobUrl('overlay.raw.png', latestOverlayUrl);
});
showRawOverlayEl?.addEventListener('change', () => updateOverlayPreviewImage());
revealVaultEl?.addEventListener('change', () => renderVaultEntries());
void refreshVaultView();
exportDebugBtn?.addEventListener('click', () => void exportDebugBundle());
axtreeBtn?.addEventListener('click', () => void captureAxTree());

onlyRedactedEl?.addEventListener('change', () => {
  renderBeforeAfter(latestSnapshot, latestSanitizedObs, filterInput?.value ?? '');
});
filterInput?.addEventListener('input', () => {
  renderBeforeAfter(latestSnapshot, latestSanitizedObs, filterInput.value);
});

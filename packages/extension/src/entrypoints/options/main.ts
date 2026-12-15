import {
  DeleteProviderRequestSchema,
  DeleteProviderResponseSchema,
  ListProvidersRequestSchema,
  ListProvidersResponseSchema,
  PROVIDER_PRESETS,
  SaveProviderRequestSchema,
  SaveProviderResponseSchema,
  TestProviderConnectionRequestSchema,
  TestProviderConnectionResponseSchema,
  TestProviderModelRequestSchema,
  TestProviderModelResponseSchema,
  evaluatePolicyGate,
  getProviderPreset,
  type ModelEvalResult,
  type ProviderPresetId,
  type PublicProviderConfig,
} from '@privacy-agent/core';
import { browser } from 'wxt/browser';
import { sendTypedRequest } from '../../lib/messaging';

const LOCALHOST_ORIGINS = ['http://localhost/*', 'http://127.0.0.1/*', 'http://[::1]/*'];

const extIdEl = document.getElementById('ext-id');
const permBadgeEl = document.getElementById('localhost-perm-badge');
const requestLocalhostBtn = document.getElementById(
  'request-localhost-btn',
) as HTMLButtonElement | null;
const statusLineEl = document.getElementById('status-line');

const formHeadingEl = document.getElementById('form-heading');
const providerForm = document.getElementById('provider-form') as HTMLFormElement | null;
const providerIdInput = document.getElementById('provider-id') as HTMLInputElement | null;
const presetSelect = document.getElementById('preset-select') as HTMLSelectElement | null;
const nameInput = document.getElementById('name-input') as HTMLInputElement | null;
const baseUrlInput = document.getElementById('baseurl-input') as HTMLInputElement | null;
const modelInput = document.getElementById('model-input') as HTMLInputElement | null;
const discoveredModelsList = document.getElementById(
  'discovered-models',
) as HTMLDataListElement | null;
const apiKeyInput = document.getElementById('apikey-input') as HTMLInputElement | null;
const apiKeyHintEl = document.getElementById('apikey-hint');
const priorityInput = document.getElementById('priority-input') as HTMLInputElement | null;
const paidTierCheck = document.getElementById('paid-tier-check') as HTMLInputElement | null;
const trustedLanCheck = document.getElementById('trusted-lan-check') as HTMLInputElement | null;
const jsonModeCheck = document.getElementById('json-mode-check') as HTMLInputElement | null;
const enabledCheck = document.getElementById('enabled-check') as HTMLInputElement | null;

const trustPreviewBox = document.getElementById('trust-preview-box');
const corsHintBox = document.getElementById('cors-hint-box');
const resetFormBtn = document.getElementById('reset-form-btn') as HTMLButtonElement | null;
const refreshBtn = document.getElementById('refresh-btn') as HTMLButtonElement | null;
const providerListEl = document.getElementById('provider-list');

const testOutputCard = document.getElementById('test-output-card');
const testOutputTitle = document.getElementById('test-output-title');
const testOutputBody = document.getElementById('test-output-body');

let providersCache: PublicProviderConfig[] = [];
let editingProvider: PublicProviderConfig | null = null;
const extensionId = browser.runtime.id || '<EXTENSION_ID>';

if (extIdEl) {
  extIdEl.textContent = extensionId;
}

function makeRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function setStatus(message: string, tone: 'muted' | 'ok' | 'err' = 'muted'): void {
  if (!statusLineEl) return;
  statusLineEl.textContent = message;
  statusLineEl.style.color =
    tone === 'ok' ? 'var(--ok)' : tone === 'err' ? 'var(--err)' : 'inherit';
  statusLineEl.className = `status-line${tone === 'muted' ? ' muted' : ''}`;
}

function populatePresets(): void {
  if (!presetSelect) return;
  presetSelect.innerHTML = '';
  for (const preset of PROVIDER_PRESETS) {
    const opt = document.createElement('option');
    opt.value = preset.id;
    opt.textContent = `${preset.displayName} (${preset.isLocal ? 'Local' : 'Cloud'})`;
    presetSelect.appendChild(opt);
  }
  presetSelect.value = 'gemini';
}

function updateTrustAndCorsPreview(): void {
  const url = baseUrlInput?.value.trim() ?? '';
  const presetId = (presetSelect?.value ?? 'custom') as ProviderPresetId;
  const preset = getProviderPreset(presetId);

  if (trustPreviewBox) {
    if (!url) {
      trustPreviewBox.textContent = 'Enter a Base URL to preview its Trust Zone and Privacy Level.';
    } else {
      let host;
      try {
        host = new URL(url).hostname;
      } catch {
        host = '';
      }
      const decision = evaluatePolicyGate({
        endpointUrl: url,
        isPaidTier: paidTierCheck?.checked ?? false,
        trustedLanHosts: trustedLanCheck?.checked && host ? [host] : [],
      });
      const zoneLine = `Trust Zone: ${decision.trustZone} -> Privacy Level: ${decision.privacyLevel.toUpperCase()}`;
      const explain =
        decision.trustZone === 'LOCAL_LOOPBACK'
          ? 'Local loopback keeps text unredacted in Direct mode while local secret references stay on.'
          : decision.trustZone === 'LOCAL_NETWORK'
            ? decision.privacyLevel === 'strict'
              ? 'LAN host is untrusted by default (Strict redaction). Check "Trust this LAN host" only for your own trusted machine.'
              : 'Trusted LAN host uses Balanced redaction.'
            : decision.privacyLevel === 'strict'
              ? 'Cloud Free tier applies Strict redaction (masks all detected PII + filled input values locally before sending).'
              : 'Cloud Paid tier applies Balanced redaction (masks sensitive PII classes + secrets locally).';
      trustPreviewBox.textContent = `${zoneLine} — ${explain}`;
    }
  }

  if (corsHintBox) {
    const rawHint = preset?.corsHint;
    if (rawHint) {
      const resolvedHint = rawHint.replaceAll('<EXTENSION_ID>', extensionId);
      corsHintBox.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = `${preset.displayName} CORS / Localhost hint: `;
      const span = document.createElement('span');
      span.className = 'mono';
      span.textContent = resolvedHint;
      corsHintBox.append(strong, span);
      corsHintBox.classList.remove('hidden');
    } else {
      corsHintBox.classList.add('hidden');
      corsHintBox.textContent = '';
    }
  }
}

function applyPresetDefaults(presetId: ProviderPresetId): void {
  const preset = getProviderPreset(presetId);
  if (!preset) return;
  if (nameInput) nameInput.value = preset.displayName;
  if (baseUrlInput) baseUrlInput.value = preset.defaultBaseUrl;
  if (modelInput) modelInput.value = preset.defaultModel;
  if (jsonModeCheck) jsonModeCheck.checked = preset.capabilities.jsonMode;
  if (paidTierCheck) paidTierCheck.checked = false;
  if (trustedLanCheck) trustedLanCheck.checked = false;
  if (apiKeyHintEl) {
    apiKeyHintEl.textContent = preset.requiresKey
      ? 'Required by this cloud provider. Encrypted with Web Crypto AES-GCM in chrome.storage.local.'
      : 'Optional for local servers.';
  }
  updateTrustAndCorsPreview();
}

function resetFormToNew(): void {
  editingProvider = null;
  if (formHeadingEl) formHeadingEl.textContent = 'Add Provider';
  if (providerIdInput) providerIdInput.value = '';
  if (presetSelect) {
    presetSelect.value = 'gemini';
    applyPresetDefaults('gemini');
  }
  if (apiKeyInput) apiKeyInput.value = '';
  if (priorityInput) priorityInput.value = String(providersCache.length);
  if (enabledCheck) enabledCheck.checked = true;
}

function loadProviderIntoForm(p: PublicProviderConfig): void {
  editingProvider = p;
  if (formHeadingEl) formHeadingEl.textContent = `Edit Provider: ${p.name}`;
  if (providerIdInput) providerIdInput.value = p.id;
  if (presetSelect) presetSelect.value = p.presetId;
  if (nameInput) nameInput.value = p.name;
  if (baseUrlInput) baseUrlInput.value = p.baseUrl;
  if (modelInput) modelInput.value = p.model;
  if (apiKeyInput) apiKeyInput.value = '';
  if (apiKeyHintEl) {
    apiKeyHintEl.textContent = p.hasKey
      ? 'An encrypted API key is already saved locally. Leave blank to keep it, or paste a new key to replace it.'
      : 'No API key saved yet.';
  }
  if (priorityInput) priorityInput.value = String(p.priority);
  if (paidTierCheck) paidTierCheck.checked = Boolean(p.isPaidTier);
  if (trustedLanCheck) trustedLanCheck.checked = Boolean(p.trustedLan);
  if (jsonModeCheck) jsonModeCheck.checked = p.capabilities.jsonMode;
  if (enabledCheck) enabledCheck.checked = p.enabled;
  updateTrustAndCorsPreview();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function refreshLocalhostPermissionBadge(): Promise<void> {
  if (!permBadgeEl) return;
  try {
    const granted = await browser.permissions.contains({ origins: LOCALHOST_ORIGINS });
    permBadgeEl.textContent = granted
      ? 'Localhost permission: Granted'
      : 'Localhost permission: Not requested';
    permBadgeEl.className = `pill ${granted ? 'ok' : 'warn'}`;
    if (requestLocalhostBtn) {
      requestLocalhostBtn.disabled = granted;
    }
  } catch {
    permBadgeEl.textContent = 'Localhost permission: Unavailable';
    permBadgeEl.className = 'pill warn';
  }
}

async function requestLocalhostPermission(): Promise<void> {
  try {
    const granted = await browser.permissions.request({ origins: LOCALHOST_ORIGINS });
    await refreshLocalhostPermissionBadge();
    setStatus(
      granted
        ? 'Localhost runtime permission granted (localhost / 127.0.0.1 / [::1] only).'
        : 'Localhost permission request was dismissed.',
      granted ? 'ok' : 'muted',
    );
  } catch (err) {
    setStatus(
      `Failed to request localhost permission: ${err instanceof Error ? err.message : String(err)}`,
      'err',
    );
  }
}

function populateModelDatalist(models: readonly string[]): void {
  if (!discoveredModelsList) return;
  discoveredModelsList.innerHTML = '';
  for (const id of models) {
    const opt = document.createElement('option');
    opt.value = id;
    discoveredModelsList.appendChild(opt);
  }
}

function renderConnectionResult(
  provider: PublicProviderConfig,
  models: readonly string[] | undefined,
  latencyMs: number | undefined,
  error: string | undefined,
): void {
  if (!testOutputCard || !testOutputTitle || !testOutputBody) return;
  testOutputCard.classList.remove('hidden');
  testOutputTitle.textContent = `Connection Check (GET /models) — ${provider.name}`;
  testOutputBody.innerHTML = '';

  const summary = document.createElement('div');
  if (error) {
    summary.className = 'pill err';
    summary.textContent = `Failed (${latencyMs ?? 0} ms): ${error}`;
    testOutputBody.appendChild(summary);
    return;
  }

  summary.className = 'pill ok';
  summary.textContent = `Connected in ${latencyMs ?? 0} ms — ${models?.length ?? 0} model(s) listed`;
  testOutputBody.appendChild(summary);

  if (models && models.length > 0) {
    populateModelDatalist(models);
    const help = document.createElement('div');
    help.className = 'muted';
    help.style.marginTop = '8px';
    help.textContent = 'Filter or page through all models, then click one to select it:';
    testOutputBody.appendChild(help);

    const PAGE_SIZE = 30;
    let currentPage = 0;
    let showAll = false;
    let filterQuery = '';

    const controls = document.createElement('div');
    controls.className = 'row';
    controls.style.marginTop = '8px';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.placeholder = `Filter ${models.length} models (e.g. flash, :free, llama, qwen)...`;
    searchInput.style.maxWidth = '320px';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.textContent = 'Prev';

    const pageInfo = document.createElement('span');
    pageInfo.className = 'muted';

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.textContent = 'Next';

    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.textContent = `Show all (${models.length})`;

    controls.append(searchInput, prevBtn, pageInfo, nextBtn, showAllBtn);
    testOutputBody.appendChild(controls);

    const chips = document.createElement('div');
    chips.className = 'model-chips';
    testOutputBody.appendChild(chips);

    const renderPage = (): void => {
      const q = filterQuery.trim().toLowerCase();
      const filtered = q ? models.filter((m) => m.toLowerCase().includes(q)) : models;
      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
      if (currentPage >= totalPages) currentPage = totalPages - 1;
      if (currentPage < 0) currentPage = 0;

      const slice = showAll
        ? filtered
        : filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

      chips.innerHTML = '';
      for (const modelId of slice) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mono';
        btn.textContent = modelId;
        btn.addEventListener('click', () => {
          loadProviderIntoForm(provider);
          if (modelInput) modelInput.value = modelId;
          setStatus(`Selected model "${modelId}" — click Save Provider to apply.`, 'ok');
        });
        chips.appendChild(btn);
      }

      if (filtered.length === 0) {
        pageInfo.textContent = 'No matching models';
        prevBtn.disabled = true;
        nextBtn.disabled = true;
      } else if (showAll) {
        pageInfo.textContent = `Showing all ${filtered.length} model(s)`;
        prevBtn.disabled = true;
        nextBtn.disabled = true;
      } else {
        const startIdx = currentPage * PAGE_SIZE + 1;
        const endIdx = Math.min(filtered.length, (currentPage + 1) * PAGE_SIZE);
        pageInfo.textContent = `Page ${currentPage + 1}/${totalPages} (${startIdx}-${endIdx} of ${filtered.length})`;
        prevBtn.disabled = currentPage === 0;
        nextBtn.disabled = currentPage >= totalPages - 1;
      }
      showAllBtn.textContent = showAll
        ? `Paginate (${PAGE_SIZE}/page)`
        : `Show all (${filtered.length})`;
    };

    searchInput.addEventListener('input', () => {
      filterQuery = searchInput.value;
      currentPage = 0;
      renderPage();
    });
    prevBtn.addEventListener('click', () => {
      currentPage -= 1;
      renderPage();
    });
    nextBtn.addEventListener('click', () => {
      currentPage += 1;
      renderPage();
    });
    showAllBtn.addEventListener('click', () => {
      showAll = !showAll;
      renderPage();
    });

    renderPage();
  }
}

function renderEvalResult(provider: PublicProviderConfig, evalRes: ModelEvalResult): void {
  if (!testOutputCard || !testOutputTitle || !testOutputBody) return;
  testOutputCard.classList.remove('hidden');
  testOutputTitle.textContent = `3-Prompt Model Eval — ${provider.name} (${evalRes.model})`;
  testOutputBody.innerHTML = '';

  const badge = document.createElement('div');
  badge.className = `pill ${evalRes.ok ? 'ok' : 'warn'}`;
  badge.textContent = `Passed: ${evalRes.passedCount}/${evalRes.total} | Valid JSON: ${evalRes.validJsonCount}/${evalRes.total} | Valid IDs: ${evalRes.validIdCount}/${evalRes.total} | Avg latency: ${evalRes.averageLatencyMs} ms`;
  testOutputBody.appendChild(badge);

  const table = document.createElement('table');
  table.className = 'eval-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of ['Prompt', 'Result', 'Valid JSON', 'Valid ID', 'Action / Target', 'Latency']) {
    const th = document.createElement('th');
    th.textContent = col;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const row of evalRes.results) {
    const tr = document.createElement('tr');
    const previewSuffix =
      !row.passed && row.rawPreview ? ` | Output preview: ${row.rawPreview}` : '';
    const cells = [
      row.name,
      row.passed ? 'PASS' : `FAIL${row.error ? `: ${row.error}` : ''}${previewSuffix}`,
      row.validJson ? 'Yes' : 'No',
      row.validId ? 'Yes' : 'No',
      `${row.actualAction ?? '-'} ${row.actualTarget ?? ''}`.trim(),
      `${row.latencyMs} ms`,
    ];
    for (const val of cells) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  testOutputBody.appendChild(table);
}

function toEditableProviderBase(p: PublicProviderConfig, priority: number) {
  return {
    id: p.id,
    name: p.name,
    presetId: p.presetId,
    baseUrl: p.baseUrl,
    model: p.model,
    capabilities: p.capabilities,
    limits: p.limits,
    ...(p.isPaidTier !== undefined ? { isPaidTier: p.isPaidTier } : {}),
    ...(p.trustedLan !== undefined ? { trustedLan: p.trustedLan } : {}),
    enabled: p.enabled,
    priority,
    ...(p.customHeaders !== undefined ? { customHeaders: p.customHeaders } : {}),
  };
}

async function swapPriority(indexA: number, indexB: number): Promise<void> {
  const a = providersCache[indexA];
  const b = providersCache[indexB];
  if (!a || !b) return;

  await sendTypedRequest(
    SaveProviderRequestSchema.parse({
      type: 'SAVE_PROVIDER',
      requestId: makeRequestId('prio-a'),
      timestamp: Date.now(),
      provider: toEditableProviderBase(a, indexB),
      keepExistingKeyIfEmpty: true,
    }),
    SaveProviderResponseSchema,
  );
  await sendTypedRequest(
    SaveProviderRequestSchema.parse({
      type: 'SAVE_PROVIDER',
      requestId: makeRequestId('prio-b'),
      timestamp: Date.now(),
      provider: toEditableProviderBase(b, indexA),
      keepExistingKeyIfEmpty: true,
    }),
    SaveProviderResponseSchema,
  );
  await loadProviders();
}

function renderProviderList(): void {
  if (!providerListEl) return;
  providerListEl.innerHTML = '';

  if (providersCache.length === 0) {
    providerListEl.className = 'muted';
    providerListEl.textContent =
      'No providers configured yet. Choose a preset above (e.g. Google Gemini or Ollama) and click Save Provider.';
    return;
  }

  providerListEl.className = '';
  providersCache.forEach((p, idx) => {
    const item = document.createElement('div');
    item.className = 'provider-item';

    const top = document.createElement('div');
    top.className = 'provider-top';

    const left = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `#${p.priority} ${p.name} `;
    const modelSpan = document.createElement('span');
    modelSpan.className = 'mono muted';
    modelSpan.textContent = `(${p.model})`;
    left.append(title, modelSpan);

    const pills = document.createElement('div');
    pills.className = 'row';
    const zonePill = document.createElement('span');
    zonePill.className = 'pill';
    zonePill.textContent = `${p.trustZone} -> ${p.privacyLevel}`;
    const keyPill = document.createElement('span');
    keyPill.className = `pill ${p.hasKey ? 'ok' : ''}`;
    keyPill.textContent = p.hasKey ? 'Key: Encrypted locally' : 'No key';
    const enabledPill = document.createElement('span');
    enabledPill.className = `pill ${p.enabled ? 'ok' : 'warn'}`;
    enabledPill.textContent = p.enabled ? 'Enabled' : 'Disabled';
    pills.append(zonePill, keyPill, enabledPill);

    top.append(left, pills);

    const urlLine = document.createElement('div');
    urlLine.className = 'mono muted';
    urlLine.textContent = p.baseUrl;

    const actions = document.createElement('div');
    actions.className = 'row';

    const testConnBtn = document.createElement('button');
    testConnBtn.type = 'button';
    testConnBtn.textContent = 'Test connection';
    testConnBtn.addEventListener('click', async () => {
      testConnBtn.disabled = true;
      setStatus(`Testing GET /models on ${p.name}...`);
      try {
        const res = await sendTypedRequest(
          TestProviderConnectionRequestSchema.parse({
            type: 'TEST_PROVIDER_CONNECTION',
            requestId: makeRequestId('conn'),
            timestamp: Date.now(),
            providerId: p.id,
          }),
          TestProviderConnectionResponseSchema,
          15_000,
        );
        renderConnectionResult(p, res.models, res.latencyMs, res.error);
        setStatus(
          res.ok ? `Connection succeeded for ${p.name}.` : `Connection failed: ${res.error}`,
          res.ok ? 'ok' : 'err',
        );
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'err');
      } finally {
        testConnBtn.disabled = false;
      }
    });

    const testModelBtn = document.createElement('button');
    testModelBtn.type = 'button';
    testModelBtn.textContent = 'Test model (3 prompts)';
    testModelBtn.addEventListener('click', async () => {
      testModelBtn.disabled = true;
      setStatus(`Running 3-prompt JSON/ID check on ${p.name} (${p.model})...`);
      try {
        const res = await sendTypedRequest(
          TestProviderModelRequestSchema.parse({
            type: 'TEST_PROVIDER_MODEL',
            requestId: makeRequestId('eval'),
            timestamp: Date.now(),
            providerId: p.id,
          }),
          TestProviderModelResponseSchema,
          190_000,
        );
        if (res.evalResult) {
          renderEvalResult(p, res.evalResult);
          setStatus(
            `Model eval finished: ${res.evalResult.passedCount}/${res.evalResult.total} passed.`,
            res.evalResult.ok ? 'ok' : 'err',
          );
        } else {
          setStatus(`Model eval failed: ${res.error ?? 'unknown error'}`, 'err');
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'err');
      } finally {
        testModelBtn.disabled = false;
      }
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => loadProviderIntoForm(p));

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.textContent = 'Move Up';
    upBtn.disabled = idx === 0;
    upBtn.addEventListener('click', () => void swapPriority(idx, idx - 1));

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.textContent = 'Move Down';
    downBtn.disabled = idx === providersCache.length - 1;
    downBtn.addEventListener('click', () => void swapPriority(idx, idx + 1));

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      const res = await sendTypedRequest(
        DeleteProviderRequestSchema.parse({
          type: 'DELETE_PROVIDER',
          requestId: makeRequestId('del'),
          timestamp: Date.now(),
          providerId: p.id,
        }),
        DeleteProviderResponseSchema,
      );
      if (res.ok) {
        if (editingProvider?.id === p.id) resetFormToNew();
        await loadProviders();
        setStatus(`Deleted provider ${p.name}.`, 'ok');
      } else {
        setStatus(res.error ?? 'Failed to delete provider.', 'err');
      }
    });

    actions.append(testConnBtn, testModelBtn, editBtn, upBtn, downBtn, delBtn);
    item.append(top, urlLine, actions);
    providerListEl.appendChild(item);
  });
}

async function loadProviders(): Promise<void> {
  const res = await sendTypedRequest(
    ListProvidersRequestSchema.parse({
      type: 'LIST_PROVIDERS',
      requestId: makeRequestId('list'),
      timestamp: Date.now(),
    }),
    ListProvidersResponseSchema,
  );
  if (!res.ok) {
    setStatus(res.error ?? 'Failed to load providers.', 'err');
    return;
  }
  providersCache = res.providers ?? [];
  renderProviderList();
}

presetSelect?.addEventListener('change', () => {
  applyPresetDefaults(presetSelect.value as ProviderPresetId);
});

baseUrlInput?.addEventListener('input', updateTrustAndCorsPreview);
paidTierCheck?.addEventListener('change', updateTrustAndCorsPreview);
trustedLanCheck?.addEventListener('change', updateTrustAndCorsPreview);
resetFormBtn?.addEventListener('click', resetFormToNew);
refreshBtn?.addEventListener('click', () => void loadProviders());
requestLocalhostBtn?.addEventListener('click', () => void requestLocalhostPermission());

providerForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const presetId = (presetSelect?.value ?? 'custom') as ProviderPresetId;
  const preset = getProviderPreset(presetId);
  const existing = editingProvider;

  const id =
    providerIdInput?.value.trim() ||
    `${presetId}-${Date.now().toString(36)}-${Math.random().toString(16).slice(2, 6)}`;
  const rawKey = apiKeyInput?.value.trim() ?? '';

  const capabilities = existing
    ? {
        ...existing.capabilities,
        jsonMode: jsonModeCheck?.checked ?? existing.capabilities.jsonMode,
      }
    : {
        ...(preset?.capabilities ?? {
          jsonMode: true,
          toolCalls: false,
          vision: false,
          maxContext: 8192,
        }),
        jsonMode: jsonModeCheck?.checked ?? true,
      };

  const payload = SaveProviderRequestSchema.parse({
    type: 'SAVE_PROVIDER',
    requestId: makeRequestId('save'),
    timestamp: Date.now(),
    keepExistingKeyIfEmpty: Boolean(existing),
    provider: {
      id,
      name: nameInput?.value.trim() || preset?.displayName || id,
      presetId,
      baseUrl: baseUrlInput?.value.trim() || '',
      ...(rawKey.length > 0 ? { apiKey: rawKey } : {}),
      model: modelInput?.value.trim() || preset?.defaultModel || 'default',
      capabilities,
      limits: existing?.limits ?? preset?.limits ?? {},
      isPaidTier: paidTierCheck?.checked ?? false,
      trustedLan: trustedLanCheck?.checked ?? false,
      enabled: enabledCheck?.checked ?? true,
      priority: Math.max(0, Number.parseInt(priorityInput?.value ?? '0', 10) || 0),
      ...(existing?.customHeaders ? { customHeaders: existing.customHeaders } : {}),
    },
  });

  const res = await sendTypedRequest(payload, SaveProviderResponseSchema);
  if (res.ok) {
    if (apiKeyInput) apiKeyInput.value = '';
    setStatus(
      `Saved ${res.provider?.name ?? id} locally (key encrypted at rest in chrome.storage.local).`,
      'ok',
    );
    await loadProviders();
    resetFormToNew();
  } else {
    setStatus(res.error ?? 'Failed to save provider.', 'err');
  }
});

populatePresets();
resetFormToNew();
void refreshLocalhostPermissionBadge();
void loadProviders();

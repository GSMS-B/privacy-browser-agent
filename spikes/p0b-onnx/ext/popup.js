const outputEl = document.getElementById('output');
const autoBtn = document.getElementById('run-auto');
const wasmBtn = document.getElementById('run-wasm');

function formatResult(res) {
  if (!res || !res.ok) {
    return `ERROR: ${res?.error ?? 'Unknown error'}`;
  }

  const heapLine =
    res.heapAfter?.usedHeapMb !== null
      ? `${res.heapAfter.usedHeapMb} MB used / ${res.heapAfter.totalHeapMb} MB total`
      : 'Unavailable (performance.memory not exposed)';

  const outputsText = res.outputs.map((o) => `${o.name}[${o.dims.join('x')}]`).join(', ');

  return [
    `Backend ran      : ${res.backend.toUpperCase()}`,
    `Fallback reason  : ${res.fallbackReason ?? 'None (primary succeeded)'}`,
    `Model            : ${res.modelPath} (${res.modelSizeKb} KB)`,
    `Load time        : ${res.loadTimeMs} ms (fetch ${res.modelFetchMs} ms + session ${res.sessionCreateMs} ms)`,
    `1st inference    : ${res.firstInferenceMs} ms`,
    `Warm inference   : ${res.warmInferenceMs} ms`,
    `Offscreen memory : ${heapLine}`,
    `Outputs          : ${outputsText}`,
  ].join('\n');
}

async function trigger(mode) {
  if (outputEl) {
    outputEl.textContent = `Running (${mode}) in offscreen document...`;
  }
  const res = await chrome.runtime.sendMessage({
    target: 'background',
    type: 'RUN_BENCHMARK',
    mode,
  });
  if (outputEl) {
    outputEl.textContent = formatResult(res);
  }
}

autoBtn?.addEventListener('click', () => {
  void trigger('auto');
});

wasmBtn?.addEventListener('click', () => {
  void trigger('wasm');
});

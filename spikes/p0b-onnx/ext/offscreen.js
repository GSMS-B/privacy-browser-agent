import * as ort from './vendor/ort.webgpu.min.mjs';

const MODEL_PATH = 'models/version-RFB-320.onnx';
const INPUT_DIMS = [1, 3, 240, 320];

ort.env.wasm.wasmPaths = chrome.runtime.getURL('vendor/');
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

function readHeapMb() {
  const mem = performance.memory;
  if (!mem) {
    return { usedHeapMb: null, totalHeapMb: null };
  }
  const toMb = (bytes) => Number((bytes / (1024 * 1024)).toFixed(2));
  return {
    usedHeapMb: toMb(mem.usedJSHeapSize),
    totalHeapMb: toMb(mem.totalJSHeapSize),
  };
}

async function hasWebGpuAdapter() {
  if (!('gpu' in navigator) || !navigator.gpu) {
    return { available: false, reason: 'navigator.gpu is not available' };
  }
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) {
    return { available: false, reason: 'navigator.gpu.requestAdapter() returned null' };
  }
  return { available: true, reason: null };
}

async function runWithProvider(modelBytes, provider) {
  const heapBefore = readHeapMb();
  const createStart = performance.now();
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: [provider],
  });
  const sessionCreateMs = performance.now() - createStart;

  const inputName = session.inputNames[0] ?? 'input';
  const elementCount = INPUT_DIMS.reduce((acc, n) => acc * n, 1);
  const dummyData = new Float32Array(elementCount);
  for (let i = 0; i < elementCount; i += 1) {
    dummyData[i] = (i % 255) / 255;
  }

  const inputTensor = new ort.Tensor('float32', dummyData, INPUT_DIMS);
  try {
    const inf1Start = performance.now();
    const out1 = await session.run({ [inputName]: inputTensor });
    const firstInferenceMs = performance.now() - inf1Start;

    const outputs = Object.entries(out1).map(([name, tensor]) => ({
      name,
      dims: tensor.dims,
    }));
    for (const tensor of Object.values(out1)) {
      if (typeof tensor.dispose === 'function') {
        tensor.dispose();
      }
    }

    const inf2Start = performance.now();
    const out2 = await session.run({ [inputName]: inputTensor });
    const warmInferenceMs = performance.now() - inf2Start;
    for (const tensor of Object.values(out2)) {
      if (typeof tensor.dispose === 'function') {
        tensor.dispose();
      }
    }

    const heapAfter = readHeapMb();
    return {
      backend: provider,
      sessionCreateMs: Number(sessionCreateMs.toFixed(1)),
      firstInferenceMs: Number(firstInferenceMs.toFixed(1)),
      warmInferenceMs: Number(warmInferenceMs.toFixed(1)),
      heapBefore,
      heapAfter,
      outputs,
    };
  } finally {
    inputTensor.dispose();
    await session.release();
  }
}

async function runBenchmark(mode) {
  const fetchStart = performance.now();
  const modelUrl = chrome.runtime.getURL(MODEL_PATH);
  const response = await fetch(modelUrl);
  if (!response.ok) {
    throw new Error(`Failed to load bundled model (${MODEL_PATH}): HTTP ${response.status}`);
  }
  const modelBytes = new Uint8Array(await response.arrayBuffer());
  const modelFetchMs = Number((performance.now() - fetchStart).toFixed(1));

  let fallbackReason = null;
  if (mode === 'auto') {
    const gpuCheck = await hasWebGpuAdapter();
    if (gpuCheck.available) {
      try {
        const metrics = await runWithProvider(modelBytes, 'webgpu');
        return {
          ok: true,
          modelPath: MODEL_PATH,
          modelSizeKb: Number((modelBytes.byteLength / 1024).toFixed(1)),
          modelFetchMs,
          loadTimeMs: Number((modelFetchMs + metrics.sessionCreateMs).toFixed(1)),
          fallbackReason: null,
          ...metrics,
        };
      } catch (err) {
        fallbackReason = `WebGPU failed: ${err instanceof Error ? err.message : String(err)}`;
      }
    } else {
      fallbackReason = gpuCheck.reason;
    }
  }

  const wasmMetrics = await runWithProvider(modelBytes, 'wasm');
  return {
    ok: true,
    modelPath: MODEL_PATH,
    modelSizeKb: Number((modelBytes.byteLength / 1024).toFixed(1)),
    modelFetchMs,
    loadTimeMs: Number((modelFetchMs + wasmMetrics.sessionCreateMs).toFixed(1)),
    fallbackReason,
    ...wasmMetrics,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== 'offscreen' || message.type !== 'RUN_BENCHMARK') {
    return false;
  }

  runBenchmark(message.mode ?? 'auto')
    .then((result) => sendResponse(result))
    .catch((err) =>
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      }),
    );

  return true;
});

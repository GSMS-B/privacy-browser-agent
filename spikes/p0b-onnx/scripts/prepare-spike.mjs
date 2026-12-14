import { copyFile, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
const vendorDir = path.join(rootDir, 'ext', 'vendor');
const modelsDir = path.join(rootDir, 'ext', 'models');

const MODEL_URL =
  'https://github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB/raw/master/models/onnx/version-RFB-320.onnx';
const MODEL_FILE = 'version-RFB-320.onnx';

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function copyRuntimeFiles() {
  const entries = await readdir(distDir);
  const wanted = [
    'ort.webgpu.min.mjs',
    'ort-wasm-simd-threaded.asyncify.mjs',
    'ort-wasm-simd-threaded.asyncify.wasm',
  ];

  for (const required of wanted) {
    if (!entries.includes(required)) {
      throw new Error(
        `Expected ${required} in ${distDir}, found: ${entries.slice(0, 20).join(', ')}`,
      );
    }
  }

  await rm(vendorDir, { recursive: true, force: true });
  await mkdir(vendorDir, { recursive: true });
  for (const file of wanted) {
    const src = path.join(distDir, file);
    const dst = path.join(vendorDir, file);
    await copyFile(src, dst);
    const info = await stat(dst);
    console.log(`Copied ${file} (${formatMb(info.size)})`);
  }
}

async function downloadModel() {
  await mkdir(modelsDir, { recursive: true });
  const dst = path.join(modelsDir, MODEL_FILE);
  try {
    const existing = await stat(dst);
    if (existing.size > 1_000_000) {
      console.log(`Model already present: ${MODEL_FILE} (${formatMb(existing.size)})`);
      return;
    }
  } catch {
    // File does not exist yet; download below.
  }

  console.log(`Downloading ${MODEL_FILE} from ${MODEL_URL}...`);
  const res = await fetch(MODEL_URL);
  if (!res.ok) {
    throw new Error(`Failed to download model: HTTP ${res.status} ${res.statusText}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  await writeFile(dst, buffer);
  console.log(`Saved ${MODEL_FILE} (${formatMb(buffer.byteLength)})`);
}

await copyRuntimeFiles();
await downloadModel();
console.log('Spike assets ready in spikes/p0b-onnx/ext/');

import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, '..', 'ext');

async function walk(dir, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full, rel)));
    } else if (entry.isFile()) {
      const info = await stat(full);
      files.push({ path: rel, bytes: info.size });
    }
  }
  return files;
}

function fmt(bytes) {
  const mb = bytes / (1024 * 1024);
  const kb = bytes / 1024;
  return mb >= 1 ? `${mb.toFixed(2)} MB (${bytes} B)` : `${kb.toFixed(1)} KB (${bytes} B)`;
}

const files = await walk(extDir);
files.sort((a, b) => b.bytes - a.bytes);

const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
const vendorBytes = files
  .filter((f) => f.path.startsWith('vendor/'))
  .reduce((sum, f) => sum + f.bytes, 0);
const modelBytes = files
  .filter((f) => f.path.startsWith('models/'))
  .reduce((sum, f) => sum + f.bytes, 0);
const appBytes = totalBytes - vendorBytes - modelBytes;

console.log('=== S2: Spike Extension Package Size ===');
console.log(`Total unpacked extension : ${fmt(totalBytes)}`);
console.log(`ORT runtime (vendor/)    : ${fmt(vendorBytes)}`);
console.log(`Test model (models/)     : ${fmt(modelBytes)}`);
console.log(`Extension code + HTML    : ${fmt(appBytes)}`);
console.log('\nFiles >= 50 KB:');
for (const file of files.filter((f) => f.bytes >= 50 * 1024)) {
  console.log(`  - ${file.path}: ${fmt(file.bytes)}`);
}

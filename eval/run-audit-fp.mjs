import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createViteServer } from 'vitest/node';

const evalDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(evalDir, '..');

async function main() {
  const server = await createViteServer({
    root: rootDir,
    configFile: resolve(rootDir, 'vitest.config.ts'),
    logLevel: 'silent',
    server: { middlewareMode: true },
  });

  try {
    const mod = await server.ssrLoadModule('/eval/audit-fp.ts');
    await mod.runFalsePositiveAudit();
  } finally {
    await server.close();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

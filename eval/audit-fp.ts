import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JSDOM as JsdomCtor } from 'jsdom';
import { compressSnapshot, sanitizeSnapshotWithGate } from '../packages/core/src/index';
import { buildSnapshot } from '../packages/perception-dom/src/index';

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const requireFromDom = createRequire(resolve(EVAL_DIR, '../packages/perception-dom/package.json'));
const { JSDOM } = requireFromDom('jsdom') as { JSDOM: typeof JsdomCtor };

const PUBLIC_TARGETS = [
  'https://en.wikipedia.org/wiki/Privacy',
  'https://news.ycombinator.com/',
  'https://github.com/login',
  'https://books.toscrape.com/',
  'https://example.com/',
];

export async function runFalsePositiveAudit(): Promise<void> {
  console.log('\n=== Phase 3.1 False-Positive Public Page Audit (5 Pages) ===');
  for (const url of PUBLIC_TARGETS) {
    try {
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'PrivacyBrowserAgent-Audit/0.3' },
        signal: AbortSignal.timeout(10000),
      });
      if (!resp.ok) {
        console.log(`\n[SKIP ${resp.status}] ${url}`);
        continue;
      }
      const html = await resp.text();
      const dom = new JSDOM(html, { url });
      const rawSnap = compressSnapshot(buildSnapshot(dom.window.document), { tokenBudget: 2000 });
      const res = await sanitizeSnapshotWithGate({
        snapshot: rawSnap,
        policyInput: { endpointUrl: 'https://openrouter.ai/api/v1' },
      });

      const rawMap = new Map(rawSnap.elements.map((e) => [e.id, e]));
      const redactions: Array<{ id: string; before: string; after: string }> = [];
      for (const sanEl of res.sanitizedObs?.elements ?? []) {
        const rawEl = rawMap.get(sanEl.id);
        if (!rawEl) continue;
        const rawVal = rawEl.value && rawEl.value.length > 0 ? rawEl.value : undefined;
        const sanVal = sanEl.value && sanEl.value.length > 0 ? sanEl.value : undefined;
        if (rawEl.name !== sanEl.name || rawEl.text !== sanEl.text || rawVal !== sanVal) {
          redactions.push({
            id: sanEl.id,
            before: rawVal ?? rawEl.text ?? rawEl.name,
            after: sanVal ?? sanEl.text ?? sanEl.name,
          });
        }
      }

      console.log(
        `\nURL: ${url} | Elements: ${rawSnap.elements.length} | Redactions: ${redactions.length}`,
      );
      if (redactions.length === 0) {
        console.log('  (0 redactions)');
      } else {
        for (const r of redactions) {
          console.log(`  - ${r.id}: "${r.before}" -> "${r.after}"`);
        }
      }
    } catch (err) {
      console.log(`\n[ERROR] ${url}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

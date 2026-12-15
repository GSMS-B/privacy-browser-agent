import { describe, expect, it } from 'vitest';
import type { ProviderConfig } from '@privacy-agent/core';
import { LocalProviderStore, type LocalStorageLike } from './provider-store';

function makeMemoryStorage(): { storage: LocalStorageLike; dump: () => Record<string, unknown> } {
  const map: Record<string, unknown> = {};
  return {
    storage: {
      async get(keys) {
        if (!keys) return { ...map };
        const arr = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of arr) {
          if (k in map) out[k] = map[k];
        }
        return out;
      },
      async set(items) {
        Object.assign(map, items);
      },
      async remove(keys) {
        const arr = Array.isArray(keys) ? keys : [keys];
        for (const k of arr) delete map[k];
      },
    },
    dump: () => map,
  };
}

function makeSampleProvider(overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    id: 'gemini-main',
    name: 'Google Gemini Free',
    presetId: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKey: 'AIzaCanaryKeyNeverInPlaintext',
    model: 'gemini-2.5-flash',
    capabilities: { jsonMode: true, toolCalls: true, vision: false, maxContext: 1000000 },
    limits: { rpm: 15, tpm: 250000 },
    enabled: true,
    priority: 1,
    ...overrides,
  };
}

describe('LocalProviderStore (encrypted local keys, never shown to UI)', () => {
  it('encrypts API keys at rest in local storage and omits apiKey from public UI listings', async () => {
    const { storage, dump } = makeMemoryStorage();
    const store = new LocalProviderStore(storage);

    await store.save(makeSampleProvider());

    // Raw local storage must NOT contain the plaintext API key!
    const rawDump = JSON.stringify(dump());
    expect(rawDump).not.toContain('AIzaCanaryKeyNeverInPlaintext');

    // Public UI listing must omit apiKey completely and report hasKey=true.
    const publicList = await store.listPublic();
    expect(publicList).toHaveLength(1);
    expect(publicList[0]?.hasKey).toBe(true);
    expect(JSON.stringify(publicList)).not.toContain('AIzaCanaryKeyNeverInPlaintext');

    // Editing metadata without re-entering the key must preserve the stored secret.
    await store.save(makeSampleProvider({ model: 'gemini-2.5-pro', apiKey: undefined }), {
      keepExistingKeyIfEmpty: true,
    });
    const decrypted = await store.getDecrypted('gemini-main');
    expect(decrypted?.model).toBe('gemini-2.5-pro');
    expect(decrypted?.apiKey).toBe('AIzaCanaryKeyNeverInPlaintext');

    await store.remove('gemini-main');
    expect(await store.listPublic()).toHaveLength(0);
  });
});

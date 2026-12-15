import { describe, expect, it, vi } from 'vitest';
import { SessionVault, type SessionStorageLike } from './vault';

function createMemorySessionStorage(): SessionStorageLike {
  const store: Record<string, unknown> = {};
  return {
    async get(keys?: string | string[] | null) {
      if (!keys) {
        return { ...store };
      }
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in store) {
          out[k] = store[k];
        }
      }
      return out;
    },
    async set(items: Record<string, unknown>) {
      Object.assign(store, items);
    },
    async remove(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        delete store[k];
      }
    },
  };
}

describe('SessionVault', () => {
  it('stores placeholders in session storage, resolves values locally, and wipes cleanly', async () => {
    const storage = createMemorySessionStorage();
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const vault = new SessionVault(storage);

    await vault.putMany({
      '[EMAIL_1]': 'secret.canary@example.com',
      '[SECRET_1]': 'TopSecretPass!99',
    });

    expect(await vault.size()).toBe(2);
    expect(await vault.resolve('[EMAIL_1]')).toBe('secret.canary@example.com');
    expect(await vault.resolve('[SECRET_1]')).toBe('TopSecretPass!99');

    const cleared = await vault.clear();
    expect(cleared).toBe(2);
    expect(await vault.size()).toBe(0);
    expect(await vault.resolve('[EMAIL_1]')).toBeUndefined();

    expect(logSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });
});

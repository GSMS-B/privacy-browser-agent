/** Minimal interface matching chrome.storage.session for unit testing and MV3 background use. */
export interface SessionStorageLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

const VAULT_STORAGE_KEY = 'privacy_agent_session_vault_v1';

/**
 * Ephemeral placeholder -> realValue store backed by chrome.storage.session.
 * Never logs stored values and must be wiped when a task finishes.
 */
export class SessionVault {
  private readonly storage: SessionStorageLike;

  constructor(storage: SessionStorageLike) {
    this.storage = storage;
  }

  private async readMap(): Promise<Record<string, string>> {
    const raw = await this.storage.get(VAULT_STORAGE_KEY);
    const entry = raw[VAULT_STORAGE_KEY];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(entry as Record<string, unknown>)) {
      if (typeof v === 'string') {
        clean[k] = v;
      }
    }
    return clean;
  }

  async getAll(): Promise<Record<string, string>> {
    return this.readMap();
  }

  async putMany(entries: Record<string, string>): Promise<void> {
    if (Object.keys(entries).length === 0) {
      return;
    }
    const existing = await this.readMap();
    await this.storage.set({
      [VAULT_STORAGE_KEY]: {
        ...existing,
        ...entries,
      },
    });
  }

  async resolve(placeholder: string): Promise<string | undefined> {
    const map = await this.readMap();
    return map[placeholder];
  }

  async size(): Promise<number> {
    const map = await this.readMap();
    return Object.keys(map).length;
  }

  async clear(): Promise<number> {
    const map = await this.readMap();
    const count = Object.keys(map).length;
    await this.storage.remove(VAULT_STORAGE_KEY);
    return count;
  }
}

/** Creates a SessionVault backed by chrome.storage.session in the extension service worker. */
export function createChromeSessionVault(): SessionVault {
  const g = globalThis as unknown as {
    chrome?: { storage?: { session?: SessionStorageLike } };
  };
  const session = g.chrome?.storage?.session;
  if (!session) {
    throw new Error('chrome.storage.session is unavailable in this context.');
  }
  return new SessionVault(session);
}

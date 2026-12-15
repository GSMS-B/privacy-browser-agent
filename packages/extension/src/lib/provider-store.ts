import {
  ProviderConfigSchema,
  toPublicProviderConfig,
  type ProviderConfig,
  type PublicProviderConfig,
} from '@privacy-agent/core';

export interface LocalStorageLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

interface EncryptedEnvelope {
  v: 1;
  iv: string;
  ct: string;
}

interface StoredProviderRecord {
  config: Omit<ProviderConfig, 'apiKey'>;
  encryptedKey?: EncryptedEnvelope;
}

export interface SaveProviderOptions {
  keepExistingKeyIfEmpty?: boolean | undefined;
}

const PROVIDERS_STORAGE_KEY = 'privacy_agent_providers_v1';
const KEYSTORE_DB_NAME = 'privacy_agent_keystore_v1';
const KEYSTORE_STORE_NAME = 'keys';
const KEYSTORE_RECORD_ID = 'local_aes_gcm_key';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEYSTORE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE_NAME)) {
        db.createObjectStore(KEYSTORE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open keystore IndexedDB.'));
  });
}

async function readCryptoKeyFromIdb(db: IDBDatabase): Promise<CryptoKey | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(KEYSTORE_STORE_NAME, 'readonly');
    const req = tx.objectStore(KEYSTORE_STORE_NAME).get(KEYSTORE_RECORD_ID);
    req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
    req.onerror = () => reject(req.error ?? new Error('Failed to read AES key from IndexedDB.'));
  });
}

async function writeCryptoKeyToIdb(db: IDBDatabase, key: CryptoKey): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(KEYSTORE_STORE_NAME, 'readwrite');
    const req = tx.objectStore(KEYSTORE_STORE_NAME).put(key, KEYSTORE_RECORD_ID);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Failed to save AES key to IndexedDB.'));
  });
}

/**
 * Persists LLM provider configurations in `chrome.storage.local` (never `sync`)
 * with Web Crypto AES-GCM encryption for API keys using a non-extractable device key.
 */
export class LocalProviderStore {
  private readonly storage: LocalStorageLike;
  private cachedAesKey?: CryptoKey;

  constructor(storage: LocalStorageLike) {
    this.storage = storage;
  }

  private async getAesKey(): Promise<CryptoKey> {
    if (this.cachedAesKey) {
      return this.cachedAesKey;
    }

    const idbAvailable = typeof indexedDB !== 'undefined';
    if (idbAvailable) {
      const db = await openKeystoreDb();
      try {
        const existing = await readCryptoKeyFromIdb(db);
        if (existing) {
          this.cachedAesKey = existing;
          return existing;
        }
        const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
          'encrypt',
          'decrypt',
        ]);
        await writeCryptoKeyToIdb(db, generated);
        this.cachedAesKey = generated;
        return generated;
      } finally {
        db.close();
      }
    }

    // Fallback non-extractable in-memory AES-GCM key when IndexedDB is absent (e.g. Node unit tests).
    const ephemeral = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    this.cachedAesKey = ephemeral;
    return ephemeral;
  }

  private async encryptSecret(plaintext: string): Promise<EncryptedEnvelope> {
    const key = await this.getAesKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuffer = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    return {
      v: 1,
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    };
  }

  private async decryptSecret(envelope: EncryptedEnvelope): Promise<string | undefined> {
    try {
      const key = await this.getAesKey();
      const iv = base64ToBytes(envelope.iv);
      const ct = base64ToBytes(envelope.ct);
      const plainBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer> },
        key,
        ct as Uint8Array<ArrayBuffer>,
      );
      return new TextDecoder().decode(plainBuffer);
    } catch {
      return undefined;
    }
  }

  private async readRecords(): Promise<StoredProviderRecord[]> {
    const raw = await this.storage.get(PROVIDERS_STORAGE_KEY);
    const list = raw[PROVIDERS_STORAGE_KEY];
    if (!Array.isArray(list)) {
      return [];
    }
    const clean: StoredProviderRecord[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<StoredProviderRecord>;
      const parsed = ProviderConfigSchema.safeParse(rec.config);
      if (parsed.success) {
        const { apiKey: _stripped, ...withoutKey } = parsed.data;
        void _stripped;
        clean.push({
          config: withoutKey,
          ...(rec.encryptedKey ? { encryptedKey: rec.encryptedKey } : {}),
        });
      }
    }
    return clean;
  }

  private async writeRecords(records: readonly StoredProviderRecord[]): Promise<void> {
    await this.storage.set({ [PROVIDERS_STORAGE_KEY]: records });
  }

  /** Returns sanitized provider configs for UI display; never includes `apiKey`. */
  async listPublic(): Promise<PublicProviderConfig[]> {
    const records = await this.readRecords();
    return [...records]
      .sort((a, b) => a.config.priority - b.config.priority)
      .map((rec) =>
        toPublicProviderConfig(
          rec.config,
          Boolean(rec.encryptedKey && rec.encryptedKey.ct.length > 0),
        ),
      );
  }

  /** Saves or updates a provider config, encrypting any supplied API key locally. */
  async save(
    provider: ProviderConfig,
    options: SaveProviderOptions = {},
  ): Promise<PublicProviderConfig> {
    const validated = ProviderConfigSchema.parse(provider);
    const { apiKey, ...withoutKey } = validated;
    const records = await this.readRecords();
    const existingIdx = records.findIndex((r) => r.config.id === validated.id);
    const existing = existingIdx >= 0 ? records[existingIdx] : undefined;

    let encryptedKey: EncryptedEnvelope | undefined;
    if (apiKey && apiKey.trim().length > 0) {
      encryptedKey = await this.encryptSecret(apiKey.trim());
    } else if (options.keepExistingKeyIfEmpty && existing?.encryptedKey) {
      encryptedKey = existing.encryptedKey;
    }

    const nextRecord: StoredProviderRecord = {
      config: withoutKey,
      ...(encryptedKey ? { encryptedKey } : {}),
    };

    if (existingIdx >= 0) {
      records[existingIdx] = nextRecord;
    } else {
      records.push(nextRecord);
    }

    await this.writeRecords(records);
    return toPublicProviderConfig(withoutKey, Boolean(encryptedKey));
  }

  /** Removes a saved provider and its encrypted key cleanly. */
  async remove(providerId: string): Promise<void> {
    const records = await this.readRecords();
    await this.writeRecords(records.filter((r) => r.config.id !== providerId));
  }

  /** Decrypts a single provider config strictly inside the service worker for network calls. */
  async getDecrypted(providerId: string): Promise<ProviderConfig | undefined> {
    const records = await this.readRecords();
    const rec = records.find((r) => r.config.id === providerId);
    if (!rec) return undefined;
    const apiKey = rec.encryptedKey ? await this.decryptSecret(rec.encryptedKey) : undefined;
    return ProviderConfigSchema.parse({
      ...rec.config,
      ...(apiKey !== undefined ? { apiKey } : {}),
    });
  }

  /** Decrypts all enabled providers ordered by priority strictly inside the service worker. */
  async listDecrypted(): Promise<ProviderConfig[]> {
    const records = await this.readRecords();
    const sorted = [...records].sort((a, b) => a.config.priority - b.config.priority);
    const out: ProviderConfig[] = [];
    for (const rec of sorted) {
      const apiKey = rec.encryptedKey ? await this.decryptSecret(rec.encryptedKey) : undefined;
      out.push(
        ProviderConfigSchema.parse({
          ...rec.config,
          ...(apiKey !== undefined ? { apiKey } : {}),
        }),
      );
    }
    return out;
  }
}

/** Creates a LocalProviderStore backed by `chrome.storage.local` in extension contexts. */
export function createChromeLocalProviderStore(): LocalProviderStore {
  const g = globalThis as unknown as {
    chrome?: { storage?: { local?: LocalStorageLike } };
  };
  const local = g.chrome?.storage?.local;
  if (!local) {
    throw new Error('chrome.storage.local is unavailable in this context.');
  }
  return new LocalProviderStore(local);
}

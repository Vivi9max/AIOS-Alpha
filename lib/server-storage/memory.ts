import type {
  StorageAdapter,
} from "./types";

type MemoryStorageGlobal =
  typeof globalThis & {
    __aiosPersistentMemory?: Map<
      string,
      unknown
    >;
  };

const globalStorage =
  globalThis as MemoryStorageGlobal;

const memoryStore =
  globalStorage
    .__aiosPersistentMemory ??
  (globalStorage
    .__aiosPersistentMemory =
    new Map<string, unknown>());

export const memoryStorage: StorageAdapter = {
  mode: "memory",

  async get<T>(
    key: string
  ): Promise<T | null> {
    if (!memoryStore.has(key)) {
      return null;
    }

    return memoryStore.get(key) as T;
  },

  async set<T>(
    key: string,
    value: T
  ): Promise<void> {
    memoryStore.set(key, value);
  },

  async compareAndSetRevision<T>(
    key: string,
    expectedRevision: number,
    value: T
  ): Promise<boolean> {
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0
    ) {
      throw new Error("INVALID_EXPECTED_REVISION");
    }

    const exists = memoryStore.has(key);

    if (!exists) {
      if (expectedRevision !== 0) {
        return false;
      }

      memoryStore.set(key, value);
      return true;
    }

    const current = memoryStore.get(key);

    if (
      !current ||
      typeof current !== "object" ||
      Array.isArray(current)
    ) {
      throw new Error("STORAGE_REVISION_RECORD_CORRUPTED");
    }

    const revision = (
      current as Record<string, unknown>
    ).revision;

    if (
      !Number.isSafeInteger(revision) ||
      typeof revision !== "number" ||
      revision < 1
    ) {
      throw new Error("STORAGE_REVISION_RECORD_CORRUPTED");
    }

    if (revision !== expectedRevision) {
      return false;
    }

    memoryStore.set(key, value);
    return true;
  },

  async delete(
    key: string
  ): Promise<void> {
    memoryStore.delete(key);
  },

  async health() {
    return {
      success: true,
      mode: "memory",
    };
  },
};

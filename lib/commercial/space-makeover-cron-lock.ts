import "server-only";

import { randomUUID } from "node:crypto";
import { storage } from "@/lib/server-storage";

interface CronLockState {
  revision: number;
  token: string | null;
  expiresAt: number;
  updatedAt: number;
}

export interface SpaceMakeoverCronLease {
  token: string;
  expiresAt: number;
}

const STORAGE_KEY = "aios:founder:space-makeover:cron-lease";
const LEASE_DURATION_MS = 8 * 60 * 1000;
const MAX_CAS_ATTEMPTS = 8;

function emptyState(): CronLockState {
  return {
    revision: 0,
    token: null,
    expiresAt: 0,
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): CronLockState {
  if (value === null) return emptyState();

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error("SPACE_MAKEOVER_CRON_LOCK_STORAGE_CORRUPTED");
  }

  const item = value as Partial<CronLockState>;

  if (
    !Number.isSafeInteger(item.revision) ||
    (item.revision ?? -1) < 1 ||
    !Number.isFinite(item.expiresAt) ||
    (typeof item.token !== "string" && item.token !== null)
  ) {
    throw new Error("SPACE_MAKEOVER_CRON_LOCK_STORAGE_CORRUPTED");
  }

  return {
    revision: item.revision as number,
    token: item.token,
    expiresAt: item.expiresAt as number,
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_CRON_LOCK_REDIS_REQUIRED");
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_CRON_LOCK_REDIS_UNAVAILABLE");
  }
}

export async function acquireSpaceMakeoverCronLease():
  Promise<SpaceMakeoverCronLease | null> {
  await assertReady();

  const token = randomUUID();

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const current = normalizeState(
      await storage.get<unknown>(STORAGE_KEY),
    );

    const now = Date.now();

    if (current.token && current.expiresAt > now) {
      return null;
    }

    const next: CronLockState = {
      revision: current.revision + 1,
      token,
      expiresAt: now + LEASE_DURATION_MS,
      updatedAt: now,
    };

    const saved = await storage.compareAndSetRevision(
      STORAGE_KEY,
      current.revision,
      next,
    );

    if (saved) {
      return {
        token,
        expiresAt: next.expiresAt,
      };
    }
  }

  throw new Error("SPACE_MAKEOVER_CRON_LOCK_CONCURRENT_UPDATE");
}

/**
 * 只有当前有效租约的持有者可以续租。
 * 租约已经过期或被其他执行实例接管时，禁止复活旧租约。
 */
export async function renewSpaceMakeoverCronLease(
  lease: SpaceMakeoverCronLease,
): Promise<SpaceMakeoverCronLease | null> {
  await assertReady();

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const current = normalizeState(
      await storage.get<unknown>(STORAGE_KEY),
    );

    const now = Date.now();

    if (
      current.token !== lease.token ||
      current.expiresAt <= now
    ) {
      return null;
    }

    const next: CronLockState = {
      revision: current.revision + 1,
      token: lease.token,
      expiresAt: now + LEASE_DURATION_MS,
      updatedAt: now,
    };

    const saved = await storage.compareAndSetRevision(
      STORAGE_KEY,
      current.revision,
      next,
    );

    if (saved) {
      return {
        token: lease.token,
        expiresAt: next.expiresAt,
      };
    }
  }

  throw new Error("SPACE_MAKEOVER_CRON_LOCK_RENEW_CONFLICT");
}

/**
 * 只允许租约持有者释放自己的锁。
 * 旧执行实例不能释放后来接管的新租约。
 */
export async function releaseSpaceMakeoverCronLease(
  lease: SpaceMakeoverCronLease,
): Promise<boolean> {
  await assertReady();

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const current = normalizeState(
      await storage.get<unknown>(STORAGE_KEY),
    );

    if (current.token !== lease.token) {
      return false;
    }

    const now = Date.now();

    const next: CronLockState = {
      revision: current.revision + 1,
      token: null,
      expiresAt: 0,
      updatedAt: now,
    };

    const saved = await storage.compareAndSetRevision(
      STORAGE_KEY,
      current.revision,
      next,
    );

    if (saved) return true;
  }

  throw new Error("SPACE_MAKEOVER_CRON_LOCK_RELEASE_CONFLICT");
}

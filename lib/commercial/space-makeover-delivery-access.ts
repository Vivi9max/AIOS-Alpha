import "server-only";

import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import { storage } from "@/lib/server-storage";
import {
  listSpaceMakeoverDeliveryVersions,
  type SpaceMakeoverDeliveryVersion,
} from "@/lib/commercial/space-makeover-delivery-versions";
import { readSpaceMakeoverImageAsset } from "@/lib/commercial/space-makeover-media";

const KEY_PREFIX = "aios:space-makeover:delivery-access:";
const MAX_SHARES = 50;

export interface DeliveryShare {
  id: string;
  versionId: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  accessCount: number;
  downloadCount: number;
  lastAccessAt: number | null;
  completedAt: number | null;
}

interface AccessState {
  revision: number;
  shares: DeliveryShare[];
}

export interface PublicDeliveryShare {
  id: string;
  versionId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  accessCount: number;
  downloadCount: number;
  lastAccessAt: number | null;
  completedAt: number | null;
}

function assertOrderId(orderId: string): void {
  if (!/^sm-[0-9a-f-]{36}$/i.test(orderId)) {
    throw new Error("SPACE_MAKEOVER_ACCESS_INVALID_ORDER_ID");
  }
}

function key(orderId: string): string {
  return `${KEY_PREFIX}${orderId}`;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function publicShare(share: DeliveryShare): PublicDeliveryShare {
  const {
    tokenHash: _tokenHash,
    ...result
  } = share;

  return result;
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_ACCESS_REDIS_REQUIRED");
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_ACCESS_REDIS_UNAVAILABLE");
  }
}

function normalizeState(value: unknown): AccessState {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error("SPACE_MAKEOVER_ACCESS_STORAGE_CORRUPTED");
  }

  const state = value as Partial<AccessState>;

  if (
    !Number.isSafeInteger(state.revision) ||
    !Array.isArray(state.shares)
  ) {
    throw new Error("SPACE_MAKEOVER_ACCESS_STORAGE_CORRUPTED");
  }

  return {
    revision: state.revision as number,
    shares: state.shares as DeliveryShare[],
  };
}

async function readState(orderId: string): Promise<AccessState> {
  await assertReady();

  const stored = await storage.get<unknown>(key(orderId));

  if (stored === null) {
    return { revision: 0, shares: [] };
  }

  return normalizeState(stored);
}

async function mutateState(
  orderId: string,
  mutate: (current: AccessState) => AccessState,
): Promise<AccessState> {
  await assertReady();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await readState(orderId);
    const changed = mutate(current);

    const next: AccessState = {
      ...changed,
      revision: current.revision + 1,
    };

    const saved = await storage.compareAndSetRevision(
      key(orderId),
      current.revision,
      next,
    );

    if (saved) return next;
  }

  throw new Error("SPACE_MAKEOVER_ACCESS_REVISION_CONFLICT");
}

function findActiveShare(
  state: AccessState,
  token: string,
): DeliveryShare | null {
  if (
    typeof token !== "string" ||
    token.length < 40 ||
    token.length > 100
  ) {
    return null;
  }

  const suppliedHash = Buffer.from(hashToken(token), "hex");
  const now = Date.now();

  for (const share of state.shares) {
    const storedHash = Buffer.from(share.tokenHash, "hex");

    if (
      storedHash.length !== suppliedHash.length ||
      !timingSafeEqual(storedHash, suppliedHash)
    ) {
      continue;
    }

    if (
      share.revokedAt !== null ||
      share.expiresAt <= now
    ) {
      return null;
    }

    return share;
  }

  return null;
}

export async function createSpaceMakeoverDeliveryShare(
  orderId: string,
  versionId: string,
  expiresInDays = 30,
): Promise<{
  share: PublicDeliveryShare;
  token: string;
}> {
  assertOrderId(orderId);

  if (
    typeof versionId !== "string" ||
    versionId.length > 160 ||
    !Number.isSafeInteger(expiresInDays) ||
    expiresInDays < 1 ||
    expiresInDays > 90
  ) {
    throw new Error("SPACE_MAKEOVER_ACCESS_INVALID_INPUT");
  }

  const versions = await listSpaceMakeoverDeliveryVersions(orderId);
  const version = versions.versions.find(
    (item) => item.id === versionId,
  );

  if (!version) {
    throw new Error("SPACE_MAKEOVER_ACCESS_VERSION_NOT_FOUND");
  }

  const token = randomBytes(32).toString("base64url");
  const now = Date.now();

  const share: DeliveryShare = {
    id: randomUUID(),
    versionId,
    tokenHash: hashToken(token),
    createdAt: now,
    expiresAt: now + expiresInDays * 24 * 60 * 60 * 1000,
    revokedAt: null,
    accessCount: 0,
    downloadCount: 0,
    lastAccessAt: null,
    completedAt: null,
  };

  await mutateState(orderId, (current) => {
    if (current.shares.length >= MAX_SHARES) {
      throw new Error("SPACE_MAKEOVER_ACCESS_SHARE_LIMIT");
    }

    return {
      ...current,
      shares: [...current.shares, share],
    };
  });

  return {
    share: publicShare(share),
    token,
  };
}

export async function listSpaceMakeoverDeliveryShares(
  orderId: string,
): Promise<PublicDeliveryShare[]> {
  assertOrderId(orderId);

  const state = await readState(orderId);

  return state.shares.map(publicShare);
}

export async function revokeSpaceMakeoverDeliveryShare(
  orderId: string,
  shareId: string,
): Promise<boolean> {
  assertOrderId(orderId);

  let found = false;

  await mutateState(orderId, (current) => {
    const shares = current.shares.map((share) => {
      if (share.id !== shareId) return share;

      found = true;

      return {
        ...share,
        revokedAt: share.revokedAt ?? Date.now(),
      };
    });

    return { ...current, shares };
  });

  return found;
}

export async function getPublicSpaceMakeoverDelivery(
  orderId: string,
  token: string,
): Promise<{
  share: PublicDeliveryShare;
  version: SpaceMakeoverDeliveryVersion;
}> {
  assertOrderId(orderId);

  const state = await readState(orderId);
  const share = findActiveShare(state, token);

  if (!share) {
    throw new Error("SPACE_MAKEOVER_ACCESS_INVALID_OR_EXPIRED");
  }

  const versions = await listSpaceMakeoverDeliveryVersions(orderId);
  const version = versions.versions.find(
    (item) => item.id === share.versionId,
  );

  if (!version) {
    throw new Error("SPACE_MAKEOVER_ACCESS_VERSION_NOT_FOUND");
  }

  return {
    share: publicShare(share),
    version,
  };
}

export async function recordSpaceMakeoverDeliveryEvent(
  orderId: string,
  token: string,
  event: "access" | "download" | "completed",
): Promise<void> {
  assertOrderId(orderId);

  const state = await readState(orderId);
  const active = findActiveShare(state, token);

  if (!active) {
    throw new Error("SPACE_MAKEOVER_ACCESS_INVALID_OR_EXPIRED");
  }

  await mutateState(orderId, (current) => ({
    ...current,
    shares: current.shares.map((share) => {
      if (share.id !== active.id) return share;

      const now = Date.now();

      return {
        ...share,
        accessCount:
          event === "access"
            ? share.accessCount + 1
            : share.accessCount,
        downloadCount:
          event === "download"
            ? share.downloadCount + 1
            : share.downloadCount,
        lastAccessAt:
          event === "access"
            ? now
            : share.lastAccessAt,
        completedAt:
          event === "completed"
            ? now
            : share.completedAt,
      };
    }),
  }));
}

export async function readAuthorizedSpaceMakeoverImage(
  orderId: string,
  token: string,
  versionId: string,
  assetId: string,
) {
  const { version } = await getPublicSpaceMakeoverDelivery(
    orderId,
    token,
  );

  // The requested version must match the version authorized
  // by this customer's active delivery share.
  if (version.id !== versionId) {
    throw new Error("SPACE_MAKEOVER_ACCESS_VERSION_MISMATCH");
  }

  const archivedImage = version.images.find(
    (image) => image.id === assetId,
  );

  if (!archivedImage) {
    throw new Error("SPACE_MAKEOVER_ACCESS_IMAGE_NOT_IN_VERSION");
  }

  return readSpaceMakeoverImageAsset(orderId, assetId);
}

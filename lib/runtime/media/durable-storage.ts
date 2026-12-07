import "server-only";

import crypto from "node:crypto";
import fs from "node:fs/promises";

import { storage } from "@/lib/server-storage";

const SESSION_COOKIE = "aios-media-session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const ASSET_KEY_PREFIX = "aios:media:asset:";
const MAX_ASSET_BYTES = 250 * 1024 * 1024;

interface MediaSession {
  principal: string;
  expiresAt: number;
  cookieValue: string;
}

interface R2Configuration {
  endpoint: URL;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface DurableMediaAssetRecord {
  id: string;
  ownerUserId: string;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  type: string;
  sceneId?: string;
  projectId: string;
  createdAt: number;
}

function getSessionSecret(): string {
  const secret =
    process.env.AIOS_MEDIA_SESSION_SECRET?.trim() ||
    process.env.CONTENT_FACTORY_SESSION_SECRET?.trim() ||
    "";

  if (secret.length < 32) {
    throw new Error(
      "AIOS_MEDIA_SESSION_SECRET or CONTENT_FACTORY_SESSION_SECRET must contain at least 32 characters.",
    );
  }

  return secret;
}

function sign(value: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(value)
    .digest("base64url");
}

function safeUserId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 80);
}

function safePrincipal(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 80);
}

/**
 * Generate a cryptographically random media principal.
 * This value is never derived from AIOS identity, cookies, headers, or body.
 */
export function createMediaPrincipal(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Create a short-lived signed media session bound to a cryptographically
 * random media principal. The route must set cookieValue as HttpOnly.
 */
export function createMediaSession(): MediaSession {
  const principal = createMediaPrincipal();
  const expiresAt =
    Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;

  const payload = Buffer.from(
    JSON.stringify({
      principal,
      expiresAt,
    }),
  ).toString("base64url");

  return {
    principal,
    expiresAt,
    cookieValue: `${payload}.${sign(payload)}`,
  };
}

/**
 * Resolve a signed token issued by createMediaSession.
 * Returns null for malformed, expired, or tampered tokens.
 */
export async function resolveMediaSession(
  token: string,
): Promise<{ principal: string; expiresAt: number } | null> {
  if (typeof token !== "string" || token.length > 2048) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payload, signature] = parts;

  try {
    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(signature);

    if (
      expected.length !== actual.length ||
      !crypto.timingSafeEqual(expected, actual)
    ) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { principal?: unknown; expiresAt?: unknown };

    if (
      typeof decoded.principal !== "string" ||
      typeof decoded.expiresAt !== "number" ||
      !Number.isSafeInteger(decoded.expiresAt) ||
      decoded.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    const principal = safePrincipal(decoded.principal);
    if (!principal) return null;

    return {
      principal,
      expiresAt: decoded.expiresAt,
    };
  } catch {
    return null;
  }
}

export const MEDIA_SESSION_COOKIE_NAME = SESSION_COOKIE;
export const MEDIA_SESSION_COOKIE_MAX_AGE = SESSION_MAX_AGE_SECONDS;

function getR2Configuration(): R2Configuration | null {
  const endpointValue =
    process.env.AIOS_MEDIA_STORAGE_ENDPOINT?.trim();
  const bucket =
    process.env.AIOS_MEDIA_STORAGE_BUCKET?.trim();
  const accessKeyId =
    process.env.AIOS_MEDIA_STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey =
    process.env.AIOS_MEDIA_STORAGE_SECRET_ACCESS_KEY?.trim();

  if (!endpointValue || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  try {
    const endpoint = new URL(endpointValue);
    if (endpoint.protocol !== "https:") return null;

    return {
      endpoint,
      bucket,
      accessKeyId,
      secretAccessKey,
    };
  } catch {
    return null;
  }
}

export function getDurableMediaStorageStatus(): {
  configured: boolean;
  metadataStoreReady: boolean;
  checks: {
    r2EndpointPresent: boolean;
    r2EndpointValid: boolean;
    r2BucketPresent: boolean;
    r2AccessKeyIdPresent: boolean;
    r2SecretAccessKeyPresent: boolean;
    r2Configured: boolean;
    redisUrlPresent: boolean;
    redisTokenPresent: boolean;
    redisModeReady: boolean;
    mediaSessionSecretReady: boolean;
  };
  reason?: string;
} {
  const endpointValue =
    process.env.AIOS_MEDIA_STORAGE_ENDPOINT?.trim() ?? "";
  const bucket =
    process.env.AIOS_MEDIA_STORAGE_BUCKET?.trim() ?? "";
  const accessKeyId =
    process.env.AIOS_MEDIA_STORAGE_ACCESS_KEY_ID?.trim() ?? "";
  const secretAccessKey =
    process.env.AIOS_MEDIA_STORAGE_SECRET_ACCESS_KEY?.trim() ?? "";
  const redisUrlPresent =
    Boolean(process.env.UPSTASH_REDIS_REST_URL?.trim());
  const redisTokenPresent =
    Boolean(process.env.UPSTASH_REDIS_REST_TOKEN?.trim());
  const metadataStoreReady = storage.mode === "redis";

  let r2EndpointValid = false;

  if (endpointValue) {
    try {
      const endpoint = new URL(endpointValue);
      r2EndpointValid =
        endpoint.protocol === "https:" &&
        Boolean(endpoint.hostname);
    } catch {
      r2EndpointValid = false;
    }
  }

  let mediaSessionSecretReady = false;

  try {
    getSessionSecret();
    mediaSessionSecretReady = true;
  } catch {
    mediaSessionSecretReady = false;
  }

  const checks = {
    r2EndpointPresent: Boolean(endpointValue),
    r2EndpointValid,
    r2BucketPresent: Boolean(bucket),
    r2AccessKeyIdPresent: Boolean(accessKeyId),
    r2SecretAccessKeyPresent: Boolean(secretAccessKey),
    r2Configured:
      Boolean(endpointValue) &&
      r2EndpointValid &&
      Boolean(bucket) &&
      Boolean(accessKeyId) &&
      Boolean(secretAccessKey),
    redisUrlPresent,
    redisTokenPresent,
    redisModeReady: metadataStoreReady,
    mediaSessionSecretReady,
  };

  const configured =
    checks.r2Configured &&
    checks.redisModeReady &&
    checks.mediaSessionSecretReady;

  let reason: string | undefined;

  if (!checks.r2Configured) {
    reason = "One or more R2 configuration checks failed.";
  } else if (!checks.redisModeReady) {
    reason = "Redis persistent storage mode is not active.";
  } else if (!checks.mediaSessionSecretReady) {
    reason = "Media session signing secret is missing or invalid.";
  }

  return {
    configured,
    metadataStoreReady,
    checks,
    ...(reason ? { reason } : {}),
  };
}

export function isDurableStorageConfigured(): boolean {
  return getDurableMediaStorageStatus().configured;
}

export function isRedisConfigured(): boolean {
  return storage.mode === "redis";
}

function sha256(value: Buffer | string): string {
  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto
    .createHmac("sha256", key)
    .update(value)
    .digest();
}

function encodePathSegment(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function signR2Request(
  method: "GET" | "PUT" | "DELETE",
  objectKey: string,
  payloadHash: string,
  contentType?: string,
): { url: URL; headers: Headers } {
  const config = getR2Configuration();
  if (!config) {
    throw new Error("Durable media storage is not configured.");
  }

  const date = new Date();
  const amzDate = date
    .toISOString()
    .replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = config.endpoint.host;
  const basePath = config.endpoint.pathname.replace(/\/$/, "");
  const encodedKey = objectKey
    .split("/")
    .map(encodePathSegment)
    .join("/");
  const canonicalUri =
    `${basePath}/${encodePathSegment(config.bucket)}/${encodedKey}`
      .replace(/\/{2,}/g, "/");

  const url = new URL(config.endpoint.origin);
  url.pathname = canonicalUri;

  const headers = new Headers();
  headers.set("x-amz-content-sha256", payloadHash);
  headers.set("x-amz-date", amzDate);
  if (contentType) headers.set("content-type", contentType);

  const signedHeaderNames = contentType
    ? "content-type;host;x-amz-content-sha256;x-amz-date"
    : "host;x-amz-content-sha256;x-amz-date";

  const canonicalHeaders = contentType
    ? `content-type:${contentType.trim()}\nhost:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`
    : `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;

  const canonicalRequest = [
    method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaderNames,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256(Buffer.from(canonicalRequest)),
  ].join("\n");

  const dateKey = hmac(
    `AWS4${config.secretAccessKey}`,
    dateStamp,
  );
  const regionKey = hmac(dateKey, "auto");
  const serviceKey = hmac(regionKey, "s3");
  const signingKey = hmac(serviceKey, "aws4_request");
  const signature = crypto
    .createHmac("sha256", signingKey)
    .update(stringToSign)
    .digest("hex");

  headers.set(
    "authorization",
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames}, Signature=${signature}`,
  );

  return { url, headers };
}

export function isTrustedObjectKey(objectKey: string): boolean {
  if (
    typeof objectKey !== "string" ||
    objectKey.length === 0 ||
    objectKey.length > 512
  ) {
    return false;
  }

  if (
    objectKey.startsWith("/") ||
    objectKey.includes("\\") ||
    objectKey.includes("..") ||
    objectKey.includes("://") ||
    objectKey.includes("\u0000")
  ) {
    return false;
  }

  return /^[a-zA-Z0-9][a-zA-Z0-9/_\-.]+$/.test(objectKey);
}

async function putObject(
  objectKey: string,
  body: Buffer,
  mimeType: string,
): Promise<void> {
  if (!isTrustedObjectKey(objectKey)) {
    throw new Error("Rejected untrusted media object key.");
  }

  const signed = signR2Request(
    "PUT",
    objectKey,
    sha256(body),
    mimeType,
  );

  const response = await fetch(signed.url, {
    method: "PUT",
    headers: signed.headers,
    body: new Uint8Array(body),
    cache: "no-store",
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(
      `R2 upload failed with HTTP ${response.status}: ${detail}`,
    );
  }
}

export async function readDurableMediaObject(
  objectKey: string,
): Promise<{ body: ArrayBuffer; contentType: string | null }> {
  if (!isTrustedObjectKey(objectKey)) {
    throw new Error("Rejected untrusted media object key.");
  }

  const signed = signR2Request(
    "GET",
    objectKey,
    sha256(""),
  );

  const response = await fetch(signed.url, {
    method: "GET",
    headers: signed.headers,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      `R2 asset retrieval failed with HTTP ${response.status}.`,
    );
  }

  return {
    body: await response.arrayBuffer(),
    contentType: response.headers.get("content-type"),
  };
}

export async function deleteDurableMediaObject(
  objectKey: string,
): Promise<void> {
  if (!isTrustedObjectKey(objectKey)) {
    throw new Error("Rejected untrusted media object key.");
  }

  const signed = signR2Request(
    "DELETE",
    objectKey,
    sha256(""),
  );

  const response = await fetch(signed.url, {
    method: "DELETE",
    headers: signed.headers,
    cache: "no-store",
  });

  if (!response.ok && response.status !== 404) {
    throw new Error(
      `R2 asset deletion failed with HTTP ${response.status}.`,
    );
  }
}

async function assertDurableMediaObjectDeleted(
  objectKey: string,
): Promise<void> {
  if (!isTrustedObjectKey(objectKey)) {
    throw new Error("Rejected untrusted media object key.");
  }

  const signed = signR2Request(
    "GET",
    objectKey,
    sha256(""),
  );

  const response = await fetch(signed.url, {
    method: "GET",
    headers: signed.headers,
    cache: "no-store",
  });

  if (response.status === 404) {
    return;
  }

  if (response.ok) {
    await response.arrayBuffer();
    throw new Error(
      "R2 object still exists after DELETE.",
    );
  }

  throw new Error(
    `R2 post-delete verification failed with HTTP ${response.status}.`,
  );
}

export async function verifyDurableMediaStorage(): Promise<{
  success: boolean;
  reason?: string;
}> {
  const status = getDurableMediaStorageStatus();

  if (!status.configured) {
    return {
      success: false,
      reason: status.reason,
    };
  }

  const redisHealth = await storage.health();

  if (!redisHealth.success) {
    return {
      success: false,
      reason: "Redis metadata storage health check failed.",
    };
  }

  const probeId = crypto.randomUUID();
  const probeKey = `health-check/${probeId}`;
  const redisProbeKey =
    `${ASSET_KEY_PREFIX}health-check:${probeId}`;

  const payload = Buffer.from(
    `aios-media-storage-check:${probeId}`,
  );

  const redisProbeRecord = {
    probeId,
    payload: payload.toString("base64"),
  };

  let failureMessage: string | undefined;
  const cleanupFailures: string[] = [];

  try {
    // 1. R2 PUT
    await putObject(
      probeKey,
      payload,
      "text/plain",
    );

    // 2. R2 GET
    const stored = await readDurableMediaObject(
      probeKey,
    );

    // 3. Verify actual object bytes
    if (!Buffer.from(stored.body).equals(payload)) {
      throw new Error(
        "R2 storage round-trip verification failed: content mismatch.",
      );
    }

    // 4. Redis SET
    await storage.set(
      redisProbeKey,
      redisProbeRecord,
    );

    // 5. Redis GET
    const retrievedRecord =
      await storage.get<typeof redisProbeRecord>(
        redisProbeKey,
      );

    if (
      !retrievedRecord ||
      retrievedRecord.probeId !== probeId ||
      retrievedRecord.payload !== redisProbeRecord.payload
    ) {
      throw new Error(
        "Redis metadata round-trip verification failed.",
      );
    }
  } catch (error) {
    failureMessage =
      error instanceof Error
        ? error.message
        : "Durable media storage verification failed.";
  } finally {
    // 6. Redis DELETE, followed by a real GET verification.
    try {
      await storage.delete(redisProbeKey);

      const remainingRedisRecord =
        await storage.get<typeof redisProbeRecord>(
          redisProbeKey,
        );

      if (remainingRedisRecord !== null) {
        throw new Error(
          "Redis probe key still exists after DELETE.",
        );
      }
    } catch (error) {
      cleanupFailures.push(
        error instanceof Error
          ? `Redis cleanup or delete verification failed: ${error.message}`
          : "Redis cleanup or delete verification failed.",
      );
    }

    // 7. R2 DELETE, followed by a signed GET that must return HTTP 404.
    try {
      await deleteDurableMediaObject(probeKey);
      await assertDurableMediaObjectDeleted(probeKey);
    } catch (error) {
      cleanupFailures.push(
        error instanceof Error
          ? `R2 cleanup or delete verification failed: ${error.message}`
          : "R2 cleanup or delete verification failed.",
      );
    }
  }

  if (failureMessage || cleanupFailures.length > 0) {
    return {
      success: false,
      reason: [
        failureMessage,
        ...cleanupFailures,
      ]
        .filter(Boolean)
        .join(" "),
    };
  }

  return {
    success: true,
  };
}

export async function verifyDurableStorageConnectivity(): Promise<{
  success: boolean;
  reason?: string;
  error?: string;
}> {
  const result = await verifyDurableMediaStorage();

  return {
    ...result,
    error: result.reason,
  };
}

function metadataKey(assetId: string): string {
  return `${ASSET_KEY_PREFIX}${assetId}`;
}

function projectAssetIndexKey(
  ownerUserId: string,
  projectId: string,
): string {
  return `${ASSET_KEY_PREFIX}index:${ownerUserId}:${projectId}`;
}

/**
 * Resolve a namespaced storage key exactly once.
 * Falls back to the raw key when the underlying storage adapter does not
 * expose a namespacing helper.
 */
function namespacedKey(key: string): string {
  const candidate = storage as unknown as {
    getNamespacedKey?: (value: string) => string;
    getNamespacedStorageKey?: (value: string) => string;
  };

  if (typeof candidate.getNamespacedStorageKey === "function") {
    return candidate.getNamespacedStorageKey(key);
  }
  if (typeof candidate.getNamespacedKey === "function") {
    return candidate.getNamespacedKey(key);
  }

  return key;
}

function normalizeProjectId(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .slice(0, 100);

  return normalized || "default";
}

function resolveMimeType(type: string, localPath: string): string {
  const extension = localPath
    .split(".")
    .pop()
    ?.toLowerCase();

  if (type === "image") {
    if (extension === "jpg" || extension === "jpeg") {
      return "image/jpeg";
    }
    if (extension === "webp") return "image/webp";
    return "image/png";
  }

  if (type === "voice" || type === "audio" || type === "music") {
    if (extension === "wav") return "audio/wav";
    if (extension === "webm") return "audio/webm";
    return "audio/mpeg";
  }

  if (type === "scene-video" || type === "video" || type === "render") {
    return "video/mp4";
  }

  return "application/octet-stream";
}

function createAssetId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}

function normalizeOwnerId(ownerUserId: string): string {
  const owner = safePrincipal(ownerUserId);
  if (!owner) {
    throw new Error("A valid asset owner identity is required.");
  }
  return owner;
}

export async function persistMediaAsset(input: {
  ownerUserId: string;
  localPath: string;
  type: string;
  sceneId?: string;
  projectId?: string;
}): Promise<{
  success: boolean;
  assetId?: string;
  error?: string;
}> {
  const status = getDurableMediaStorageStatus();

  if (!status.configured) {
    return {
      success: false,
      error: status.reason || "Durable media storage is not configured.",
    };
  }

  const ownerUserId = normalizeOwnerId(input.ownerUserId);
  if (
    typeof input.localPath !== "string" ||
    !input.localPath.trim()
  ) {
    return {
      success: false,
      error: "A local media asset path is required.",
    };
  }

  let body: Buffer;
  try {
    body = await fs.readFile(input.localPath);
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? `Unable to read generated media file: ${error.message}`
          : "Unable to read generated media file.",
    };
  }

  if (body.byteLength === 0) {
    return {
      success: false,
      error: "Generated media file is empty.",
    };
  }

  if (body.byteLength > MAX_ASSET_BYTES) {
    return {
      success: false,
      error: `Media asset exceeds the ${MAX_ASSET_BYTES} byte upload limit.`,
    };
  }

  const assetId = createAssetId();
  const projectId = normalizeProjectId(
    input.projectId || input.sceneId || "default",
  );

  const objectKey =
    `media/${ownerUserId}/${projectId}/${assetId}`;

  const mimeType = resolveMimeType(
    input.type,
    input.localPath,
  );

  try {
    await putObject(objectKey, body, mimeType);

    const record: DurableMediaAssetRecord = {
      id: assetId,
      ownerUserId,
      objectKey,
      mimeType,
      sizeBytes: body.byteLength,
      type: input.type,
      sceneId: input.sceneId,
      projectId,
      createdAt: Date.now(),
    };

    try {
      await storage.set(metadataKey(assetId), record);
    } catch (error) {
      try {
        await deleteDurableMediaObject(objectKey);
      } catch {
        // Best-effort cleanup if metadata commit fails.
      }
      throw error;
    }

    if (storage.mode === "redis") {
      try {
        await storage.listPush(
          projectAssetIndexKey(ownerUserId, projectId),
          assetId,
        );
      } catch (error) {
        try {
          await storage.delete(metadataKey(assetId));
        } catch {
          // Best-effort metadata cleanup if index add fails.
        }
        try {
          await deleteDurableMediaObject(objectKey);
        } catch {
          // Best-effort object cleanup if index add fails.
        }
        throw error;
      }
    }

    return {
      success: true,
      assetId,
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Unable to persist media asset.",
    };
  }
}

async function getOwnedAsset(
  ownerUserId: string,
  assetId: string,
): Promise<DurableMediaAssetRecord | null> {
  if (!/^[a-f0-9]{32}$/.test(assetId)) return null;

  const owner = safePrincipal(ownerUserId);
  if (!owner) return null;

  const record = await storage.get<DurableMediaAssetRecord>(
    metadataKey(assetId),
  );

  if (
    !record ||
    record.ownerUserId !== owner ||
    record.id !== assetId ||
    typeof record.projectId !== "string" ||
    !record.projectId ||
    !isTrustedObjectKey(record.objectKey)
  ) {
    return null;
  }

  return record;
}

export interface SafeMediaAssetMetadata {
  id: string;
  mimeType: string;
  sizeBytes: number;
  type: string;
  sceneId?: string;
  projectId: string;
  createdAt: number;
}

function toSafeMetadata(
  record: DurableMediaAssetRecord,
): SafeMediaAssetMetadata {
  return {
    id: record.id,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    type: record.type,
    ...(record.sceneId ? { sceneId: record.sceneId } : {}),
    projectId: record.projectId,
    createdAt: record.createdAt,
  };
}

export async function listProjectMediaAssets(input: {
  ownerUserId: string;
  projectId: string;
}): Promise<{
  success: boolean;
  assets?: SafeMediaAssetMetadata[];
  code?: string;
  error?: string;
}> {
  const owner = safePrincipal(input.ownerUserId);
  if (!owner) {
    return {
      success: false,
      code: "MEDIA_ASSET_UNAUTHORIZED",
      error: "A valid asset owner identity is required.",
    };
  }

  const projectId = normalizeProjectId(input.projectId);
  if (!projectId) {
    return {
      success: false,
      code: "MEDIA_ASSET_INVALID_PROJECT",
      error: "A valid project identifier is required.",
    };
  }

  if (storage.mode !== "redis") {
    return {
      success: true,
      assets: [],
    };
  }

  try {
    const assetIds = await storage.listRange(
      projectAssetIndexKey(owner, projectId),
    );

    const assets: SafeMediaAssetMetadata[] = [];

    for (const assetId of assetIds) {
      if (typeof assetId !== "string") continue;
      if (!/^[a-f0-9]{32}$/.test(assetId)) continue;

      const record = await storage.get<DurableMediaAssetRecord>(
        metadataKey(assetId),
      );

      if (
        !record ||
        record.id !== assetId ||
        record.ownerUserId !== owner ||
        record.projectId !== projectId ||
        !isTrustedObjectKey(record.objectKey)
      ) {
        continue;
      }

      assets.push(toSafeMetadata(record));
    }

    assets.sort((a, b) => b.createdAt - a.createdAt);

    return {
      success: true,
      assets,
    };
  } catch (error) {
    return {
      success: false,
      code: "MEDIA_ASSET_LIST_FAILED",
      error:
        error instanceof Error
          ? error.message
          : "Unable to list project media assets.",
    };
  }
}

export async function retrieveProjectMediaAsset(input: {
  ownerUserId: string;
  projectId: string;
  assetId: string;
}): Promise<{
  success: boolean;
  body?: ArrayBuffer;
  contentType?: string;
  type?: string;
  size?: number;
  projectId?: string;
  code?: string;
  error?: string;
}> {
  const owner = safePrincipal(input.ownerUserId);
  if (!owner) {
    return {
      success: false,
      code: "MEDIA_ASSET_UNAUTHORIZED",
      error: "A valid asset owner identity is required.",
    };
  }

  if (!/^[a-f0-9]{32}$/.test(input.assetId)) {
    return {
      success: false,
      code: "MEDIA_ASSET_NOT_FOUND",
      error: "Media asset was not found for this project.",
    };
  }

  const projectId = normalizeProjectId(input.projectId);
  if (!projectId) {
    return {
      success: false,
      code: "MEDIA_ASSET_INVALID_PROJECT",
      error: "A valid project identifier is required.",
    };
  }

  const record = await getOwnedAsset(owner, input.assetId);

  if (!record || record.projectId !== projectId) {
    return {
      success: false,
      code: "MEDIA_ASSET_NOT_FOUND",
      error: "Media asset was not found for this project.",
    };
  }

  try {
    const object = await readDurableMediaObject(record.objectKey);

    return {
      success: true,
      body: object.body,
      contentType: object.contentType || record.mimeType,
      type: record.type,
      size: record.sizeBytes,
      projectId: record.projectId,
    };
  } catch (error) {
    return {
      success: false,
      code: "MEDIA_ASSET_RETRIEVE_FAILED",
      error:
        error instanceof Error
          ? error.message
          : "Unable to retrieve media asset.",
    };
  }
}

export async function retrieveMediaAsset(input: {
  ownerUserId: string;
  assetId: string;
}): Promise<{
  success: boolean;
  body?: ArrayBuffer;
  contentType?: string;
  type?: string;
  size?: number;
  code?: string;
  error?: string;
}> {
  const record = await getOwnedAsset(
    input.ownerUserId,
    input.assetId,
  );

  if (!record) {
    return {
      success: false,
      code: "MEDIA_ASSET_NOT_FOUND",
      error: "Media asset was not found for this user.",
    };
  }

  try {
    const object = await readDurableMediaObject(record.objectKey);

    return {
      success: true,
      body: object.body,
      contentType: object.contentType || record.mimeType,
      type: record.type,
      size: record.sizeBytes,
    };
  } catch (error) {
    return {
      success: false,
      code: "MEDIA_ASSET_RETRIEVE_FAILED",
      error:
        error instanceof Error
          ? error.message
          : "Unable to retrieve media asset.",
    };
  }
}

export async function deleteMediaAsset(input: {
  ownerUserId: string;
  assetId: string;
}): Promise<{
  success: boolean;
  code?: string;
  error?: string;
}> {
  const record = await getOwnedAsset(
    input.ownerUserId,
    input.assetId,
  );

  if (!record) {
    return {
      success: false,
      code: "MEDIA_ASSET_NOT_FOUND",
      error: "Media asset was not found for this user.",
    };
  }

  try {
    await deleteDurableMediaObject(record.objectKey);
    await storage.delete(metadataKey(input.assetId));

    if (storage.mode === "redis") {
      try {
        await storage.listRemove(
          projectAssetIndexKey(
            record.ownerUserId,
            record.projectId,
          ),
          input.assetId,
        );
      } catch {
        // Best-effort index cleanup; metadata is already removed so the
        // listing path will skip stale index entries on read.
      }
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      code: "MEDIA_ASSET_DELETE_FAILED",
      error:
        error instanceof Error
          ? error.message
          : "Unable to delete media asset.",
    };
  }
}

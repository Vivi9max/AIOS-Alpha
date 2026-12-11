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
  method: "GET" | "PUT" | "DELETE" | "HEAD",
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

interface PendingMediaUpload {
  assetId: string;
  ownerUserId: string;
  projectId: string;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  type: "image" | "video" | "voice" | "music";
  expiresAt: number;
}

const PENDING_UPLOAD_PREFIX =
  "aios:media:pending-upload:";

const PENDING_UPLOAD_TTL_SECONDS = 15 * 60;

function pendingUploadKey(assetId: string): string {
  return `${PENDING_UPLOAD_PREFIX}${assetId}`;
}

function awsEncodeQueryValue(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function createPresignedPutUrl(
  objectKey: string,
  expiresInSeconds: number,
): string {
  if (!isTrustedObjectKey(objectKey)) {
    throw new Error("Rejected untrusted media object key.");
  }

  const config = getR2Configuration();

  if (!config) {
    throw new Error("Durable media storage is not configured.");
  }

  const now = new Date();
  const amzDate = now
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

  const credentialScope =
    `${dateStamp}/auto/s3/aws4_request`;

  const queryEntries: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    [
      "X-Amz-Credential",
      `${config.accessKeyId}/${credentialScope}`,
    ],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresInSeconds)],
    ["X-Amz-SignedHeaders", "host"],
  ];

  const canonicalQuery = queryEntries
    .map(
      ([key, value]) =>
        `${awsEncodeQueryValue(key)}=${awsEncodeQueryValue(value)}`,
    )
    .sort()
    .join("&");

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");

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

  const url = new URL(config.endpoint.origin);
  url.pathname = canonicalUri;
  url.search =
    `${canonicalQuery}&X-Amz-Signature=${signature}`;

  return url.toString();
}

export async function createPresignedMediaUpload(input: {
  ownerUserId: string;
  projectId: string;
  type: "image" | "video" | "voice" | "music";
  mimeType: string;
  sizeBytes: number;
}): Promise<{
  assetId: string;
  uploadUrl: string;
  headers: Record<string, string>;
  expiresAt: number;
}> {
  const ownerUserId = normalizeOwnerId(input.ownerUserId);

  if (
    !/^cfp_[a-f0-9-]{36}$/.test(input.projectId) ||
    !["image", "video", "voice", "music"].includes(input.type) ||
    typeof input.mimeType !== "string" ||
    input.mimeType.length > 100 ||
    !Number.isSafeInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > MAX_ASSET_BYTES
  ) {
    throw new Error("INVALID_MEDIA_UPLOAD_REQUEST");
  }

  const status = getDurableMediaStorageStatus();

  if (!status.configured) {
    throw new Error(
      status.reason || "Durable media storage is not configured.",
    );
  }

  const assetId = createAssetId();
  const objectKey =
    `media/${ownerUserId}/${input.projectId}/${assetId}`;

  const expiresAt =
    Math.floor(Date.now() / 1000) +
    PENDING_UPLOAD_TTL_SECONDS;

  const pending: PendingMediaUpload = {
    assetId,
    ownerUserId,
    projectId: input.projectId,
    objectKey,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    type: input.type,
    expiresAt,
  };

  await storage.set(
    pendingUploadKey(assetId),
    pending,
  );

  try {
    const uploadUrl = createPresignedPutUrl(
      objectKey,
      PENDING_UPLOAD_TTL_SECONDS,
    );

    return {
      assetId,
      uploadUrl,
      headers: {
        "Content-Type": input.mimeType,
      },
      expiresAt,
    };
  } catch (error) {
    await storage.delete(
      pendingUploadKey(assetId),
    ).catch(() => undefined);

    throw error;
  }
}

async function headDurableMediaObject(
  objectKey: string,
): Promise<{
  sizeBytes: number;
  mimeType: string | null;
}> {
  if (!isTrustedObjectKey(objectKey)) {
    throw new Error("Rejected untrusted media object key.");
  }

  const signed = signR2Request(
    "HEAD",
    objectKey,
    sha256(""),
  );

  const response = await fetch(signed.url, {
    method: "HEAD",
    headers: signed.headers,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      `R2 upload verification failed with HTTP ${response.status}.`,
    );
  }

  const sizeBytes = Number(
    response.headers.get("content-length"),
  );

  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    throw new Error("R2 object returned an invalid content length.");
  }

  return {
    sizeBytes,
    mimeType: response.headers.get("content-type"),
  };
}

export async function completePresignedMediaUpload(input: {
  ownerUserId: string;
  projectId: string;
  assetId: string;
}): Promise<DurableMediaAssetRecord> {
  const ownerUserId = normalizeOwnerId(input.ownerUserId);

  if (
    !/^cfp_[a-f0-9-]{36}$/.test(input.projectId) ||
    !/^[a-f0-9]{32}$/.test(input.assetId)
  ) {
    throw new Error("INVALID_MEDIA_UPLOAD_REFERENCE");
  }

  const pending =
    await storage.get<PendingMediaUpload>(
      pendingUploadKey(input.assetId),
    );

  if (
    !pending ||
    pending.assetId !== input.assetId ||
    pending.ownerUserId !== ownerUserId ||
    pending.projectId !== input.projectId ||
    pending.expiresAt <= Math.floor(Date.now() / 1000) ||
    !isTrustedObjectKey(pending.objectKey)
  ) {
    throw new Error("MEDIA_UPLOAD_NOT_FOUND_OR_EXPIRED");
  }

  const head = await headDurableMediaObject(
    pending.objectKey,
  );

  if (head.sizeBytes !== pending.sizeBytes) {
    throw new Error("MEDIA_UPLOAD_SIZE_MISMATCH");
  }

  const storedMimeType =
    head.mimeType?.split(";")[0].trim().toLowerCase() ?? "";

  if (storedMimeType !== pending.mimeType.toLowerCase()) {
    throw new Error("MEDIA_UPLOAD_MIME_TYPE_MISMATCH");
  }

  const record: DurableMediaAssetRecord = {
    id: pending.assetId,
    ownerUserId,
    objectKey: pending.objectKey,
    mimeType: pending.mimeType,
    sizeBytes: pending.sizeBytes,
    type: pending.type,
    projectId: pending.projectId,
    createdAt: Date.now(),
  };

  try {
    await storage.set(
      metadataKey(record.id),
      record,
    );

    await storage.delete(
      pendingUploadKey(record.id),
    );

    return record;
  } catch (error) {
    await storage.delete(
      metadataKey(record.id),
    ).catch(() => undefined);

    await deleteDurableMediaObject(
      pending.objectKey,
    ).catch(() => undefined);

    throw error;
  }
}

export async function cancelPendingMediaUpload(input: {
  ownerUserId: string;
  projectId: string;
  assetId: string;
}): Promise<boolean> {
  const ownerUserId = normalizeOwnerId(input.ownerUserId);

  if (
    !/^cfp_[a-f0-9-]{36}$/.test(input.projectId) ||
    !/^[a-f0-9]{32}$/.test(input.assetId)
  ) {
    return false;
  }

  const key = pendingUploadKey(input.assetId);
  const pending =
    await storage.get<PendingMediaUpload>(key);

  if (
    !pending ||
    pending.ownerUserId !== ownerUserId ||
    pending.projectId !== input.projectId
  ) {
    return false;
  }

  await deleteDurableMediaObject(
    pending.objectKey,
  ).catch(() => undefined);

  await storage.delete(key);

  return true;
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
  const projectId = (input.projectId || input.sceneId || "default")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 100) || "default";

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
    !isTrustedObjectKey(record.objectKey)
  ) {
    return null;
  }

  return record;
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

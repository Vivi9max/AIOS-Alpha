import "server-only";

import crypto from "node:crypto";
import fs from "node:fs/promises";

import { storage } from "@/lib/server-storage";
import type { MediaAsset } from "./types";

const SESSION_COOKIE = "aios_media_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const ASSET_KEY_PREFIX = "aios:media:asset:";

interface MediaSession {
  sessionId: string;
  cookieValue: string;
  isNew: boolean;
}

export interface DurableMediaAssetRecord {
  id: string;
  ownerSessionId: string;
  projectId: string;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  title?: string;
}

interface R2Configuration {
  endpoint: URL;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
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

function signSessionPayload(payload: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("base64url");
}

function verifySessionCookie(value: string | undefined): string | null {
  if (!value) return null;

  const parts = value.split(".");
  if (parts.length !== 3) return null;

  const [sessionId, expiresText, signature] = parts;
  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) return null;

  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    return null;
  }

  try {
    const payload = `${sessionId}.${expiresText}`;
    const expected = Buffer.from(signSessionPayload(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return null;
    }
    return sessionId;
  } catch {
    return null;
  }
}

export function getMediaSession(request: Request): string | null {
  const cookieHeader = request.headers.get("cookie") || "";
  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`));

  if (!cookie) return null;
  try {
    const value = decodeURIComponent(cookie.slice(SESSION_COOKIE.length + 1));
    return verifySessionCookie(value);
  } catch {
    return null;
  }
}

export function createMediaSession(request: Request): MediaSession {
  const existing = getMediaSession(request);
  if (existing) {
    const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
    const payload = `${existing}.${expiresAt}`;
    return {
      sessionId: existing,
      cookieValue: `${payload}.${signSessionPayload(payload)}`,
      isNew: false,
    };
  }

  const sessionId = crypto.randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = `${sessionId}.${expiresAt}`;

  return {
    sessionId,
    cookieValue: `${payload}.${signSessionPayload(payload)}`,
    isNew: true,
  };
}

export const MEDIA_SESSION_COOKIE_NAME = SESSION_COOKIE;
export const MEDIA_SESSION_COOKIE_MAX_AGE = SESSION_MAX_AGE_SECONDS;

function getR2Configuration(): R2Configuration | null {
  const endpointValue = process.env.AIOS_MEDIA_STORAGE_ENDPOINT?.trim();
  const bucket = process.env.AIOS_MEDIA_STORAGE_BUCKET?.trim();
  const accessKeyId = process.env.AIOS_MEDIA_STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AIOS_MEDIA_STORAGE_SECRET_ACCESS_KEY?.trim();

  if (!endpointValue || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }

  try {
    const endpoint = new URL(endpointValue);
    if (endpoint.protocol !== "https:") return null;
    return { endpoint, bucket, accessKeyId, secretAccessKey };
  } catch {
    return null;
  }
}

export function getDurableMediaStorageStatus(): {
  configured: boolean;
  metadataStoreReady: boolean;
  reason?: string;
} {
  const config = getR2Configuration();
  const metadataStoreReady = storage.mode === "redis";

  if (!config) {
    return {
      configured: false,
      metadataStoreReady,
      reason: "R2 storage environment variables are incomplete or invalid.",
    };
  }

  if (!metadataStoreReady) {
    return {
      configured: false,
      metadataStoreReady: false,
      reason: "Redis is required for durable media asset metadata; memory storage is not durable.",
    };
  }

  try {
    getSessionSecret();
  } catch (error) {
    return {
      configured: false,
      metadataStoreReady,
      reason: error instanceof Error ? error.message : "Media session signing secret is missing.",
    };
  }

  return { configured: true, metadataStoreReady: true };
}

function sha256(value: Buffer | string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac("sha256", key).update(value).digest();
}

function encodePathSegment(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (character) =>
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
  if (!config) throw new Error("Durable media storage is not configured.");

  const date = new Date();
  const amzDate = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const host = config.endpoint.host;
  const basePath = config.endpoint.pathname.replace(/\/$/, "");
  const encodedKey = objectKey.split("/").map(encodePathSegment).join("/");
  const canonicalUri = `${basePath}/${encodePathSegment(config.bucket)}/${encodedKey}`.replace(/\/{2,}/g, "/");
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
  const dateKey = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const regionKey = hmac(dateKey, "auto");
  const serviceKey = hmac(regionKey, "s3");
  const signingKey = hmac(serviceKey, "aws4_request");
  const signature = crypto.createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames}, Signature=${signature}`;
  headers.set("authorization", authorization);

  return { url, headers };
}

async function putObject(objectKey: string, body: Buffer, mimeType: string): Promise<void> {
  const payloadHash = sha256(body);
  const signed = signR2Request("PUT", objectKey, payloadHash, mimeType);
  const response = await fetch(signed.url, {
    method: "PUT",
    headers: signed.headers,
    body: new Uint8Array(body),
    cache: "no-store",
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`R2 upload failed with HTTP ${response.status}: ${detail}`);
  }
}

export async function verifyDurableMediaStorage(): Promise<{
  success: boolean;
  reason?: string;
}> {
  const status = getDurableMediaStorageStatus();
  if (!status.configured) {
    return { success: false, reason: status.reason };
  }

  const redisHealth = await storage.health();
  if (!redisHealth.success) {
    return { success: false, reason: "Redis metadata storage health check failed." };
  }

  const probeKey = `health-check/${crypto.randomUUID()}`;
  try {
    await putObject(probeKey, Buffer.from("aios-media-storage-check"), "text/plain");
    await deleteDurableMediaObject(probeKey);
    return { success: true };
  } catch (error) {
    try {
      await deleteDurableMediaObject(probeKey);
    } catch {
      // Best-effort cleanup of the isolated probe object.
    }
    return {
      success: false,
      reason: error instanceof Error ? error.message : "R2 storage verification failed.",
    };
  }
}

export async function readDurableMediaObject(objectKey: string): Promise<{
  body: ArrayBuffer;
  contentType: string | null;
}> {
  const signed = signR2Request("GET", objectKey, sha256(""));
  const response = await fetch(signed.url, {
    method: "GET",
    headers: signed.headers,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`R2 asset retrieval failed with HTTP ${response.status}.`);
  }

  return {
    body: await response.arrayBuffer(),
    contentType: response.headers.get("content-type"),
  };
}

export async function deleteDurableMediaObject(objectKey: string): Promise<void> {
  const signed = signR2Request("DELETE", objectKey, sha256(""));
  const response = await fetch(signed.url, {
    method: "DELETE",
    headers: signed.headers,
    cache: "no-store",
  });

  if (!response.ok && response.status !== 404) {
    throw new Error(`R2 asset deletion failed with HTTP ${response.status}.`);
  }
}

function metadataKey(assetId: string): string {
  return `${ASSET_KEY_PREFIX}${assetId}`;
}

function resolveMimeType(asset: MediaAsset): string {
  if (asset.mimeType) return asset.mimeType;
  if (asset.type === "image") return "image/png";
  if (asset.type === "voice" || asset.type === "audio" || asset.type === "music") return "audio/mpeg";
  if (asset.type === "video" || asset.type === "render") return "video/mp4";
  return "application/octet-stream";
}

export async function persistMediaAssets(
  assets: MediaAsset[],
  ownerSessionId: string,
  projectId: string,
): Promise<MediaAsset[]> {
  const status = getDurableMediaStorageStatus();
  if (!status.configured) {
    throw new Error(status.reason || "Durable media storage is not configured.");
  }

  const persisted: MediaAsset[] = [];
  for (const asset of assets) {
    if (!asset.storageKey) {
      throw new Error(`Media asset ${asset.id} has no local storage path.`);
    }

    const localPath = asset.storageKey;
    const body = await fs.readFile(localPath);
    const mimeType = resolveMimeType(asset);
    const objectKey = `media/${ownerSessionId}/${projectId}/${asset.id}`;
    await putObject(objectKey, body, mimeType);

    const record: DurableMediaAssetRecord = {
      id: asset.id,
      ownerSessionId,
      projectId,
      objectKey,
      mimeType,
      sizeBytes: body.byteLength,
      createdAt: Date.now(),
      title: asset.title,
    };

    try {
      await storage.set(metadataKey(asset.id), record);
    } catch (error) {
      try {
        await deleteDurableMediaObject(objectKey);
      } catch {
        // Best-effort cleanup if metadata persistence fails.
      }
      throw error;
    }

    persisted.push({
      ...asset,
      url: `/api/media?assetId=${encodeURIComponent(asset.id)}`,
      storageKey: undefined,
      mimeType,
      fileSizeBytes: body.byteLength,
      metadata: {
        ...asset.metadata,
        durable: true,
        assetId: asset.id,
      },
    });
  }

  return persisted;
}

export async function getOwnedMediaAsset(
  assetId: string,
  ownerSessionId: string,
): Promise<DurableMediaAssetRecord | null> {
  if (!/^[a-zA-Z0-9_-]{1,180}$/.test(assetId)) return null;
  const record = await storage.get<DurableMediaAssetRecord>(metadataKey(assetId));
  if (!record || record.ownerSessionId !== ownerSessionId) return null;
  return record;
}

export async function deleteOwnedMediaAsset(
  assetId: string,
  ownerSessionId: string,
): Promise<boolean> {
  const record = await getOwnedMediaAsset(assetId, ownerSessionId);
  if (!record) return false;
  await deleteDurableMediaObject(record.objectKey);
  await storage.delete(metadataKey(assetId));
  return true;
}

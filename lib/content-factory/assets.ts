import { randomUUID } from "node:crypto";

import { storage } from "@/lib/server-storage";
import { listOwnerProjects } from "@/lib/content-factory/store";

export type ContentFactoryAssetKind =
  | "image"
  | "video"
  | "voice"
  | "music";

export interface ContentFactoryAsset {
  id: string;
  ownerId: string;
  projectId: string;
  mediaAssetId: string;
  kind: ContentFactoryAssetKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

export interface ContentFactoryAssetInput {
  mediaAssetId: string;
  kind: ContentFactoryAssetKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

const ASSET_PREFIX =
  "aios:content-factory:asset:";

const ASSET_INDEX_PREFIX =
  "aios:content-factory:project-assets:";

const MAX_ASSETS_PER_PROJECT = 500;
const MAX_ASSET_BYTES = 250 * 1024 * 1024;

function assetKey(assetId: string): string {
  return `${ASSET_PREFIX}${assetId}`;
}

function assetIndexKey(projectId: string): string {
  return `${ASSET_INDEX_PREFIX}${projectId}`;
}

function validProjectId(value: string): boolean {
  return /^cfp_[a-f0-9-]{36}$/.test(value);
}

function validAssetId(value: string): boolean {
  return /^cfa_[a-f0-9-]{36}$/.test(value);
}

function validMediaAssetId(value: string): boolean {
  return /^[a-f0-9]{32}$/.test(value);
}

function validKind(
  value: unknown,
): value is ContentFactoryAssetKind {
  return (
    value === "image" ||
    value === "video" ||
    value === "voice" ||
    value === "music"
  );
}

function sanitizeFileName(value: string): string {
  return value
    .replace(/[\/\\\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 180);
}

async function assertOwnedProject(
  ownerId: string,
  projectId: string,
): Promise<void> {
  if (
    !ownerId ||
    !validProjectId(projectId)
  ) {
    throw new Error("CONTENT_FACTORY_PROJECT_NOT_FOUND");
  }

  const projects =
    await listOwnerProjects(ownerId);

  const owned = projects.some(
    (project) => project.id === projectId,
  );

  if (!owned) {
    throw new Error("CONTENT_FACTORY_PROJECT_NOT_FOUND");
  }
}

async function readAssetIndex(
  projectId: string,
): Promise<string[]> {
  const value =
    await storage.get<unknown>(
      assetIndexKey(projectId),
    );

  if (value === null) {
    return [];
  }

  if (
    !Array.isArray(value) ||
    value.length > MAX_ASSETS_PER_PROJECT ||
    value.some(
      (item) =>
        typeof item !== "string" ||
        !validAssetId(item),
    )
  ) {
    throw new Error(
      "CONTENT_FACTORY_ASSET_INDEX_CORRUPTED",
    );
  }

  return [...new Set(value)];
}

export async function createProjectAsset(
  ownerId: string,
  projectId: string,
  input: ContentFactoryAssetInput,
): Promise<ContentFactoryAsset> {
  await assertOwnedProject(ownerId, projectId);

  if (
    !validMediaAssetId(input.mediaAssetId) ||
    !validKind(input.kind) ||
    typeof input.fileName !== "string" ||
    typeof input.mimeType !== "string" ||
    !input.mimeType ||
    !Number.isSafeInteger(input.sizeBytes) ||
    input.sizeBytes <= 0 ||
    input.sizeBytes > MAX_ASSET_BYTES
  ) {
    throw new Error("INVALID_CONTENT_FACTORY_ASSET");
  }

  const fileName =
    sanitizeFileName(input.fileName);

  if (!fileName) {
    throw new Error("INVALID_CONTENT_FACTORY_ASSET");
  }

  const ids =
    await readAssetIndex(projectId);

  if (ids.length >= MAX_ASSETS_PER_PROJECT) {
    throw new Error("CONTENT_FACTORY_ASSET_LIMIT_REACHED");
  }

  const asset: ContentFactoryAsset = {
    id: `cfa_${randomUUID()}`,
    ownerId,
    projectId,
    mediaAssetId: input.mediaAssetId,
    kind: input.kind,
    fileName,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    createdAt: Date.now(),
  };

  await storage.set(
    assetKey(asset.id),
    asset,
  );

  try {
    await storage.set(
      assetIndexKey(projectId),
      [...ids, asset.id],
    );
  } catch (error) {
    await storage.delete(
      assetKey(asset.id),
    ).catch(() => undefined);

    throw error;
  }

  return asset;
}

export async function listProjectAssets(
  ownerId: string,
  projectId: string,
): Promise<ContentFactoryAsset[]> {
  await assertOwnedProject(ownerId, projectId);

  const ids =
    await readAssetIndex(projectId);

  const records = await Promise.all(
    ids.map((id) =>
      storage.get<ContentFactoryAsset>(
        assetKey(id),
      ),
    ),
  );

  return records
    .filter(
      (
        asset,
      ): asset is ContentFactoryAsset =>
        Boolean(
          asset &&
          asset.ownerId === ownerId &&
          asset.projectId === projectId &&
          validAssetId(asset.id),
        ),
    )
    .sort(
      (a, b) => a.createdAt - b.createdAt,
    );
}

export async function getProjectAssetById(
  ownerId: string,
  projectId: string,
  assetId: string,
): Promise<ContentFactoryAsset | null> {
  return getProjectAsset(ownerId, projectId, assetId);
}

export async function getProjectAsset(
  ownerId: string,
  projectId: string,
  assetId: string,
): Promise<ContentFactoryAsset | null> {
  await assertOwnedProject(ownerId, projectId);

  if (!validAssetId(assetId)) {
    return null;
  }

  const asset =
    await storage.get<ContentFactoryAsset>(
      assetKey(assetId),
    );

  if (
    !asset ||
    asset.ownerId !== ownerId ||
    asset.projectId !== projectId ||
    asset.id !== assetId
  ) {
    return null;
  }

  return asset;
}

export async function deleteProjectAsset(
  ownerId: string,
  projectId: string,
  assetId: string,
): Promise<ContentFactoryAsset | null> {
  const asset =
    await getProjectAsset(
      ownerId,
      projectId,
      assetId,
    );

  if (!asset) {
    return null;
  }

  await storage.delete(
    assetKey(assetId),
  );

  const ids =
    await readAssetIndex(projectId);

  await storage.set(
    assetIndexKey(projectId),
    ids.filter((id) => id !== assetId),
  );

  return asset;
}

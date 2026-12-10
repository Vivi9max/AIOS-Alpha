import {
  randomUUID,
} from "node:crypto";

import {
  getNamespacedStorageKey,
  getStorageHealth,
  getStorageMode,
  storage,
} from "@/lib/server-storage";

import type {
  ContentFactoryProject,
  ContentFactoryProjectInput,
  ContentFactoryProjectStatus,
} from "./types";

const OWNER_INDEX_PREFIX =
  "aios:content-factory:owner:";

const FOUNDER_INDEX_KEY =
  "aios:content-factory:founder:index";

const PROJECT_PREFIX =
  "aios:content-factory:project:";

const ASSET_INDEX_PREFIX =
  "aios:content-factory:assets:";

const ASSET_PREFIX =
  "aios:content-factory:asset:";

const ASSET_KIND_PREFIX =
  "aios:content-factory:asset-kind:";

const MAX_ASSETS_PER_PROJECT = 500;

const MAX_PROJECTS_PER_OWNER = 100;
const MAX_FOUNDER_INDEX = 10000;

function ownerIndexKey(
  ownerId: string,
): string {
  return `${OWNER_INDEX_PREFIX}${ownerId}`;
}

function projectKey(
  projectId: string,
): string {
  return `${PROJECT_PREFIX}${projectId}`;
}

function assetIndexKey(
  projectId: string,
): string {
  return `${ASSET_INDEX_PREFIX}${projectId}`;
}

function assetKey(
  assetId: string,
): string {
  return `${ASSET_PREFIX}${assetId}`;
}

function validAssetId(
  value: string,
): boolean {
  return /^cfa_[a-f0-9-]{36}$/.test(value);
}

function validProjectId(
  value: string,
): boolean {
  return /^cfp_[a-f0-9-]{36}$/.test(value);
}

async function assertRedisReady(): Promise<void> {
  if (getStorageMode() !== "redis") {
    throw new Error(
      "CONTENT_FACTORY_REQUIRES_REDIS",
    );
  }

  const health =
    await getStorageHealth();

  if (
    !health.success ||
    health.mode !== "redis"
  ) {
    throw new Error(
      "CONTENT_FACTORY_REQUIRES_REDIS",
    );
  }
}

function getRedisConfig(): {
  url: string;
  token: string;
} {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ?? "";

  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? "";

  if (!url || !token) {
    throw new Error(
      "CONTENT_FACTORY_REQUIRES_REDIS",
    );
  }

  return { url, token };
}

async function executeRedisCommand<T>(
  command: string[],
): Promise<T> {
  const { url, token } =
    getRedisConfig();

  const response = await fetch(
    url.replace(/\/+$/, ""),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    },
  );

  const body =
    await response.text();

  let data: {
    result?: T;
    error?: string;
  };

  try {
    data = JSON.parse(body);
  } catch {
    throw new Error(
      "Content Factory Redis returned invalid JSON.",
    );
  }

  if (!response.ok || data.error) {
    throw new Error(
      "Content Factory Redis command failed.",
    );
  }

  return data.result as T;
}

const APPEND_INDEX_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "local ids = {}",
  "if raw then",
  "  local ok, parsed = pcall(cjson.decode, raw)",
  "  if not ok or type(parsed) ~= 'table' then",
  "    return redis.error_reply('CONTENT_FACTORY_INDEX_CORRUPTED')",
  "  end",
  "  ids = parsed",
  "end",
  "for _, id in ipairs(ids) do",
  "  if id == ARGV[1] then return tostring(#ids) end",
  "end",
  "table.insert(ids, ARGV[1])",
  "local limit = tonumber(ARGV[2])",
  "while #ids > limit do table.remove(ids, 1) end",
  "redis.call('SET', KEYS[1], cjson.encode(ids))",
  "return tostring(#ids)",
].join("\n");

const REMOVE_INDEX_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "if not raw then return '0' end",
  "local ok, ids = pcall(cjson.decode, raw)",
  "if not ok or type(ids) ~= 'table' then",
  "  return redis.error_reply('CONTENT_FACTORY_INDEX_CORRUPTED')",
  "end",
  "local nextIds = {}",
  "local removed = false",
  "for _, id in ipairs(ids) do",
  "  if id == ARGV[1] then",
  "    removed = true",
  "  else",
  "    table.insert(nextIds, id)",
  "  end",
  "end",
  "redis.call('SET', KEYS[1], cjson.encode(nextIds))",
  "return removed and '1' or '0'",
].join("\n");

async function appendIndex(
  rawKey: string,
  indexId: string,
  limit: number,
): Promise<void> {
  await executeRedisCommand<string>([
    "EVAL",
    APPEND_INDEX_SCRIPT,
    "1",
    getNamespacedStorageKey(rawKey),
    indexId,
    String(limit),
  ]);
}

async function removeIndex(
  rawKey: string,
  indexId: string,
): Promise<void> {
  await executeRedisCommand<string>([
    "EVAL",
    REMOVE_INDEX_SCRIPT,
    "1",
    getNamespacedStorageKey(rawKey),
    indexId,
  ]);
}

async function readIndex(
  rawKey: string,
): Promise<string[]> {
  const value =
    await storage.get<unknown>(rawKey);

  if (value === null) {
    return [];
  }

  if (
    !Array.isArray(value) ||
    value.some(
      (item) => typeof item !== "string",
    )
  ) {
    throw new Error(
      "CONTENT_FACTORY_INDEX_CORRUPTED",
    );
  }

  return value;
}

export async function createProject(
  ownerId: string,
  input: ContentFactoryProjectInput,
  status: ContentFactoryProjectStatus,
): Promise<ContentFactoryProject> {
  await assertRedisReady();

  const now = Date.now();

  const project: ContentFactoryProject = {
    ...input,
    id: `cfp_${randomUUID()}`,
    ownerId,
    status,
    createdAt: now,
    updatedAt: now,
  };

  const key =
    projectKey(project.id);

  await storage.set(key, project);

  try {
    await appendIndex(
      ownerIndexKey(ownerId),
      project.id,
      MAX_PROJECTS_PER_OWNER,
    );

    await appendIndex(
      FOUNDER_INDEX_KEY,
      project.id,
      MAX_FOUNDER_INDEX,
    );
  } catch (error) {
    await storage.delete(key).catch(() => undefined);

    await removeIndex(
      ownerIndexKey(ownerId),
      project.id,
    ).catch(() => undefined);

    await removeIndex(
      FOUNDER_INDEX_KEY,
      project.id,
    ).catch(() => undefined);

    throw error;
  }

  return project;
}

export async function listOwnerProjects(
  ownerId: string,
): Promise<ContentFactoryProject[]> {
  await assertRedisReady();

  const ids =
    await readIndex(ownerIndexKey(ownerId));

  const records = await Promise.all(
    ids.map((id) =>
      storage.get<ContentFactoryProject>(
        projectKey(id),
      ),
    ),
  );

  return records
    .filter(
      (
        item,
      ): item is ContentFactoryProject =>
        Boolean(
          item &&
          item.ownerId === ownerId,
        ),
    )
    .sort(
      (a, b) =>
        b.createdAt - a.createdAt,
    );
}

export async function deleteOwnerProject(
  ownerId: string,
  projectId: string,
): Promise<boolean> {
  await assertRedisReady();

  if (!validProjectId(projectId)) {
    return false;
  }

  const key =
    projectKey(projectId);

  const project =
    await storage.get<ContentFactoryProject>(key);

  if (
    !project ||
    project.ownerId !== ownerId
  ) {
    return false;
  }

  await storage.delete(key);

  await removeIndex(
    ownerIndexKey(ownerId),
    projectId,
  );

  await removeIndex(
    FOUNDER_INDEX_KEY,
    projectId,
  );

  return true;
}

export async function listFounderProjects(): Promise<
  ContentFactoryProject[]
> {
  await assertRedisReady();

  const ids =
    await readIndex(FOUNDER_INDEX_KEY);

  const records = await Promise.all(
    ids.map((id) =>
      storage.get<ContentFactoryProject>(
        projectKey(id),
      ),
    ),
  );

  return records
    .filter(
      (
        item,
      ): item is ContentFactoryProject =>
        Boolean(item),
    )
    .sort(
      (a, b) =>
        b.createdAt - a.createdAt,
    );
}

export type ContentFactoryAssetKind =
  | "image"
  | "video"
  | "voice"
  | "music";

export interface ContentFactoryAsset {
  id: string;
  projectId: string;
  ownerId: string;
  kind: ContentFactoryAssetKind;
  fileName: string;
  contentType: string;
  size: number;
  storageKey: string;
  createdAt: number;
}

export interface ContentFactoryAssetInput {
  kind: ContentFactoryAssetKind;
  fileName: string;
  contentType: string;
  size: number;
  storageKey: string;
}

export async function getOwnedProject(
  ownerId: string,
  projectId: string,
): Promise<ContentFactoryProject | null> {
  await assertRedisReady();

  if (!validProjectId(projectId)) {
    return null;
  }

  const project =
    await storage.get<ContentFactoryProject>(
      projectKey(projectId),
    );

  if (
    !project ||
    project.ownerId !== ownerId
  ) {
    return null;
  }

  return project;
}

export async function createProjectAsset(
  ownerId: string,
  projectId: string,
  input: ContentFactoryAssetInput,
): Promise<ContentFactoryAsset> {
  await assertRedisReady();

  const project =
    await getOwnedProject(ownerId, projectId);

  if (!project) {
    throw new Error(
      "CONTENT_FACTORY_PROJECT_NOT_FOUND",
    );
  }

  const now = Date.now();

  const asset: ContentFactoryAsset = {
    id: `cfa_${randomUUID()}`,
    projectId,
    ownerId,
    kind: input.kind,
    fileName: input.fileName,
    contentType: input.contentType,
    size: input.size,
    storageKey: input.storageKey,
    createdAt: now,
  };

  const key =
    assetKey(asset.id);

  await storage.set(key, asset);

  try {
    await appendIndex(
      assetIndexKey(projectId),
      asset.id,
      MAX_ASSETS_PER_PROJECT,
    );
  } catch (error) {
    await storage.delete(key).catch(() => undefined);

    await removeIndex(
      assetIndexKey(projectId),
      asset.id,
    ).catch(() => undefined);

    throw error;
  }

  return asset;
}

export async function listProjectAssets(
  ownerId: string,
  projectId: string,
): Promise<ContentFactoryAsset[]> {
  await assertRedisReady();

  const project =
    await getOwnedProject(ownerId, projectId);

  if (!project) {
    return [];
  }

  const ids =
    await readIndex(assetIndexKey(projectId));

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
        item,
      ): item is ContentFactoryAsset =>
        Boolean(
          item &&
          item.ownerId === ownerId &&
          item.projectId === projectId,
        ),
    )
    .sort(
      (a, b) =>
        b.createdAt - a.createdAt,
    );
}

export async function getProjectAsset(
  ownerId: string,
  projectId: string,
  assetId: string,
): Promise<ContentFactoryAsset | null> {
  await assertRedisReady();

  if (!validAssetId(assetId)) {
    return null;
  }

  const project =
    await getOwnedProject(ownerId, projectId);

  if (!project) {
    return null;
  }

  const asset =
    await storage.get<ContentFactoryAsset>(
      assetKey(assetId),
    );

  if (
    !asset ||
    asset.ownerId !== ownerId ||
    asset.projectId !== projectId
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
  await assertRedisReady();

  const asset =
    await getProjectAsset(
      ownerId,
      projectId,
      assetId,
    );

  if (!asset) {
    return null;
  }

  await storage.delete(assetKey(asset.id));

  await removeIndex(
    assetIndexKey(projectId),
    asset.id,
  );

  return asset;
}

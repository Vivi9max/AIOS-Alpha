import { randomUUID } from "node:crypto";

import { storage } from "@/lib/server-storage";

import { listOwnerProjects } from "./store";
import { listProjectAssets } from "./assets";

import type { ContentFactoryAsset } from "./assets";

export type CompositionFit =
  | "cover"
  | "contain"
  | "original";

export type CompositionTransition =
  | "cut"
  | "fade"
  | "dissolve";

export type CompositionPosition =
  | "top"
  | "center"
  | "bottom";

export interface ContentFactoryScene {
  id: string;
  assetId: string;
  durationSeconds: number;
  fit: CompositionFit;
  transition: CompositionTransition;
  transitionDurationSeconds: number;
}

export interface ContentFactorySubtitle {
  id: string;
  text: string;
  startSeconds: number;
  endSeconds: number;
  fontSize: number;
  color: string;
  position: CompositionPosition;
}

export interface ContentFactoryAudioTrack {
  id: string;
  assetId: string;
  kind: "voice" | "music";
  volume: number;
  startSeconds: number;
  trimStartSeconds: number;
  trimEndSeconds: number | null;
  fadeInSeconds: number;
  fadeOutSeconds: number;
}

export interface ContentFactoryCompositionConfig {
  schemaVersion: 1;
  aspectRatio: "9:16" | "16:9" | "1:1";
  fps: 24 | 25 | 30;
  scenes: ContentFactoryScene[];
  subtitles: ContentFactorySubtitle[];
  audioTracks: ContentFactoryAudioTrack[];
}

export interface ContentFactoryComposition
  extends ContentFactoryCompositionConfig {
  id: string;
  projectId: string;
  ownerId: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

const KEY_PREFIX =
  "aios:content-factory:composition:";

const MAX_SCENES = 50;
const MAX_SUBTITLES = 100;
const MAX_AUDIO_TRACKS = 10;
const MAX_TOTAL_DURATION = 600;

function compositionKey(projectId: string): string {
  return `${KEY_PREFIX}${projectId}`;
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function isId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(value)
  );
}

function isFiniteNumber(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value)
  );
}

async function assertOwnedProject(
  ownerId: string,
  projectId: string,
): Promise<void> {
  const projects = await listOwnerProjects(ownerId);

  if (!projects.some((project) => project.id === projectId)) {
    throw new Error("CONTENT_FACTORY_PROJECT_NOT_FOUND");
  }
}

function parseScene(value: unknown): ContentFactoryScene | null {
  if (!isRecord(value)) return null;

  const {
    id,
    assetId,
    durationSeconds,
    fit,
    transition,
    transitionDurationSeconds,
  } = value;

  if (
    !isId(id) ||
    !isId(assetId) ||
    !isFiniteNumber(durationSeconds) ||
    durationSeconds < 1 ||
    durationSeconds > 120 ||
    !["cover", "contain", "original"].includes(String(fit)) ||
    !["cut", "fade", "dissolve"].includes(String(transition)) ||
    !isFiniteNumber(transitionDurationSeconds) ||
    transitionDurationSeconds < 0 ||
    transitionDurationSeconds > 5 ||
    (transition === "cut" && transitionDurationSeconds !== 0)
  ) {
    return null;
  }

  return {
    id,
    assetId,
    durationSeconds,
    fit: fit as CompositionFit,
    transition: transition as CompositionTransition,
    transitionDurationSeconds,
  };
}

function parseSubtitle(
  value: unknown,
): ContentFactorySubtitle | null {
  if (!isRecord(value)) return null;

  const {
    id,
    text,
    startSeconds,
    endSeconds,
    fontSize,
    color,
    position,
  } = value;

  if (
    !isId(id) ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > 2000 ||
    !isFiniteNumber(startSeconds) ||
    !isFiniteNumber(endSeconds) ||
    startSeconds < 0 ||
    endSeconds <= startSeconds ||
    !isFiniteNumber(fontSize) ||
    fontSize < 12 ||
    fontSize > 120 ||
    typeof color !== "string" ||
    !/^#[0-9a-fA-F]{6}$/.test(color) ||
    !["top", "center", "bottom"].includes(String(position))
  ) {
    return null;
  }

  return {
    id,
    text: text.trim(),
    startSeconds,
    endSeconds,
    fontSize,
    color,
    position: position as CompositionPosition,
  };
}

function parseAudioTrack(
  value: unknown,
): ContentFactoryAudioTrack | null {
  if (!isRecord(value)) return null;

  const {
    id,
    assetId,
    kind,
    volume,
    startSeconds,
    trimStartSeconds,
    trimEndSeconds,
    fadeInSeconds,
    fadeOutSeconds,
  } = value;

  if (
    !isId(id) ||
    !isId(assetId) ||
    !["voice", "music"].includes(String(kind)) ||
    !isFiniteNumber(volume) ||
    volume < 0 ||
    volume > 1 ||
    !isFiniteNumber(startSeconds) ||
    startSeconds < 0 ||
    !isFiniteNumber(trimStartSeconds) ||
    trimStartSeconds < 0 ||
    !(
      trimEndSeconds === null ||
      (
        isFiniteNumber(trimEndSeconds) &&
        trimEndSeconds > trimStartSeconds
      )
    ) ||
    !isFiniteNumber(fadeInSeconds) ||
    fadeInSeconds < 0 ||
    fadeInSeconds > 30 ||
    !isFiniteNumber(fadeOutSeconds) ||
    fadeOutSeconds < 0 ||
    fadeOutSeconds > 30
  ) {
    return null;
  }

  return {
    id,
    assetId,
    kind: kind as "voice" | "music",
    volume,
    startSeconds,
    trimStartSeconds,
    trimEndSeconds: trimEndSeconds as number | null,
    fadeInSeconds,
    fadeOutSeconds,
  };
}

export function parseCompositionConfig(
  value: unknown,
): ContentFactoryCompositionConfig | null {
  if (!isRecord(value)) return null;

  if (
    value.schemaVersion !== 1 ||
    !["9:16", "16:9", "1:1"].includes(
      String(value.aspectRatio),
    ) ||
    ![24, 25, 30].includes(Number(value.fps)) ||
    !Array.isArray(value.scenes) ||
    !Array.isArray(value.subtitles) ||
    !Array.isArray(value.audioTracks) ||
    value.scenes.length < 1 ||
    value.scenes.length > MAX_SCENES ||
    value.subtitles.length > MAX_SUBTITLES ||
    value.audioTracks.length > MAX_AUDIO_TRACKS
  ) {
    return null;
  }

  const scenes = value.scenes.map(parseScene);
  const subtitles = value.subtitles.map(parseSubtitle);
  const audioTracks = value.audioTracks.map(parseAudioTrack);

  if (
    scenes.some((item) => item === null) ||
    subtitles.some((item) => item === null) ||
    audioTracks.some((item) => item === null)
  ) {
    return null;
  }

  const parsedScenes = scenes as ContentFactoryScene[];
  const parsedSubtitles = subtitles as ContentFactorySubtitle[];
  const parsedAudio = audioTracks as ContentFactoryAudioTrack[];

  const totalDuration = parsedScenes.reduce(
    (sum, scene) => sum + scene.durationSeconds,
    0,
  );

  if (totalDuration > MAX_TOTAL_DURATION) {
    return null;
  }

  if (
    parsedSubtitles.some(
      (item) => item.endSeconds > totalDuration,
    ) ||
    parsedAudio.some(
      (item) =>
        item.startSeconds +
          (item.trimEndSeconds === null
            ? 0
            : item.trimEndSeconds - item.trimStartSeconds) >
        totalDuration + 600,
    )
  ) {
    return null;
  }

  return {
    schemaVersion: 1,
    aspectRatio: value.aspectRatio as "9:16" | "16:9" | "1:1",
    fps: Number(value.fps) as 24 | 25 | 30,
    scenes: parsedScenes,
    subtitles: parsedSubtitles,
    audioTracks: parsedAudio,
  };
}

function validateAssetReferences(
  config: ContentFactoryCompositionConfig,
  assets: ContentFactoryAsset[],
): void {
  const assetMap = new Map(
    assets.map((asset) => [asset.id, asset]),
  );

  for (const scene of config.scenes) {
    const asset = assetMap.get(scene.assetId);

    if (
      !asset ||
      (asset.kind !== "image" && asset.kind !== "video")
    ) {
      throw new Error("COMPOSITION_SCENE_ASSET_INVALID");
    }
  }

  for (const track of config.audioTracks) {
    const asset = assetMap.get(track.assetId);

    if (!asset || asset.kind !== track.kind) {
      throw new Error("COMPOSITION_AUDIO_ASSET_INVALID");
    }
  }
}

export async function getOwnerComposition(
  ownerId: string,
  projectId: string,
): Promise<ContentFactoryComposition | null> {
  await assertOwnedProject(ownerId, projectId);

  const composition =
    await storage.get<ContentFactoryComposition>(
      compositionKey(projectId),
    );

  if (
    !composition ||
    composition.ownerId !== ownerId ||
    composition.projectId !== projectId ||
    composition.schemaVersion !== 1
  ) {
    return null;
  }

  return composition;
}

export async function saveOwnerComposition(
  ownerId: string,
  projectId: string,
  input: unknown,
): Promise<ContentFactoryComposition> {
  await assertOwnedProject(ownerId, projectId);

  const config = parseCompositionConfig(input);

  if (!config) {
    throw new Error("INVALID_COMPOSITION_CONFIG");
  }

  const assets = await listProjectAssets(ownerId, projectId);

  validateAssetReferences(config, assets);

  const key = compositionKey(projectId);

  const previous =
    await storage.get<ContentFactoryComposition>(key);

  if (
    previous &&
    (
      previous.ownerId !== ownerId ||
      previous.projectId !== projectId
    )
  ) {
    throw new Error("COMPOSITION_OWNERSHIP_MISMATCH");
  }

  const now = Date.now();

  const composition: ContentFactoryComposition = {
    ...config,
    id: previous?.id ?? `cfc_${randomUUID()}`,
    projectId,
    ownerId,
    revision: (previous?.revision ?? 0) + 1,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };

  await storage.set(key, composition);

  const verified =
    await storage.get<ContentFactoryComposition>(key);

  if (
    !verified ||
    verified.id !== composition.id ||
    verified.ownerId !== ownerId ||
    verified.revision !== composition.revision
  ) {
    throw new Error("COMPOSITION_PERSISTENCE_VERIFICATION_FAILED");
  }

  return composition;
}

import { randomUUID } from "node:crypto";

import { storage } from "@/lib/server-storage";

import { listOwnerProjects } from "./store";
import { listProjectAssets } from "./assets";

import type { ContentFactoryAsset } from "./assets";

export type CompositionFit = "cover" | "contain" | "original";
export type CompositionTransition = "cut" | "fade" | "dissolve";
export type CompositionPosition = "top" | "center" | "bottom";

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

const KEY_PREFIX = "aios:content-factory:composition:";
const MAX_SCENES = 50;
const MAX_SUBTITLES = 100;
const MAX_AUDIO_TRACKS = 10;
const MAX_TOTAL_DURATION = 600;

const FIT_VALUES: readonly string[] = ["cover", "contain", "original"];
const TRANSITION_VALUES: readonly string[] = ["cut", "fade", "dissolve"];
const POSITION_VALUES: readonly string[] = ["top", "center", "bottom"];
const AUDIO_KIND_VALUES: readonly string[] = ["voice", "music"];
const ASPECT_VALUES: readonly string[] = ["9:16", "16:9", "1:1"];
const FPS_VALUES: readonly number[] = [24, 25, 30];

function compositionKey(projectId: string): string {
  return `${KEY_PREFIX}${projectId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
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
    typeof fit !== "string" ||
    !FIT_VALUES.includes(fit) ||
    typeof transition !== "string" ||
    !TRANSITION_VALUES.includes(transition) ||
    !isFiniteNumber(transitionDurationSeconds) ||
    transitionDurationSeconds < 0 ||
    transitionDurationSeconds > 5 ||
    transitionDurationSeconds > durationSeconds ||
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

function parseSubtitle(value: unknown): ContentFactorySubtitle | null {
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
    typeof position !== "string" ||
    !POSITION_VALUES.includes(position)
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

function parseAudioTrack(value: unknown): ContentFactoryAudioTrack | null {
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
    typeof kind !== "string" ||
    !AUDIO_KIND_VALUES.includes(kind) ||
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
    typeof value.aspectRatio !== "string" ||
    !ASPECT_VALUES.includes(value.aspectRatio) ||
    typeof value.fps !== "number" ||
    !FPS_VALUES.includes(value.fps) ||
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

  const allIds = [
    ...parsedScenes.map((item) => item.id),
    ...parsedSubtitles.map((item) => item.id),
    ...parsedAudio.map((item) => item.id),
  ];

  if (new Set(allIds).size !== allIds.length) {
    return null;
  }

  const totalDuration = parsedScenes.reduce(
    (sum, scene) => sum + scene.durationSeconds,
    0,
  );

  if (
    !Number.isFinite(totalDuration) ||
    totalDuration > MAX_TOTAL_DURATION
  ) {
    return null;
  }

  if (
    parsedSubtitles.some((item) => item.endSeconds > totalDuration)
  ) {
    return null;
  }

  for (const track of parsedAudio) {
    if (track.startSeconds >= totalDuration) {
      return null;
    }

    const effectiveDuration =
      track.trimEndSeconds === null
        ? totalDuration - track.startSeconds
        : track.trimEndSeconds - track.trimStartSeconds;

    const effectiveEnd = track.startSeconds + effectiveDuration;

    if (
      !Number.isFinite(effectiveDuration) ||
      effectiveDuration <= 0 ||
      effectiveEnd > totalDuration ||
      track.fadeInSeconds + track.fadeOutSeconds > effectiveDuration
    ) {
      return null;
    }
  }

  return {
    schemaVersion: 1,
    aspectRatio: value.aspectRatio as "9:16" | "16:9" | "1:1",
    fps: value.fps as 24 | 25 | 30,
    scenes: parsedScenes,
    subtitles: parsedSubtitles,
    audioTracks: parsedAudio,
  };
}

function parseStoredComposition(
  value: unknown,
): ContentFactoryComposition {
  if (!isRecord(value)) {
    throw new Error("COMPOSITION_RECORD_CORRUPTED");
  }

  const config = parseCompositionConfig(value);

  if (
    !config ||
    !isId(value.id) ||
    typeof value.projectId !== "string" ||
    !value.projectId ||
    typeof value.ownerId !== "string" ||
    !value.ownerId ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 1 ||
    !isFiniteNumber(value.createdAt) ||
    value.createdAt <= 0 ||
    !isFiniteNumber(value.updatedAt) ||
    value.updatedAt <= 0
  ) {
    throw new Error("COMPOSITION_RECORD_CORRUPTED");
  }

  return {
    ...config,
    id: value.id,
    projectId: value.projectId,
    ownerId: value.ownerId,
    revision: value.revision as number,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

function validateAssetReferences(
  config: ContentFactoryCompositionConfig,
  assets: ContentFactoryAsset[],
): void {
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));

  for (const scene of config.scenes) {
    const asset = assetMap.get(scene.assetId);

    if (!asset || (asset.kind !== "image" && asset.kind !== "video")) {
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

  const stored = await storage.get<unknown>(compositionKey(projectId));

  if (stored === null) {
    return null;
  }

  const composition = parseStoredComposition(stored);

  if (
    composition.ownerId !== ownerId ||
    composition.projectId !== projectId
  ) {
    throw new Error("COMPOSITION_OWNERSHIP_MISMATCH");
  }

  return composition;
}

export async function saveOwnerComposition(
  ownerId: string,
  projectId: string,
  expectedRevision: number,
  input: unknown,
): Promise<ContentFactoryComposition> {
  await assertOwnedProject(ownerId, projectId);

  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision >= Number.MAX_SAFE_INTEGER
  ) {
    throw new Error("INVALID_COMPOSITION_REVISION");
  }

  const config = parseCompositionConfig(input);

  if (!config) {
    throw new Error("INVALID_COMPOSITION_CONFIG");
  }

  const assets = await listProjectAssets(ownerId, projectId);
  validateAssetReferences(config, assets);

  const key = compositionKey(projectId);
  const stored = await storage.get<unknown>(key);

  const previous =
    stored === null ? null : parseStoredComposition(stored);

  if (
    previous &&
    (previous.ownerId !== ownerId || previous.projectId !== projectId)
  ) {
    throw new Error("COMPOSITION_OWNERSHIP_MISMATCH");
  }

  const currentRevision = previous?.revision ?? 0;

  if (currentRevision !== expectedRevision) {
    throw new Error("COMPOSITION_REVISION_CONFLICT");
  }

  const now = Date.now();

  const composition: ContentFactoryComposition = {
    ...config,
    id: previous?.id ?? `cfc_${randomUUID()}`,
    projectId,
    ownerId,
    revision: expectedRevision + 1,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };

  const saved = await storage.compareAndSetRevision(
    key,
    expectedRevision,
    composition,
  );

  if (!saved) {
    throw new Error("COMPOSITION_REVISION_CONFLICT");
  }

  const verifiedRaw = await storage.get<unknown>(key);

  if (verifiedRaw === null) {
    throw new Error("COMPOSITION_PERSISTENCE_VERIFICATION_FAILED");
  }

  const verified = parseStoredComposition(verifiedRaw);

  if (
    verified.revision > composition.revision
  ) {
    throw new Error("COMPOSITION_REVISION_CONFLICT");
  }

  if (JSON.stringify(verified) !== JSON.stringify(composition)) {
    throw new Error("COMPOSITION_PERSISTENCE_VERIFICATION_FAILED");
  }

  return composition;
}

import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

import {
  assertSameOrigin,
  readContentFactorySession,
} from "@/lib/content-factory/auth";

import {
  listOwnerProjects,
} from "@/lib/content-factory/store";

import {
  createProjectAsset,
  listProjectAssets,
} from "@/lib/content-factory/assets";

import {
  persistMediaAsset,
  retrieveMediaAsset,
  deleteMediaAsset,
} from "@/lib/runtime/media/durable-storage";

import {
  renderMedia,
} from "@/lib/runtime/media/render";

import type {
  MediaAsset,
  RenderRequest,
  Timeline,
} from "@/lib/runtime/media/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_SELECTED_ASSETS = 24;
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;

const ALLOWED_VISUAL_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
]);

const ALLOWED_AUDIO_TYPES = new Set([
  "audio/mpeg",
  "audio/wav",
  "audio/mp4",
  "audio/aac",
]);

function json(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function getDimensions(
  aspectRatio: unknown,
): { width: number; height: number } {
  switch (aspectRatio) {
    case "16:9":
      return { width: 1920, height: 1080 };
    case "1:1":
      return { width: 1080, height: 1080 };
    case "4:5":
      return { width: 1080, height: 1350 };
    case "9:16":
    default:
      return { width: 1080, height: 1920 };
  }
}

function getExtension(mimeType: string): string {
  switch (mimeType) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "video/mp4":
      return ".mp4";
    case "audio/mpeg":
      return ".mp3";
    case "audio/wav":
      return ".wav";
    case "audio/mp4":
      return ".m4a";
    case "audio/aac":
      return ".aac";
    default:
      throw new Error("UNSUPPORTED_MEDIA_TYPE");
  }
}

function safeDuration(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    return 30;
  }

  return Math.min(60, Math.max(15, Math.round(value)));
}

function makeMediaAsset(input: {
  id: string;
  type: MediaAsset["type"];
  mimeType: string;
  localPath: string;
  fileName: string;
  sizeBytes: number;
}): MediaAsset {
  const now = Date.now();

  return {
    id: input.id,
    type: input.type,
    status: "ready",
    provider: "uploaded",
    mimeType: input.mimeType,
    storageKey: input.localPath,
    title: input.fileName,
    fileSizeBytes: input.sizeBytes,
    metadata: {
      source: "content-factory-project-assets",
      localRender: true,
    },
    createdAt: now,
    updatedAt: now,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Local video rendering failed.";
}

export async function POST(
  request: NextRequest,
  context: {
    params: Promise<{ projectId: string }>;
  },
) {
  if (!assertSameOrigin(request)) {
    return json({
      success: false,
      code: "INVALID_ORIGIN",
      error: "Invalid request origin.",
    }, 403);
  }

  const session = readContentFactorySession(request);

  if (!session) {
    return json({
      success: false,
      code: "SESSION_REQUIRED",
      error: "Customer session required.",
    }, 401);
  }

  const { projectId } = await context.params;

  if (!/^cfp_[a-f0-9-]{36}$/.test(projectId)) {
    return json({
      success: false,
      code: "INVALID_PROJECT_ID",
      error: "Invalid project ID.",
    }, 400);
  }

  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return json({
      success: false,
      code: "INVALID_JSON",
      error: "Invalid request body.",
    }, 400);
  }

  if (body.paidConsent !== false) {
    return json({
      success: false,
      code: "LOCAL_RENDER_CONSENT_INVALID",
      error: "Local rendering must explicitly use paidConsent=false.",
    }, 400);
  }

  if (
    !Array.isArray(body.assetIds) ||
    body.assetIds.length === 0 ||
    body.assetIds.length > MAX_SELECTED_ASSETS
  ) {
    return json({
      success: false,
      code: "INVALID_ASSET_SELECTION",
      error: "Select between 1 and 24 project assets.",
    }, 400);
  }

  const assetIds = body.assetIds;

  if (
    assetIds.some(
      (id) =>
        typeof id !== "string" ||
        !/^cfa_[a-f0-9-]{36}$/.test(id),
    ) ||
    new Set(assetIds).size !== assetIds.length
  ) {
    return json({
      success: false,
      code: "INVALID_ASSET_IDS",
      error: "One or more asset IDs are invalid.",
    }, 400);
  }

  const projects = await listOwnerProjects(session.ownerId);

  const project = projects.find(
    (item) =>
      item.id === projectId &&
      item.ownerId === session.ownerId,
  );

  if (!project) {
    return json({
      success: false,
      code: "PROJECT_NOT_FOUND",
      error: "Project not found or access denied.",
    }, 404);
  }

  const projectAssets = await listProjectAssets(
    session.ownerId,
    projectId,
  );

  const selectedAssets = assetIds.map((id) =>
    projectAssets.find((asset) => asset.id === id),
  );

  if (selectedAssets.some((asset) => !asset)) {
    return json({
      success: false,
      code: "ASSET_OWNERSHIP_VALIDATION_FAILED",
      error: "One or more selected assets do not belong to this project.",
    }, 403);
  }

  const assets = selectedAssets.filter(
    (asset): asset is NonNullable<typeof asset> =>
      Boolean(asset),
  );

  const visualAssets = assets.filter(
    (asset) =>
      asset.kind === "image" ||
      asset.kind === "video",
  );

  const voiceAssets = assets.filter(
    (asset) => asset.kind === "voice",
  );

  const musicAssets = assets.filter(
    (asset) => asset.kind === "music",
  );

  if (visualAssets.length === 0) {
    return json({
      success: false,
      code: "VISUAL_ASSET_REQUIRED",
      error: "At least one image or video is required.",
    }, 400);
  }

  if (voiceAssets.length > 1 || musicAssets.length > 1) {
    return json({
      success: false,
      code: "AUDIO_SELECTION_LIMIT",
      error: "Select at most one voice track and one music track.",
    }, 400);
  }

  for (const asset of assets) {
    const allowed =
      asset.kind === "image" || asset.kind === "video"
        ? ALLOWED_VISUAL_TYPES.has(asset.mimeType)
        : ALLOWED_AUDIO_TYPES.has(asset.mimeType);

    if (!allowed) {
      return json({
        success: false,
        code: "UNSUPPORTED_PROJECT_ASSET",
        error: `Unsupported media type: ${asset.mimeType}`,
      }, 400);
    }
  }

  const totalBytes = assets.reduce(
    (total, asset) => total + asset.sizeBytes,
    0,
  );

  if (totalBytes > MAX_TOTAL_BYTES) {
    return json({
      success: false,
      code: "RENDER_INPUT_LIMIT_EXCEEDED",
      error: "Selected media exceeds the 500 MB render limit.",
    }, 413);
  }

  const durationSeconds = safeDuration(body.durationSeconds);
  const dimensions = getDimensions(body.aspectRatio);

  const temporaryDirectory = await fs.mkdtemp(
    path.join(os.tmpdir(), "aios-local-render-"),
  );

  let persistedOutputId: string | undefined;

  try {
    const localAssets = new Map<string, MediaAsset>();

    for (let index = 0; index < assets.length; index += 1) {
      const asset = assets[index];

      const retrieved = await retrieveMediaAsset({
        ownerUserId: session.ownerId,
        assetId: asset.mediaAssetId,
      });

      if (
        !retrieved.success ||
        !retrieved.body ||
        retrieved.body.byteLength === 0
      ) {
        throw new Error(
          retrieved.error || "PROJECT_ASSET_RETRIEVAL_FAILED",
        );
      }

      if (retrieved.body.byteLength !== asset.sizeBytes) {
        throw new Error("PROJECT_ASSET_SIZE_MISMATCH");
      }

      const localPath = path.join(
        temporaryDirectory,
        `${index}${getExtension(asset.mimeType)}`,
      );

      await fs.writeFile(
        localPath,
        Buffer.from(retrieved.body),
        { flag: "wx" },
      );

      const type: MediaAsset["type"] =
        asset.kind === "voice"
          ? "voice"
          : asset.kind === "music"
            ? "music"
            : asset.kind;

      localAssets.set(
        asset.id,
        makeMediaAsset({
          id: asset.id,
          type,
          mimeType: asset.mimeType,
          localPath,
          fileName: asset.fileName,
          sizeBytes: asset.sizeBytes,
        }),
      );
    }

    const perVisualDuration =
      durationSeconds / visualAssets.length;

    const visualTracks = visualAssets.map(
      (asset, index) => ({
        id: `visual-${index + 1}`,
        asset: localAssets.get(asset.id)!,
        startTimeSeconds: index * perVisualDuration,
        durationSeconds: perVisualDuration,
        opacity: 1,
      }),
    );

    const voiceTracks = voiceAssets.map((asset) => ({
      id: `voice-${asset.id}`,
      asset: localAssets.get(asset.id)!,
      startTimeSeconds: 0,
      durationSeconds,
      volume: 1,
    }));

    const musicTracks = musicAssets.map((asset) => ({
      id: `music-${asset.id}`,
      asset: localAssets.get(asset.id)!,
      startTimeSeconds: 0,
      durationSeconds,
      volume: 0.25,
      loop: true,
    }));

    const now = Date.now();

    const timeline: Timeline = {
      id: `timeline-${crypto.randomUUID()}`,
      durationSeconds,
      width: dimensions.width,
      height: dimensions.height,
      frameRate: 30,
      background: "#000000",
      visualTracks,
      voiceTracks,
      musicTracks,
      subtitleTracks: [],
      metadata: {
        source: "content-factory-local-assets",
        projectId,
        paidConsent: false,
      },
      createdAt: now,
      updatedAt: now,
    };

    const renderRequest: RenderRequest = {
      id: `local-${crypto.randomUUID()}`,
      timeline,
      outputFormat: "mp4",
      quality: "standard",
      userId: session.ownerId,
      projectId,
      createdAt: now,
    };

    const rendered = await renderMedia(
      renderRequest,
      {
        outputDirectory: temporaryDirectory,
        outputFileName: "final.mp4",
        overwrite: true,
        timeoutMs: 240_000,
        keepIntermediateFiles: false,
        metadata: {
          paidConsent: false,
          source: "user-uploaded-assets",
        },
      },
    );

    if (!rendered.success || !rendered.outputPath) {
      throw new Error(
        rendered.result.error ||
        rendered.result.code ||
        "FFMPEG_RENDER_FAILED",
      );
    }

    const outputStats = await fs.stat(rendered.outputPath);

    if (
      outputStats.size <= 0 ||
      outputStats.size > 250 * 1024 * 1024
    ) {
      throw new Error("RENDER_OUTPUT_SIZE_INVALID");
    }

    const persisted = await persistMediaAsset({
      ownerUserId: session.ownerId,
      localPath: rendered.outputPath,
      type: "render",
      projectId,
    });

    if (!persisted.success || !persisted.assetId) {
      throw new Error(
        persisted.error || "RENDER_OUTPUT_PERSISTENCE_FAILED",
      );
    }

    persistedOutputId = persisted.assetId;

    const outputAsset = await createProjectAsset(
      session.ownerId,
      projectId,
      {
        mediaAssetId: persisted.assetId,
        kind: "video",
        fileName: `${project.title || "AIOS"}-final.mp4`,
        mimeType: "video/mp4",
        sizeBytes: outputStats.size,
      },
    );

    return json({
      success: true,
      code: "C176_LOCAL_RENDER_COMPLETED",
      paidConsent: false,
      projectId,
      durationSeconds,
      output: {
        assetId: outputAsset.id,
        mediaAssetId: persisted.assetId,
        fileName: outputAsset.fileName,
        mimeType: outputAsset.mimeType,
        sizeBytes: outputAsset.sizeBytes,
        contentUrl: `/api/media?assetId=${encodeURIComponent(persisted.assetId)}`,
      },
      message: "Local MP4 rendering completed and saved to durable storage.",
    }, 201);
  } catch (error) {
    if (persistedOutputId) {
      await deleteMediaAsset({
        ownerUserId: session.ownerId,
        assetId: persistedOutputId,
      }).catch(() => undefined);
    }

    const message = errorMessage(error);

    const status =
      message.includes("NOT_FOUND") ||
      message.includes("not found")
        ? 404
        : message.includes("UNSUPPORTED")
          ? 400
          : 500;

    return json({
      success: false,
      code: "C176_LOCAL_RENDER_FAILED",
      error: message,
      paidConsent: false,
    }, status);
  } finally {
    await fs.rm(temporaryDirectory, {
      recursive: true,
      force: true,
    }).catch(() => undefined);
  }
}

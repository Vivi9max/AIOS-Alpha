import {
  NextRequest,
  NextResponse,
} from "next/server";

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  AIOS_USER_COOKIE,
  resolveAlphaIdentity,
} from "@/lib/auth/identity";

import {
  runWithUserContext,
} from "@/lib/runtime/request-context";

import {
  APP_CONFIG,
} from "@/lib/config/app";

import {
  generateStoryboard,
} from "@/lib/runtime/media/storyboard";

import {
  createOneClickVideoProject,
  type VideoCompositionOptions,
} from "@/lib/runtime/media/composer";

import {
  renderMedia,
} from "@/lib/runtime/media/render";

import {
  generateOpenAIMedia,
} from "@/lib/runtime/media/openai";

import {
  retrieveGoogleVideoJob,
  downloadGoogleVideo,
  isGoogleVideoConfigured,
} from "@/lib/runtime/media/google-video";

import {
  createMediaGenerationJob,
  getMediaGenerationJob,
  resolveMediaGenerationRoute,
  resolveAvailableMediaGenerationRoute,
  getMediaGenerationRoutes,
} from "@/lib/runtime/media/generation-router";

import {
  MEDIA_ASPECT_RATIO_OPTIONS,
  MEDIA_DURATION_OPTIONS,
  MEDIA_LANGUAGE_OPTIONS,
  normalizeMediaOptions,
} from "@/lib/runtime/media/options";

import type {
  MediaAsset,
  MediaCapabilityContext,
} from "@/lib/runtime/media/types";

import {
  createMediaSession,
  resolveMediaSession,
  MEDIA_SESSION_COOKIE_NAME,
  MEDIA_SESSION_COOKIE_MAX_AGE,
  verifyDurableStorageConnectivity,
  persistMediaAsset,
  retrieveMediaAsset,
  deleteMediaAsset,
} from "@/lib/runtime/media/durable-storage";

import {
  listProjectAssets,
} from "@/lib/content-factory/store";

import {
  readContentFactorySession,
} from "@/lib/content-factory/auth";

import {
  listOwnerProjects,
} from "@/lib/content-factory/store";

interface ResolvedMediaPrincipal {
  principal: string;
  cookieValue?: string;
  expiresAt: number;
}

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

export const maxDuration =
  300;

type MediaOperation =
  | "plan"
  | "generate"
  | "render"
  | "video-create"
  | "video-status";

type ComposerResolution =
  | "720p"
  | "1080p"
  | "4k";

interface MediaRequestBody {
  operation?: unknown;

  prompt?: unknown;

  title?: unknown;

  description?: unknown;

  language?: unknown;

  aspectRatio?: unknown;

  targetPlatform?: unknown;

  durationSeconds?: unknown;

  sceneCount?: unknown;

  style?: unknown;

  width?: unknown;

  height?: unknown;

  frameRate?: unknown;

  outputFormat?: unknown;

  quality?: unknown;

  includeSubtitles?: unknown;

  musicPrompt?: unknown;

  musicProvider?: unknown;

  musicModel?: unknown;

  musicVolume?: unknown;

  voiceVolume?: unknown;

  assets?: unknown;

  videoId?: unknown;

  videoModel?: unknown;

  videoSeconds?: unknown;

  videoProvider?: unknown;

  videoResolution?: unknown;

  resolution?: unknown;

  provider?: unknown;

  model?: unknown;

  paidConsent?: unknown;

  projectId?: unknown;

  mode?: unknown;

  assetIds?: unknown;

  scenes?: unknown;

  voiceAssetId?: unknown;

  musicAssetId?: unknown;
}

function jsonResponse(
  body: unknown,
  status = 200,
): NextResponse {
  return NextResponse.json(
    body,
    {
      status,
      headers: {
        "Cache-Control":
          "no-store",
        "Content-Type":
          "application/json; charset=utf-8",
      },
    },
  );
}

function applyIdentityCookie(
  response: NextResponse,
  userId: string,
): NextResponse {
  response.cookies.set(
    AIOS_USER_COOKIE,
    userId,
    {
      httpOnly: true,
      sameSite: "lax",
      secure:
        process.env.NODE_ENV ===
        "production",
      path: "/",
      maxAge:
        60 * 60 * 24 * 365,
    },
  );

  return response;
}

function setMediaSessionCookie(
  response: NextResponse,
  cookieValue: string,
): NextResponse {
  response.cookies.set(
    MEDIA_SESSION_COOKIE_NAME,
    cookieValue,
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: MEDIA_SESSION_COOKIE_MAX_AGE,
    },
  );

  return response;
}

async function readMediaSessionToken(
  request: NextRequest,
): Promise<string | null> {
  const token =
    request.cookies.get(MEDIA_SESSION_COOKIE_NAME)?.value;

  return token && token.trim() ? token : null;
}

async function requireMediaPrincipal(
  request: NextRequest,
): Promise<ResolvedMediaPrincipal | null> {
  const token =
    await readMediaSessionToken(request);

  if (!token) {
    return null;
  }

  const session =
    await resolveMediaSession(token);

  if (!session) {
    return null;
  }

  return {
    principal: session.principal,
    expiresAt: session.expiresAt,
  };
}

async function resolveMediaPrincipal(
  request: NextRequest,
): Promise<ResolvedMediaPrincipal> {
  const existing =
    await requireMediaPrincipal(request);

  if (existing) {
    return existing;
  }

  const session =
    createMediaSession();

  return {
    principal: session.principal,
    cookieValue: session.cookieValue,
    expiresAt: session.expiresAt,
  };
}

function publicMediaAsset(
  asset: MediaAsset,
  assetId: string,
): MediaAsset {
  const url = `/api/media?assetId=${encodeURIComponent(assetId)}`;
  const metadata = { ...(asset.metadata || {}) };

  delete metadata.outputPath;
  delete metadata.localPath;
  delete metadata.filePath;

  return {
    ...asset,
    id: assetId,
    url,
    storageKey: url,
    metadata,
    updatedAt: Date.now(),
  };
}

async function persistMediaAssets(
  mediaPrincipal: string,
  assets: MediaAsset[],
  projectId: string,
): Promise<{
  success: boolean;
  assets: Map<string, MediaAsset>;
  error?: string;
}> {
  const persisted = new Map<string, MediaAsset>();
  const createdAssetIds: string[] = [];

  try {
    for (const asset of assets) {
      if (
        !asset ||
        typeof asset.storageKey !== "string" ||
        !asset.storageKey.trim()
      ) {
        continue;
      }

      const sceneId =
        typeof asset.metadata?.sceneId === "string"
          ? asset.metadata.sceneId
          : undefined;

      const result = await persistMediaAsset({
        ownerUserId: mediaPrincipal,
        localPath: asset.storageKey,
        type: asset.type,
        sceneId,
        projectId,
      });

      if (!result.success || !result.assetId) {
        throw new Error(
          result.error || `Unable to persist media asset ${asset.id}.`,
        );
      }

      createdAssetIds.push(result.assetId);
      persisted.set(
        asset.id,
        publicMediaAsset(asset, result.assetId),
      );
    }

    return {
      success: true,
      assets: persisted,
    };
  } catch (error) {
    await Promise.all(
      createdAssetIds.map(async (assetId) => {
        try {
          await deleteMediaAsset({
            ownerUserId: mediaPrincipal,
            assetId,
          });
        } catch {
          // Best-effort cleanup must not hide the original failure.
        }
      }),
    );

    return {
      success: false,
      assets: new Map(),
      error:
        error instanceof Error
          ? error.message
          : "Unable to persist generated media assets.",
    };
  }
}

function sanitizePersistedAssets<T>(
  value: T,
  persisted: Map<string, MediaAsset>,
): T {
  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizePersistedAssets(item, persisted),
    ) as T;
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const record = value as Record<string, unknown>;

  if (
    typeof record.id === "string" &&
    persisted.has(record.id) &&
    typeof record.type === "string" &&
    typeof record.status === "string"
  ) {
    return persisted.get(record.id) as T;
  }

  const sanitized: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(record)) {
    if (
      key === "outputPath" ||
      key === "localPath" ||
      key === "filePath"
    ) {
      continue;
    }

    sanitized[key] = sanitizePersistedAssets(item, persisted);
  }

  return sanitized as T;
}

function isPaidMediaOperation(operation: MediaOperation): boolean {
  return (
    operation === "generate" ||
    operation === "render" ||
    operation === "video-create"
  );
}

function isLocalAssetsRenderRequest(
  body: MediaRequestBody,
): boolean {
  return (
    body.operation === "render" &&
    body.mode === "local-assets"
  );
}

function storageUnavailableResponse(
  reason: string | undefined,
): Record<string, unknown> {
  return {
    success: false,
    code: "MEDIA_DURABLE_STORAGE_UNAVAILABLE",
    content:
      reason ||
      "Durable media storage is unavailable. No paid media generation was started.",
    storage: {
      provider: "cloudflare-r2",
      metadata: "upstash-redis",
      ready: false,
    },
  };
}

function asString(
  value: unknown,
): string | undefined {
  if (
    typeof value !==
    "string"
  ) {
    return undefined;
  }

  const normalized =
    value
      .replace(/\s+/g, " ")
      .trim();

  return (
    normalized ||
    undefined
  );
}

async function resolveVerifiedContentFactoryProject(
  request: NextRequest,
  projectIdValue: unknown,
): Promise<{
  ownerId: string;
  projectId: string;
} | null> {
  const projectId = asString(projectIdValue);

  if (!projectId) {
    return null;
  }

  const session =
    readContentFactorySession(request);

  if (!session) {
    return null;
  }

  const projects =
    await listOwnerProjects(session.ownerId);

  const project =
    projects.find((item) => item.id === projectId);

  if (
    !project ||
    project.ownerId !== session.ownerId
  ) {
    return null;
  }

  return {
    ownerId: session.ownerId,
    projectId: project.id,
  };
}

function asPositiveNumber(
  value: unknown,
): number | undefined {
  if (
    typeof value !==
      "number" ||
    !Number.isFinite(value) ||
    value <= 0
  ) {
    return undefined;
  }

  return value;
}

function asBoolean(
  value: unknown,
): boolean | undefined {
  return typeof value ===
    "boolean"
    ? value
    : undefined;
}

function resolveOperation(
  value: unknown,
): MediaOperation {
  if (
    value === "generate" ||
    value === "render" ||
    value === "video-create" ||
    value === "video-status"
  ) {
    return value;
  }

  return "plan";
}

function normalizeAssets(
  value: unknown,
): MediaAsset[] {
  if (
    !Array.isArray(value)
  ) {
    return [];
  }

  return value
    .slice(0, 40)
    .filter(
      (
        item,
      ): item is MediaAsset =>
        Boolean(
          item &&
          typeof item ===
            "object",
        ),
    )
    .map(
      (
        item,
      ) => {
        const source =
          item as Partial<MediaAsset>;

        return {
          ...source,

          id:
            typeof source.id ===
            "string"
              ? source.id
              : `media-asset-${Date.now()}`,

          type:
            source.type ||
            "video",

          status:
            source.status ||
            "pending",

          provider:
            source.provider ||
            "uploaded",

          createdAt:
            typeof source.createdAt ===
            "number"
              ? source.createdAt
              : Date.now(),

          updatedAt:
            typeof source.updatedAt ===
            "number"
              ? source.updatedAt
              : Date.now(),
        } as MediaAsset;
      },
    );
}

function resolveComposerResolution(
  value: unknown,
): ComposerResolution {
  if (
    value === "4k" ||
    value === "4K"
  ) {
    return "4k";
  }

  if (
    value === "1080p"
  ) {
    return "1080p";
  }

  return "720p";
}

function getResolutionDimensions(
  resolution: ComposerResolution,
  aspectRatio: string,
) {
  const portrait =
    aspectRatio === "9:16" ||
    aspectRatio === "4:5";

  const square =
    aspectRatio === "1:1";

  if (resolution === "4k") {
    if (portrait) {
      if (aspectRatio === "4:5") {
        return {
          width: 2160,
          height: 2700,
        };
      }

      return {
        width: 2160,
        height: 3840,
      };
    }

    if (square) {
      return {
        width: 2160,
        height: 2160,
      };
    }

    if (aspectRatio === "4:3") {
      return {
        width: 3840,
        height: 2880,
      };
    }

    if (aspectRatio === "3:2") {
      return {
        width: 3840,
        height: 2560,
      };
    }

    return {
      width: 3840,
      height: 2160,
    };
  }

  if (
    resolution === "1080p"
  ) {
    if (portrait) {
      if (aspectRatio === "4:5") {
        return {
          width: 1080,
          height: 1350,
        };
      }

      return {
        width: 1080,
        height: 1920,
      };
    }

    if (square) {
      return {
        width: 1080,
        height: 1080,
      };
    }

    if (aspectRatio === "4:3") {
      return {
        width: 1440,
        height: 1080,
      };
    }

    if (aspectRatio === "3:2") {
      return {
        width: 1620,
        height: 1080,
      };
    }

    return {
      width: 1920,
      height: 1080,
    };
  }

  if (portrait) {
    if (aspectRatio === "4:5") {
      return {
        width: 720,
        height: 900,
      };
    }

    return {
      width: 720,
      height: 1280,
    };
  }

  if (square) {
    return {
      width: 720,
      height: 720,
    };
  }

  if (aspectRatio === "4:3") {
    return {
      width: 960,
      height: 720,
    };
  }

  if (aspectRatio === "3:2") {
    return {
      width: 1080,
      height: 720,
    };
  }

  return {
    width: 1280,
    height: 720,
  };
}

function buildCompositionOptions(
  body: MediaRequestBody,
  mediaOptions: ReturnType<
    typeof normalizeMediaOptions
  >,
): VideoCompositionOptions {
  const resolution =
    resolveComposerResolution(
      body.resolution ||
        body.videoResolution,
    );

  const dimensions =
    getResolutionDimensions(
      resolution,
      mediaOptions.aspectRatio,
    );

  return {
    title:
      asString(
        body.title,
      ),

    description:
      asString(
        body.description,
      ),

    width:
      dimensions.width,

    height:
      dimensions.height,

    frameRate:
      asPositiveNumber(
        body.frameRate,
      ) || 30,

    outputFormat:
      body.outputFormat ===
        "webm"
        ? "webm"
        : "mp4",

    quality:
      body.quality ===
        "draft"
        ? "draft"
        : body.quality ===
            "high"
          ? "high"
          : "standard",

    language:
      mediaOptions.language,

    includeSubtitles:
      asBoolean(
        body.includeSubtitles,
      ),

    musicPrompt:
      asString(
        body.musicPrompt,
      ),

    musicProvider:
      asString(
        body.musicProvider,
      ),

    musicModel:
      asString(
        body.musicModel,
      ),

    musicVolume:
      asPositiveNumber(
        body.musicVolume,
      ),

    voiceVolume:
      asPositiveNumber(
        body.voiceVolume,
      ),
  };
}

function buildStoryboardOptions(
  body: MediaRequestBody,
  assets: MediaAsset[],
  mediaOptions: ReturnType<
    typeof normalizeMediaOptions
  >,
) {
  return {
    title:
      asString(
        body.title,
      ),

    description:
      asString(
        body.description,
      ),

    language:
      mediaOptions.language,

    aspectRatio:
      mediaOptions.aspectRatio,

    targetPlatform:
      asString(
        body.targetPlatform,
      ) ||
      (
        mediaOptions.orientation ===
        "landscape"
          ? "video"
          : "short-video"
      ),

    durationSeconds:
      mediaOptions.durationSeconds,

    sceneCount:
      asPositiveNumber(
        body.sceneCount,
      ),

    style:
      asString(
        body.style,
      ),

    inputAssets:
      assets,
  };
}

function buildContext(
  userId: string,
  locale: string,
  assets: MediaAsset[],
): MediaCapabilityContext {
  const now =
    Date.now();

  return {
    requestId:
      `media-${now}-${Math.random()
        .toString(36)
        .slice(2, 8)}`,

    userId,

    projectId:
      `media-project-${now}`,

    locale,

    inputAssets:
      assets,

    metadata: {
      runtime:
        APP_CONFIG.runtimeId,

      runtimeVersion:
        APP_CONFIG.version,

      runtimeRelease:
        APP_CONFIG.release,

      capability:
        "media.one-click-video",
    },
  };
}

function resolveMediaRouterModel(
  value: unknown,
): string | undefined {
  return asString(value);
}

/**
 * C146.16
 *
 * Execute AIOS Composer as a REAL fallback provider.
 *
 * Important:
 * - Automatic routing may fall back to Composer.
 * - Explicit Google requests remain Google-only.
 * - Composer execution reuses the existing AIOS
 *   storyboard -> media generation -> FFmpeg pipeline.
 */
async function executeComposerFallback(
  body: MediaRequestBody,
  mediaPrincipal: string,
  userId: string,
  locale: string,
  route: ReturnType<
    typeof resolveAvailableMediaGenerationRoute
  >,
): Promise<Record<string, unknown>> {
  const result =
    await executeComposerPipeline(
      {
        ...body,

        operation:
          "render",
      },
      mediaPrincipal,
      userId,
      locale,
    );

  return {
    ...result,

    provider:
      "aios-composer",

    providerName:
      "AIOS Composer",

    providerModel:
      "aios-composer",

    fallback:
      true,

    fallbackFrom:
      "google-veo",

    route,

    code:
      result.success
        ? "C146_18_COMPOSER_FALLBACK_RENDERED"
        : result.code,

    content:
      result.success
        ? "Google Veo was unavailable, so AIOS automatically executed the existing AIOS Composer pipeline."
        : result.content,
  };
}

async function executeDirectVideoCreate(
  body: MediaRequestBody,
  mediaPrincipal: string,
  userId: string,
  locale: string,
) {
  const prompt =
    asString(
      body.prompt,
    );

  if (!prompt) {
    return {
      success: false,

      code:
        "MEDIA_PROMPT_REQUIRED",

      content:
        locale === "zh-CN"
          ? "请输入视频需求。"
          : locale === "ja"
            ? "動画の要件を入力してください。"
            : "Please provide a video request.",
    };
  }

  const mediaOptions =
    normalizeMediaOptions({
      language:
        body.language,

      aspectRatio:
        body.aspectRatio,

      durationSeconds:
        body.durationSeconds,
    });

  const requestedResolution =
    asString(
      body.videoResolution ||
        body.resolution,
    ) || "720p";

  const requestedProvider =
    asString(
      body.videoProvider ||
        body.provider,
    );

  const requestedModel =
    resolveMediaRouterModel(
      body.videoModel ||
        body.model,
    );

  /*
   * Critical C146.16 change:
   *
   * Automatic routing uses
   * resolveAvailableMediaGenerationRoute().
   *
   * Therefore:
   *
   * GEMINI configured
   *   -> Google Veo
   *
   * GEMINI missing
   *   -> AIOS Composer
   */
  const route =
    resolveAvailableMediaGenerationRoute({
      kind: "video",

      prompt,

      provider:
        requestedProvider,

      model:
        requestedModel,

      resolution:
        requestedResolution,

      aspectRatio:
        mediaOptions.aspectRatio,

      durationSeconds:
        8,
    });

  /*
   * If Composer was selected automatically
   * or explicitly, execute the real Composer
   * pipeline instead of returning
   * MEDIA_PROVIDER_ROUTE_NOT_ASYNC.
   */
  if (
    route.provider ===
    "aios-composer"
  ) {
    if (!route.configured) {
      return {
        success: false,

        code:
          "MEDIA_PROVIDER_NOT_CONFIGURED",

        content:
          locale === "zh-CN"
            ? "AIOS Composer 当前没有可用的 OpenAI 媒体服务配置。"
            : locale === "ja"
              ? "AIOS Composer に利用可能な OpenAI メディア設定がありません。"
              : "AIOS Composer does not have a configured OpenAI media provider.",

        provider:
          route.provider,

        route,
      };
    }

    return executeComposerFallback(
      body,
      mediaPrincipal,
      userId,
      locale,
      route,
    );
  }

  /*
   * Explicit Google route:
   * never silently fallback.
   */
  if (
    route.provider ===
      "google-veo" &&
    !isGoogleVideoConfigured()
  ) {
    return {
      success: false,

      code:
        "GEMINI_API_KEY_MISSING",

      content:
        locale === "zh-CN"
          ? "已明确指定 Google Veo，但尚未配置 GEMINI_API_KEY。"
          : locale === "ja"
            ? "Google Veo が明示的に指定されていますが、GEMINI_API_KEY が設定されていません。"
            : "Google Veo was explicitly requested, but GEMINI_API_KEY is not configured.",

      provider:
        route.provider,

      route,

      fallback:
        false,
    };
  }

  const generation =
    await createMediaGenerationJob({
      kind: "video",

      prompt,

      provider:
        requestedProvider,

      model:
        requestedModel,

      resolution:
        requestedResolution,

      aspectRatio:
        mediaOptions.aspectRatio,

      durationSeconds:
        8,
    });

  if (
    !generation.success
  ) {
    return {
      success: false,

      code:
        generation.code,

      content:
        generation.error ||
        "Media generation failed.",

      route:
        generation.route,

      provider:
        generation.route.provider,

      providerModel:
        generation.route.model,

      error:
        generation.error,

      fallback:
        false,
    };
  }

  const job =
    generation.job;

  return {
    success: true,

    code:
      "C146_16_MEDIA_ROUTER_JOB_CREATED",

    content:
      "AIOS Media Generation Router created a real asynchronous Google Veo video generation job.",

    provider:
      generation.route.provider,

    providerName:
      "Google Veo",

    providerModel:
      generation.route.model,

    providerJobId:
      generation.providerJobId,

    providerStatus:
      generation.providerStatus,

    providerProgress:
      generation.providerProgress,

    resolution:
      generation.route.resolution,

    mediaOptions,

    route:
      generation.route,

    fallback:
      false,

    job,

    projectId:
      asString(body.projectId),

    requestedDurationSeconds:
      mediaOptions.durationSeconds,

    directProviderDurationSupported:
      8,
  };
}

async function executeDirectVideoStatus(
  body: MediaRequestBody,
) {
  const videoId =
    asString(
      body.videoId,
    );

  if (!videoId) {
    return {
      success: false,

      code:
        "MEDIA_VIDEO_ID_REQUIRED",

      content:
        "Video ID is required.",
    };
  }

  const generation =
    await getMediaGenerationJob(
      videoId,
    );

  if (
    !generation.success &&
    !generation.job
  ) {
    return {
      success: false,

      code:
        generation.code,

      content:
        generation.error ||
        "Unable to retrieve media generation status.",

      route:
        generation.route,

      provider:
        generation.route.provider,

      providerJobId:
        generation.providerJobId,

      providerStatus:
        generation.providerStatus,

      providerProgress:
        generation.providerProgress,
    };
  }

  return {
    success:
      generation.success,

    code:
      generation.code,

    content:
      generation.error ||
      (
        generation.providerStatus ===
        "completed"
          ? "Google Veo video generation completed."
          : generation.providerStatus ===
              "failed"
            ? "Google Veo video generation failed."
            : "Google Veo video generation is still in progress."
      ),

    provider:
      generation.route.provider,

    providerName:
      generation.route.provider ===
      "google-veo"
        ? "Google Veo"
        : generation.route.provider,

    providerJobId:
      generation.providerJobId,

    providerStatus:
      generation.providerStatus,

    providerProgress:
      generation.providerProgress,

    projectId:
      asString(body.projectId),

    route:
      generation.route,

    job:
      generation.job,

    contentUrl:
      generation.providerStatus ===
      "completed"
        ? `/api/media?videoId=${encodeURIComponent(
            videoId,
          )}&content=1&provider=google${
            asString(body.projectId)
              ? `&projectId=${encodeURIComponent(asString(body.projectId) as string)}`
              : ""
          }`
        : undefined,
  };
}

async function executeComposerPipeline(
  body: MediaRequestBody,
  mediaPrincipal: string,
  userId: string,
  locale: string,
): Promise<Record<string, unknown>> {
  const operation =
    resolveOperation(
      body.operation,
    );

  if (
    operation ===
    "video-create"
  ) {
    return executeDirectVideoCreate(
      body,
      mediaPrincipal,
      userId,
      locale,
    );
  }

  if (
    operation ===
    "video-status"
  ) {
    return executeDirectVideoStatus(
      body,
    );
  }

  const prompt =
    asString(
      body.prompt,
    );

  if (!prompt) {
    return {
      success: false,

      code:
        "MEDIA_PROMPT_REQUIRED",

      content:
        locale === "zh-CN"
          ? "请输入视频需求。"
          : locale === "ja"
            ? "動画の要件を入力してください。"
            : "Please provide a video request.",
    };
  }

  const assets =
    normalizeAssets(
      body.assets,
    );

  const mediaOptions =
    normalizeMediaOptions({
      language:
        body.language,

      aspectRatio:
        body.aspectRatio,

      durationSeconds:
        body.durationSeconds,
    });

  const storyboardResult =
    generateStoryboard(
      prompt,
      buildStoryboardOptions(
        body,
        assets,
        mediaOptions,
      ),
    );

  if (
    !storyboardResult.success ||
    !storyboardResult.storyboard
  ) {
    return {
      success: false,

      code:
        storyboardResult.code,

      error:
        storyboardResult.error,

      content:
        storyboardResult.error ||
        "Storyboard generation failed.",
    };
  }

  const storyboard =
    storyboardResult.storyboard;

  const context =
    buildContext(
      userId,
      locale,
      assets,
    );

  const compositionOptions =
    buildCompositionOptions(
      body,
      mediaOptions,
    );

  const initialProject =
    createOneClickVideoProject(
      storyboard,
      compositionOptions,
      context,
    );

  if (
    !initialProject.success
  ) {
    return {
      success: false,

      code:
        initialProject.code,

      content:
        "AIOS Media composition failed.",

      errors:
        initialProject.errors,

      warnings:
        initialProject.warnings,

      storyboard,

      project:
        initialProject.project,

      plan:
        initialProject.plan,
    };
  }

  if (
    operation ===
    "plan"
  ) {
    const resolution =
      resolveComposerResolution(
        body.resolution ||
          body.videoResolution,
      );

    return {
      success: true,

      code:
        "C146_16_MEDIA_PLAN_READY",

      content:
        "AIOS Media Runtime prepared the video generation plan.",

      operation,

      mediaOptions,

      resolution,

      resolutionDimensions: {
        width:
          compositionOptions.width,

        height:
          compositionOptions.height,
      },

      generationRouter: {
        active: true,

        routes:
          getMediaGenerationRoutes(),
      },

      storyboard,

      project:
        initialProject.project,

      plan:
        initialProject.plan,

      runtime:
        APP_CONFIG.runtimeId,

      runtimeVersion:
        APP_CONFIG.version,

      runtimeRelease:
        APP_CONFIG.release,
    };
  }

  const generation =
    await generateOpenAIMedia(
      storyboard,
      {
        width:
          mediaOptions.width,

        height:
          mediaOptions.height,

        frameRate:
          asPositiveNumber(
            body.frameRate,
          ) || 30,

        imageQuality:
          "auto",
      },
      context,
    );

  if (
    !generation.success
  ) {
    const partialPersistence =
      await persistMediaAssets(
        mediaPrincipal,
        generation.assets,
        asString(body.projectId) || initialProject.project.id,
      );

    if (!partialPersistence.success) {
      return {
        success: false,
        code: "MEDIA_ASSET_PERSISTENCE_FAILED",
        content: partialPersistence.error,
        operation,
        storyboard,
        project: initialProject.project,
        runtime: APP_CONFIG.runtimeId,
        runtimeVersion: APP_CONFIG.version,
        runtimeRelease: APP_CONFIG.release,
      };
    }

    return sanitizePersistedAssets({
      success: false,
      code: generation.code,
      content:
        generation.errors.join("\n") ||
        "OpenAI media generation failed.",
      operation,
      mediaOptions,
      storyboard,
      generation,
      project: initialProject.project,
      plan: initialProject.plan,
      runtime: APP_CONFIG.runtimeId,
      runtimeVersion: APP_CONFIG.version,
      runtimeRelease: APP_CONFIG.release,
    }, partialPersistence.assets);
  }

  const generatedVideos =
    generation.videoAssets;

  const generatedVoices =
    generation.voiceAssets;

  const finalPlan =
    initialProject.plan;

  finalPlan.timeline = {
    ...finalPlan.timeline,

    visualTracks:
      finalPlan.timeline.visualTracks.map(
        (
          track,
        ) => {
          const sceneId =
            track.metadata
              ?.sceneId;

          const generated =
            generatedVideos.find(
              (
                asset,
              ) =>
                asset.metadata
                  ?.sceneId ===
                sceneId,
            );

          if (!generated) {
            return track;
          }

          return {
            ...track,

            asset:
              generated,

            metadata: {
              ...track.metadata,

              pending:
                false,

              provider:
                "openai+ffmpeg",
            },
          };
        },
      ),

    voiceTracks:
      finalPlan.timeline.voiceTracks.map(
        (
          track,
        ) => {
          const sceneId =
            track.asset.metadata
              ?.sceneId;

          const generated =
            generatedVoices.find(
              (
                asset,
              ) =>
                asset.metadata
                  ?.sceneId ===
                sceneId,
            );

          if (!generated) {
            return track;
          }

          return {
            ...track,

            asset:
              generated,
          };
        },
      ),

    musicTracks: [],
  };

  finalPlan.assets = [
    ...generation.assets,
  ];

  finalPlan.status =
    generatedVideos.length ===
      storyboard.scenes.length &&
    generatedVoices.length ===
      storyboard.scenes.filter(
        (
          scene,
        ) =>
          Boolean(
            scene.narration,
          ),
      ).length
      ? "ready_for_render"
      : "ready_for_generation";

  const generationPersistence =
    await persistMediaAssets(
      mediaPrincipal,
      generation.assets,
      asString(body.projectId) || initialProject.project.id,
    );

  if (!generationPersistence.success) {
    return {
      success: false,
      code: "MEDIA_ASSET_PERSISTENCE_FAILED",
      content: generationPersistence.error,
      operation,
      mediaOptions,
      storyboard,
      project: initialProject.project,
      plan: finalPlan,
      runtime: APP_CONFIG.runtimeId,
      runtimeVersion: APP_CONFIG.version,
      runtimeRelease: APP_CONFIG.release,
    };
  }

  if (
    operation ===
    "generate"
  ) {
    return sanitizePersistedAssets({
      success:
        finalPlan.status ===
        "ready_for_render",
      code:
        finalPlan.status ===
        "ready_for_render"
          ? "C146_16_REAL_MEDIA_GENERATION_READY"
          : "C146_16_REAL_MEDIA_GENERATION_PARTIAL",
      content:
        finalPlan.status ===
        "ready_for_render"
          ? "AIOS generated the real scene videos and narration. The project is ready for final FFmpeg composition."
          : "AIOS generated media assets, but some assets are still incomplete.",
      operation,
      mediaOptions,
      storyboard,
      generation,
      project: initialProject.project,
      plan: finalPlan,
      runtime: APP_CONFIG.runtimeId,
      runtimeVersion: APP_CONFIG.version,
      runtimeRelease: APP_CONFIG.release,
    }, generationPersistence.assets);
  }

  if (
    finalPlan.status !==
    "ready_for_render"
  ) {
    return sanitizePersistedAssets({
      success: false,
      code: "C146_16_RENDER_BLOCKED_INCOMPLETE_GENERATION",
      content:
        "AIOS did not render the video because the generated media assets are incomplete.",
      operation,
      mediaOptions,
      storyboard,
      generation,
      project: initialProject.project,
      plan: finalPlan,
      runtime: APP_CONFIG.runtimeId,
      runtimeVersion: APP_CONFIG.version,
      runtimeRelease: APP_CONFIG.release,
    }, generationPersistence.assets);
  }

  const render =
    await renderMedia(
      finalPlan.render.request,
      {
        outputDirectory:
          process.env.AIOS_MEDIA_OUTPUT_DIR ||
          undefined,

        outputFileName:
          `${finalPlan.projectId}.mp4`,

        overwrite:
          true,
      },
    );

  let allPersistedAssets =
    new Map(generationPersistence.assets);

  if (render.success && render.outputPath && render.result.outputAsset) {
    const outputPersistence = await persistMediaAssets(
      mediaPrincipal,
      [render.result.outputAsset],
      asString(body.projectId) || initialProject.project.id,
    );

    if (!outputPersistence.success) {
      return {
        success: false,
        code: "MEDIA_RENDER_PERSISTENCE_FAILED",
        content:
          outputPersistence.error ||
          "The rendered video could not be saved to durable storage.",
        operation,
        storyboard,
        generation: sanitizePersistedAssets(
          generation,
          generationPersistence.assets,
        ),
        project: initialProject.project,
        plan: sanitizePersistedAssets(
          finalPlan,
          generationPersistence.assets,
        ),
        runtime: APP_CONFIG.runtimeId,
        runtimeVersion: APP_CONFIG.version,
        runtimeRelease: APP_CONFIG.release,
      };
    }

    allPersistedAssets = new Map([
      ...allPersistedAssets,
      ...outputPersistence.assets,
    ]);
  }

  return sanitizePersistedAssets({
    success: render.success,
    code: render.result.code,
    content:
      render.success
        ? "AIOS generated and rendered the video successfully."
        : render.result.error ||
          "AIOS video rendering failed.",
    operation,
    mediaOptions,
    storyboard,
    generation,
    project: initialProject.project,
    plan: finalPlan,
    render: render.result,
    generationRouter: {
      active: true,
      provider: "aios-composer",
      model: "aios-composer",
      routeSource: "media-generation-router",
      automaticFallback: true,
    },
    runtime: APP_CONFIG.runtimeId,
    runtimeVersion: APP_CONFIG.version,
    runtimeRelease: APP_CONFIG.release,
  }, allPersistedAssets);
}

interface LocalAssetsSceneInput {
  assetId: string;
  durationSeconds?: number;
}

interface ResolvedLocalAsset {
  assetId: string;
  type: "image" | "video";
  contentType: string;
  body: Buffer;
}

function normalizeLocalSceneInputs(
  value: unknown,
): LocalAssetsSceneInput[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const result: LocalAssetsSceneInput[] = [];

  for (const item of value) {
    if (!item || typeof item !== "object") {
      continue;
    }

    const record = item as Record<string, unknown>;
    const assetId =
      typeof record.assetId === "string"
        ? record.assetId.trim()
        : "";

    if (!assetId) {
      continue;
    }

    result.push({
      assetId,
      durationSeconds:
        typeof record.durationSeconds === "number" &&
        Number.isFinite(record.durationSeconds) &&
        record.durationSeconds > 0
          ? Math.min(Math.max(record.durationSeconds, 1), 120)
          : undefined,
    });
  }

  return result;
}

async function executeLocalAssetsRender(
  body: MediaRequestBody,
  mediaPrincipal: string,
  userId: string,
  locale: string,
): Promise<Record<string, unknown>> {
  const projectId =
    asString(body.projectId);

  if (!projectId) {
    return {
      success: false,
      code: "CONTENT_FACTORY_PROJECT_INVALID",
      content:
        locale === "zh-CN"
          ? "本地素材渲染需要有效的项目 ID。"
          : locale === "ja"
            ? "ローカル素材のレンダリングには有効なプロジェクト ID が必要です。"
            : "A valid project ID is required for local-asset rendering.",
    };
  }

  const sceneInputs =
    normalizeLocalSceneInputs(body.scenes);

  const assetIdsFromBody =
    Array.isArray(body.assetIds)
      ? body.assetIds
          .filter(
            (item): item is string =>
              typeof item === "string" && item.trim().length > 0,
          )
          .map((item) => item.trim())
      : [];

  const orderedAssetIds: string[] = [];
  const seen = new Set<string>();

  for (const scene of sceneInputs) {
    if (!seen.has(scene.assetId)) {
      seen.add(scene.assetId);
      orderedAssetIds.push(scene.assetId);
    }
  }

  for (const assetId of assetIdsFromBody) {
    if (!seen.has(assetId)) {
      seen.add(assetId);
      orderedAssetIds.push(assetId);
    }
  }

  if (orderedAssetIds.length === 0) {
    return {
      success: false,
      code: "MEDIA_LOCAL_ASSETS_REQUIRED",
      content:
        locale === "zh-CN"
          ? "请至少选择一个已上传的图片或视频素材。"
          : locale === "ja"
            ? "アップロード済みの画像または動画素材を 1 つ以上選択してください。"
            : "Select at least one uploaded image or video asset.",
    };
  }

  const ownedAssets =
    await listProjectAssets({
      ownerId: mediaPrincipal,
      projectId,
    });

  const ownedById = new Map(
    ownedAssets.map((asset) => [asset.id, asset]),
  );

  for (const assetId of orderedAssetIds) {
    if (!ownedById.has(assetId)) {
      return {
        success: false,
        code: "CONTENT_FACTORY_ASSET_FORBIDDEN",
        content:
          locale === "zh-CN"
            ? "所选素材不属于当前项目或当前会话。"
            : locale === "ja"
              ? "選択した素材はこのプロジェクトまたはセッションに属していません。"
              : "A selected asset does not belong to this project or session.",
        projectId,
      };
    }
  }

  const optionalAssetIds: string[] = [];

  const voiceAssetId =
    asString(body.voiceAssetId);

  if (voiceAssetId) {
    optionalAssetIds.push(voiceAssetId);
  }

  const musicAssetId =
    asString(body.musicAssetId);

  if (musicAssetId) {
    optionalAssetIds.push(musicAssetId);
  }

  for (const assetId of optionalAssetIds) {
    if (!ownedById.has(assetId)) {
      return {
        success: false,
        code: "CONTENT_FACTORY_ASSET_FORBIDDEN",
        content:
          locale === "zh-CN"
            ? "所选音频素材不属于当前项目或当前会话。"
            : locale === "ja"
              ? "選択した音声素材はこのプロジェクトまたはセッションに属していません。"
              : "A selected audio asset does not belong to this project or session.",
        projectId,
      };
    }
  }

  const resolvedVisuals: ResolvedLocalAsset[] = [];

  for (const assetId of orderedAssetIds) {
    const metadata = ownedById.get(assetId)!;

    const stored =
      await retrieveMediaAsset({
        ownerUserId: mediaPrincipal,
        assetId,
      });

    if (!stored || !stored.success || !stored.body) {
      return {
        success: false,
        code: stored?.code || "MEDIA_ASSET_NOT_FOUND",
        content:
          stored?.error ||
          "An uploaded asset could not be read from durable storage.",
        projectId,
        assetId,
      };
    }

    const type: "image" | "video" =
      (metadata as { kind?: string }).kind === "image"
        ? "image"
        : "video";

    resolvedVisuals.push({
      assetId,
      type,
      contentType:
        stored.contentType ||
        (type === "image" ? "image/png" : "video/mp4"),
      body: Buffer.from(stored.body),
    });
  }

  const mediaOptions =
    normalizeMediaOptions({
      language: body.language,
      aspectRatio: body.aspectRatio,
      durationSeconds: body.durationSeconds,
    });

  const compositionOptions =
    buildCompositionOptions(
      body,
      mediaOptions,
    );

  const temporaryDirectory =
    await fs.mkdtemp(
      path.join(
        os.tmpdir(),
        "aios-local-assets-",
      ),
    );

  try {
    const timelineScenes = [];

    for (let index = 0; index < resolvedVisuals.length; index += 1) {
      const visual = resolvedVisuals[index];
      const sceneInput = sceneInputs.find(
        (scene) => scene.assetId === visual.assetId,
      );

      const sceneDuration =
        sceneInput?.durationSeconds ||
        Math.max(
          1,
          Math.round(
            mediaOptions.durationSeconds /
              resolvedVisuals.length,
          ),
        );

      const extension =
        visual.type === "image"
          ? visual.contentType.includes("jpeg")
            ? "jpg"
            : visual.contentType.includes("webp")
              ? "webp"
              : "png"
          : "mp4";

      const filePath = path.join(
        temporaryDirectory,
        `scene-${index}-${visual.assetId.replace(/[^a-zA-Z0-9_-]/g, "-")}.${extension}`,
      );

      await fs.writeFile(filePath, visual.body);

      timelineScenes.push({
        id: `local-scene-${index + 1}`,
        kind: visual.type,
        durationSeconds: sceneDuration,
        localPath: filePath,
        assetId: visual.assetId,
      });
    }

    const totalDuration = timelineScenes.reduce(
      (sum, scene) => sum + scene.durationSeconds,
      0,
    );

    const storyboard = {
      title:
        asString(body.title) ||
        "AIOS Local Assets",
      description:
        asString(body.description),
      language: mediaOptions.language,
      aspectRatio: mediaOptions.aspectRatio,
      targetPlatform:
        asString(body.targetPlatform) ||
        (mediaOptions.orientation === "landscape"
          ? "video"
          : "short-video"),
      durationSeconds: totalDuration,
      style: asString(body.style),
      scenes: timelineScenes.map((scene, index) => ({
        id: scene.id,
        index,
        durationSeconds: scene.durationSeconds,
        visualPrompt: "",
        narration: "",
        metadata: {
          localAssetId: scene.assetId,
          localAssetKind: scene.kind,
        },
      })),
      metadata: {
        source: "local-assets",
        projectId,
      },
    };

    const context = buildContext(
      userId,
      locale,
      [],
    );

    const initialProject =
      createOneClickVideoProject(
        storyboard as never,
        compositionOptions,
        context,
      );

    if (!initialProject.success || !initialProject.project) {
      return {
        success: false,
        code: initialProject.code,
        content:
          "AIOS Media composition failed.",
        errors: initialProject.errors,
        warnings: initialProject.warnings,
        projectId,
      };
    }

    const plan = initialProject.plan;

    plan.timeline = {
      ...plan.timeline,
      visualTracks: plan.timeline.visualTracks.map((track, index) => {
        const scene = timelineScenes[index];

        if (!scene) {
          return track;
        }

        return {
          ...track,
          asset: {
            ...track.asset,
            id: scene.assetId,
            type: scene.kind,
            status: "ready",
            provider: "uploaded",
            storageKey: scene.localPath,
            metadata: {
              ...(track.asset?.metadata || {}),
              sceneId: scene.id,
              localAssetId: scene.assetId,
              localAssetKind: scene.kind,
              loopImage: scene.kind === "image",
            },
          },
          metadata: {
            ...track.metadata,
            pending: false,
            provider: "local-assets",
          },
        };
      }),
      voiceTracks: [],
      musicTracks: [],
    };

    plan.assets = plan.timeline.visualTracks
      .map((track) => track.asset)
      .filter(Boolean);
    plan.status = "ready_for_render";

    const render =
      await renderMedia(
        plan.render.request,
        {
          outputDirectory:
            process.env.AIOS_MEDIA_OUTPUT_DIR ||
            undefined,
          outputFileName:
            `${plan.projectId}.mp4`,
          overwrite: true,
        },
      );

    if (
      !render.success ||
      !render.outputPath ||
      !render.result.outputAsset
    ) {
      return {
        success: false,
        code: render.result.code || "MEDIA_RENDER_FAILED",
        content:
          render.result.error ||
          "AIOS local-asset rendering failed.",
        projectId,
        plan,
      };
    }

    const outputPersistence =
      await persistMediaAsset({
        ownerUserId: mediaPrincipal,
        localPath: render.outputPath,
        type: "video",
        projectId,
      });

    if (!outputPersistence.success || !outputPersistence.assetId) {
      return {
        success: false,
        code: "MEDIA_RENDER_PERSISTENCE_FAILED",
        content:
          outputPersistence.error ||
          "The rendered video could not be saved to durable storage.",
        projectId,
      };
    }

    const stored =
      await retrieveMediaAsset({
        ownerUserId: mediaPrincipal,
        assetId: outputPersistence.assetId,
      });

    if (!stored.success || !stored.body) {
      try {
        await deleteMediaAsset({
          ownerUserId: mediaPrincipal,
          assetId: outputPersistence.assetId,
        });
      } catch {
        // Best-effort cleanup after failed read-back verification.
      }

      return {
        success: false,
        code: stored.code || "MEDIA_RENDER_READBACK_FAILED",
        content:
          stored.error ||
          "The rendered video could not be read back from durable storage.",
        projectId,
      };
    }

    return {
      success: true,
      code: "C176_1_LOCAL_ASSETS_RENDER_READY",
      content:
        "AIOS rendered the uploaded media into a local-assets MP4.",
      operation: "render",
      mode: "local-assets",
      projectId,
      mediaOptions,
      output: {
        assetId: outputPersistence.assetId,
        url: `/api/media?assetId=${encodeURIComponent(outputPersistence.assetId)}`,
        contentType: stored.contentType || "video/mp4",
        size: stored.size || stored.body.byteLength,
      },
      render: render.result,
      runtime: APP_CONFIG.runtimeId,
      runtimeVersion: APP_CONFIG.version,
      runtimeRelease: APP_CONFIG.release,
    };
  } finally {
    try {
      await fs.rm(
        temporaryDirectory,
        {
          recursive: true,
          force: true,
        },
      );
    } catch {
      // Best-effort temporary file cleanup.
    }
  }
}

async function executeMediaRequest(
  body: MediaRequestBody,
  mediaPrincipal: string,
  userId: string,
  locale: string,
): Promise<Record<string, unknown>> {
  const operation =
    resolveOperation(
      body.operation,
    );

  if (
    operation ===
    "video-create"
  ) {
    return executeDirectVideoCreate(
      body,
      mediaPrincipal,
      userId,
      locale,
    );
  }

  if (
    operation ===
    "video-status"
  ) {
    return executeDirectVideoStatus(
      body,
    );
  }

  if (isLocalAssetsRenderRequest(body)) {
    return executeLocalAssetsRender(
      body,
      mediaPrincipal,
      userId,
      locale,
    );
  }

  return executeComposerPipeline(
    body,
    mediaPrincipal,
    userId,
    locale,
  );
}

export async function GET(
  request: NextRequest,
) {
  const identity =
    resolveAlphaIdentity(
      request,
    );

  const assetId =
    request.nextUrl.searchParams.get(
      "assetId",
    );

  if (assetId) {
    const contentFactorySession =
      readContentFactorySession(request);

    const legacyMediaSession =
      await requireMediaPrincipal(request);

    if (!contentFactorySession && !legacyMediaSession) {
      return jsonResponse(
        {
          success: false,
          code: "MEDIA_SESSION_UNAUTHORIZED",
          content: "A valid signed media session is required.",
        },
        401,
      );
    }

    let asset:
      Awaited<ReturnType<typeof retrieveMediaAsset>> | null = null;

    if (contentFactorySession) {
      asset = await retrieveMediaAsset({
        ownerUserId: contentFactorySession.ownerId,
        assetId,
      });
    }

    // Preserve access to assets created before owner unification.
    if (
      (!asset || !asset.success || !asset.body) &&
      legacyMediaSession
    ) {
      asset = await retrieveMediaAsset({
        ownerUserId: legacyMediaSession.principal,
        assetId,
      });
    }

    if (!asset || !asset.success || !asset.body) {
      return jsonResponse(
        {
          success: false,
          code: asset?.code || "MEDIA_ASSET_NOT_FOUND",
          content: asset?.error || "Media asset could not be retrieved.",
        },
        asset?.code === "MEDIA_ASSET_NOT_FOUND" || !asset ? 404 : 502,
      );
    }

    return new NextResponse(
      asset.body,
      {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": asset.contentType || "application/octet-stream",
          "Content-Length": String(asset.size || asset.body.byteLength),
          "Content-Disposition": "inline",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }

  const videoId =
    request.nextUrl.searchParams.get(
      "videoId",
    );

  const content =
    request.nextUrl.searchParams.get(
      "content",
    );

  const provider =
    request.nextUrl.searchParams.get(
      "provider",
    ) || "google";

  const contentFactorySession =
    videoId
      ? readContentFactorySession(request)
      : null;

  const videoMediaSession =
    videoId
      ? await requireMediaPrincipal(request)
      : null;

  const requestedVideoProjectId =
    request.nextUrl.searchParams.get("projectId");

  let verifiedVideoProject:
    | { ownerId: string; projectId: string }
    | null = null;

  if (videoId && requestedVideoProjectId) {
    verifiedVideoProject =
      await resolveVerifiedContentFactoryProject(
        request,
        requestedVideoProjectId,
      );

    if (!verifiedVideoProject) {
      return jsonResponse(
        {
          success: false,
          code: "CONTENT_FACTORY_PROJECT_FORBIDDEN",
          content: "The requested Content Factory project does not belong to this session.",
        },
        403,
      );
    }
  }

  if (
    videoId &&
    !contentFactorySession &&
    !videoMediaSession
  ) {
    return jsonResponse(
      {
        success: false,
        code: "MEDIA_SESSION_UNAUTHORIZED",
        content: "A valid signed media or Content Factory session is required.",
      },
      401,
    );
  }

  if (
    videoId &&
    content === "1"
  ) {
    try {
      if (
        provider === "google"
      ) {
        const job =
          await retrieveGoogleVideoJob(
            videoId,
          );

        if (
          job.status !==
            "completed" ||
          !job.videoUri
        ) {
          return jsonResponse(
            {
              success: false,

              code:
                "MEDIA_VIDEO_NOT_READY",

              content:
                "The Google Veo video is not ready.",

              providerStatus:
                job.status,
            },
            409,
          );
        }

        const mediaResponse =
          await downloadGoogleVideo(
            job.videoUri,
          );

        const buffer =
          Buffer.from(
            await mediaResponse.arrayBuffer(),
          );

        const temporaryDirectory =
          await fs.mkdtemp(
            path.join(
              os.tmpdir(),
              "aios-media-google-",
            ),
          );

        const temporaryPath =
          path.join(
            temporaryDirectory,
            "generated-video.mp4",
          );

        try {
          await fs.writeFile(
            temporaryPath,
            buffer,
          );

          const persisted =
            await persistMediaAsset({
              ownerUserId:
                contentFactorySession?.ownerId ||
                videoMediaSession!.principal,
              localPath: temporaryPath,
              type: "video",
              projectId:
                verifiedVideoProject?.projectId ||
                `google-${videoId}`,
            });

          if (
            !persisted.success ||
            !persisted.assetId
          ) {
            return jsonResponse(
              {
                success: false,
                code: "MEDIA_ASSET_PERSISTENCE_FAILED",
                content:
                  persisted.error ||
                  "Google Veo output could not be saved to durable storage.",
              },
              502,
            );
          }

          const stored =
            await retrieveMediaAsset({
              ownerUserId:
                contentFactorySession?.ownerId ||
                videoMediaSession!.principal,
              assetId: persisted.assetId,
            });

          if (!stored.success || !stored.body) {
            try {
              await deleteMediaAsset({
                ownerUserId:
                  contentFactorySession?.ownerId ||
                  videoMediaSession!.principal,
                assetId: persisted.assetId,
              });
            } catch {
              // Best-effort cleanup after a failed verification read.
            }

            return jsonResponse(
              {
                success: false,
                code: stored.code || "MEDIA_ASSET_RETRIEVE_FAILED",
                content: stored.error || "Stored Google Veo output could not be read.",
              },
              502,
            );
          }

          return new NextResponse(
            stored.body,
            {
              status: 200,
              headers: {
                "Cache-Control": "private, no-store",
                "Content-Type": stored.contentType || "video/mp4",
                "Content-Length": String(stored.size || stored.body.byteLength),
                "Content-Disposition":
                  `inline; filename="aios-${encodeURIComponent(
                    videoId.replace(/[^a-zA-Z0-9_-]/g, "-"),
                  )}.mp4"`,
                "X-AIOS-Media-Asset-Id": persisted.assetId,
                "X-AIOS-Media-Asset-Url":
                  `/api/media?assetId=${encodeURIComponent(persisted.assetId)}`,
              },
            },
          );
        } finally {
          try {
            await fs.rm(
              temporaryDirectory,
              {
                recursive: true,
                force: true,
              },
            );
          } catch {
            // Best-effort temporary file cleanup.
          }
        }
      }

      return jsonResponse(
        {
          success: false,

          code:
            "MEDIA_PROVIDER_UNSUPPORTED",

          content:
            "Unsupported video provider.",
        },
        400,
      );
    } catch (error) {
      return jsonResponse(
        {
          success: false,

          code:
            "MEDIA_VIDEO_CONTENT_FAILED",

          content:
            error instanceof Error
              ? error.message
              : "Unable to download generated video.",

          userId:
            identity.userId,
        },
        500,
      );
    }
  }

  if (videoId) {
    try {
      if (
        provider === "google"
      ) {
        const generation =
          await getMediaGenerationJob(
            videoId,
          );

        return applyIdentityCookie(
          jsonResponse(
            {
              success:
                generation.success,

              code:
                generation.code,

              content:
                generation.error ||
                (
                  generation.providerStatus ===
                  "completed"
                    ? "Google Veo video generation completed."
                    : generation.providerStatus ===
                        "failed"
                      ? "Google Veo video generation failed."
                      : "Google Veo video generation is still in progress."
                ),

              provider:
                generation.route.provider,

              providerName:
                generation.route.provider ===
                "google-veo"
                  ? "Google Veo"
                  : generation.route.provider,

              providerJobId:
                generation.providerJobId,

              providerStatus:
                generation.providerStatus,

              providerProgress:
                generation.providerProgress,

              route:
                generation.route,

              job:
                generation.job,

              contentUrl:
                generation.providerStatus ===
                "completed"
                  ? `/api/media?videoId=${encodeURIComponent(
                      videoId,
                    )}&content=1&provider=google${
                      requestedVideoProjectId
                        ? `&projectId=${encodeURIComponent(requestedVideoProjectId)}`
                        : ""
                    }`
                  : undefined,

              identity: {
                userId:
                  identity.userId,

                isolated:
                  true,
              },
            },
            generation.success
              ? 200
              : 500,
          ),
          identity.userId,
        );
      }

      return applyIdentityCookie(
        jsonResponse(
          {
            success: false,

            code:
              "MEDIA_PROVIDER_UNSUPPORTED",

            content:
              "Unsupported video provider.",

            userId:
              identity.userId,
          },
          400,
        ),
        identity.userId,
      );
    } catch (error) {
      return applyIdentityCookie(
        jsonResponse(
          {
            success: false,

            code:
              "MEDIA_VIDEO_STATUS_FAILED",

            content:
              error instanceof Error
                ? error.message
                : "Unable to retrieve video status.",

            userId:
              identity.userId,
          },
          500,
        ),
        identity.userId,
      );
    }
  }

  const googleConfigured =
    isGoogleVideoConfigured();

  const generationRoutes =
    getMediaGenerationRoutes();

  const response =
    jsonResponse(
      {
        success: true,

        service:
          "AIOS Media Runtime API",

        status:
          "online",

        runtime:
          APP_CONFIG.runtimeId,

        runtimeStage:
          APP_CONFIG.stage,

        runtimeVersion:
          APP_CONFIG.version,

        runtimeRelease:
          APP_CONFIG.release,

        capabilities: {
          storyboard:
            true,

          openaiImage:
            Boolean(
              process.env.OPENAI_API_KEY,
            ),

          openaiVoice:
            Boolean(
              process.env.OPENAI_API_KEY,
            ),

          sceneVideo:
            Boolean(
              process.env.OPENAI_API_KEY,
            ),

          ffmpeg:
            true,

          oneClickVideo:
            true,

          directProviderVideo:
            googleConfigured,

          directProvider:
            "google-veo",

          generationRouter:
            true,

          automaticFallback:
            true,
        },

        generationRouter: {
          enabled:
            true,

          defaultVideoProvider:
            "google-veo",

          automaticFallbackProvider:
            "aios-composer",

          routes:
            generationRoutes,
        },

        directVideo: {
          provider:
            "google",

          providerName:
            "Google Veo 3.1",

          models: [
            "veo-3.1-generate-preview",
            "veo-3.1-fast-generate-preview",
            "veo-3.1-lite-generate-preview",
          ],

          createSeconds: [
            8,
          ],

          resolutions: [
            "720p",
            "1080p",
            "4k",
          ],

          aspectRatios: [
            "16:9",
            "9:16",
          ],

          nativeAudio:
            true,

          async:
            true,

          statusPolling:
            true,

          download:
            true,
        },

        composer: {
          resolutions: [
            {
              value:
                "720p",
              label:
                "720p",
            },
            {
              value:
                "1080p",
              label:
                "1080p",
            },
            {
              value:
                "4k",
              label:
                "4K",
            },
          ],

          durations:
            MEDIA_DURATION_OPTIONS,

          aspectRatios:
            MEDIA_ASPECT_RATIO_OPTIONS,
        },

        options: {
          languages:
            MEDIA_LANGUAGE_OPTIONS,

          durations:
            MEDIA_DURATION_OPTIONS,

          aspectRatios:
            MEDIA_ASPECT_RATIO_OPTIONS,

          resolutions: [
            {
              value:
                "720p",
              label:
                "720p",
            },
            {
              value:
                "1080p",
              label:
                "1080p",
            },
            {
              value:
                "4k",
              label:
                "4K",
            },
          ],

          defaults: {
            language:
              "zh-CN",

            durationSeconds:
              30,

            aspectRatio:
              "9:16",

            resolution:
              "1080p",

            width:
              1080,

            height:
              1920,
          },
        },

        pipeline: [
          "prompt",
          "normalized-options",
          "storyboard",
          "openai-image",
          "openai-tts",
          "ffmpeg-scene-video",
          "timeline",
          "ffmpeg-final-render",
        ],

        directProviderPipeline: [
          "chat-prompt",
          "media-generation-router",
          "google-veo-create",
          "async-video-operation",
          "status-polling",
          "video-content-proxy",
        ],

        fallbackPipeline: [
          "chat-prompt",
          "media-generation-router",
          "google-veo-unavailable",
          "aios-composer-fallback",
          "storyboard",
          "openai-media",
          "timeline",
          "ffmpeg-final-render",
        ],

        supportedRoutes: [
          "google-veo",
          "aios-composer",
          "openai",
        ],

        identity: {
          userId:
            identity.userId,

          isolated:
            true,

          mode:
            "anonymous-alpha",
        },

        timestamp:
          Date.now(),
      },
      200,
    );

  return applyIdentityCookie(
    response,
    identity.userId,
  );
}

export async function POST(
  request: NextRequest,
) {
  const startedAt =
    Date.now();

  const identity =
    resolveAlphaIdentity(
      request,
    );

  try {
    const contentType =
      request.headers.get(
        "content-type",
      ) || "";

    if (
      !contentType.includes(
        "application/json",
      )
    ) {
      return applyIdentityCookie(
        jsonResponse(
          {
            success: false,

            code:
              "MEDIA_INVALID_CONTENT_TYPE",

            content:
              "Content-Type must be application/json.",

            userId:
              identity.userId,
          },
          415,
        ),
        identity.userId,
      );
    }

    const body =
      (await request.json()) as
        MediaRequestBody;

    const locale =
      asString(
        request.headers.get(
          "x-aios-locale",
        ),
      ) ||
      "en";

    const operation =
      resolveOperation(body.operation);

    const mediaSession =
      await resolveMediaPrincipal(request);

    const contentFactorySession =
      readContentFactorySession(request);

    let verifiedContentFactoryProject:
      | { ownerId: string; projectId: string }
      | null = null;

    if (
      body.projectId !== undefined &&
      body.projectId !== null &&
      body.projectId !== ""
    ) {
      if (
        typeof body.projectId !== "string" ||
        !body.projectId.trim()
      ) {
        return applyIdentityCookie(
          jsonResponse(
            {
              success: false,
              code: "CONTENT_FACTORY_PROJECT_INVALID",
              content: "A valid Content Factory project ID is required.",
            },
            400,
          ),
          identity.userId,
        );
      }

      verifiedContentFactoryProject =
        await resolveVerifiedContentFactoryProject(
          request,
          body.projectId,
        );

      if (!verifiedContentFactoryProject) {
        return applyIdentityCookie(
          jsonResponse(
            {
              success: false,
              code: "CONTENT_FACTORY_PROJECT_FORBIDDEN",
              content: "The requested Content Factory project does not belong to this session.",
            },
            403,
          ),
          identity.userId,
        );
      }
    }

    const mediaOwnerId =
      verifiedContentFactoryProject?.ownerId ||
      contentFactorySession?.ownerId ||
      mediaSession.principal;

    const localAssetsRender =
      isLocalAssetsRenderRequest(body);

    if (localAssetsRender) {
      if (!verifiedContentFactoryProject) {
        return applyIdentityCookie(
          jsonResponse(
            {
              success: false,
              code: "CONTENT_FACTORY_PROJECT_FORBIDDEN",
              content:
                "Local-asset rendering requires an authenticated Content Factory project.",
            },
            403,
          ),
          identity.userId,
        );
      }

      const storageCheck =
        await verifyDurableStorageConnectivity();

      if (!storageCheck.success) {
        return applyIdentityCookie(
          jsonResponse(
            storageUnavailableResponse(
              storageCheck.reason || storageCheck.error,
            ),
            503,
          ),
          identity.userId,
        );
      }

      const localResult =
        await runWithUserContext(
          identity.userId,
          () =>
            executeLocalAssetsRender(
              body,
              mediaOwnerId,
              identity.userId,
              locale,
            ),
        );

      const localClientErrorCodes =
        new Set([
          "CONTENT_FACTORY_PROJECT_INVALID",
          "CONTENT_FACTORY_PROJECT_FORBIDDEN",
          "CONTENT_FACTORY_ASSET_FORBIDDEN",
          "MEDIA_LOCAL_ASSETS_REQUIRED",
          "MEDIA_ASSET_NOT_FOUND",
        ]);

      const localStatus =
        localResult.success
          ? 200
          : typeof localResult.code === "string" &&
            localClientErrorCodes.has(localResult.code)
            ? localResult.code === "CONTENT_FACTORY_ASSET_FORBIDDEN" ||
              localResult.code === "CONTENT_FACTORY_PROJECT_FORBIDDEN"
              ? 403
              : 400
            : 500;

      const localResponse =
        applyIdentityCookie(
          jsonResponse(
            {
              ...localResult,
              userId: identity.userId,
              identityMode: "anonymous-alpha",
              dataIsolated: true,
              locale,
              runtime: APP_CONFIG.runtimeId,
              runtimeStage: APP_CONFIG.stage,
              runtimeVersion: APP_CONFIG.version,
              runtimeRelease: APP_CONFIG.release,
              latencyMs: Date.now() - startedAt,
              timestamp: Date.now(),
            },
            localStatus,
          ),
          identity.userId,
        );

      return mediaSession.cookieValue
        ? setMediaSessionCookie(
            localResponse,
            mediaSession.cookieValue,
          )
        : localResponse;
    }

    if (
      isPaidMediaOperation(operation) &&
      body.paidConsent !== true
    ) {
      const consentResponse =
        applyIdentityCookie(
          jsonResponse(
            {
              success: false,
              code: "MEDIA_PAID_CONSENT_REQUIRED",
              content:
                locale === "zh-CN"
                  ? "此操作会生成真实媒体并渲染最终视频，可能产生由媒体服务商决定的费用。请明确确认后再继续。"
                  : locale === "ja"
                    ? "この操作は実際のメディアを生成し、最終動画をレンダリングします。メディアプロバイダーにより費用が発生する場合があります。明示的に確認してから続行してください。"
                    : "This operation generates real media and renders a final video, and configured media providers may charge for generation. Please explicitly confirm before continuing.",
              operation,
              userId: identity.userId,
              runtime: APP_CONFIG.runtimeId,
              runtimeStage: APP_CONFIG.stage,
              runtimeVersion: APP_CONFIG.version,
              runtimeRelease: APP_CONFIG.release,
              latencyMs: Date.now() - startedAt,
              timestamp: Date.now(),
            },
            403,
          ),
          identity.userId,
        );

      return mediaSession.cookieValue
        ? setMediaSessionCookie(
            consentResponse,
            mediaSession.cookieValue,
          )
        : consentResponse;
    }

    if (isPaidMediaOperation(operation)) {
      const storageCheck =
        await verifyDurableStorageConnectivity();

      if (!storageCheck.success) {
        return applyIdentityCookie(
          jsonResponse(
            storageUnavailableResponse(
              storageCheck.reason || storageCheck.error,
            ),
            503,
          ),
          identity.userId,
        );
      }
    }

    const result =
      await runWithUserContext(
        identity.userId,
        () =>
          executeMediaRequest(
            body,
            mediaOwnerId,
            identity.userId,
            locale,
          ),
      );

    const clientErrorCodes =
      new Set([
        "MEDIA_PROMPT_REQUIRED",
        "MEDIA_VIDEO_ID_REQUIRED",
        "GEMINI_API_KEY_MISSING",
        "VEO_4K_NOT_SUPPORTED_BY_MODEL",
        "MEDIA_RESOLUTION_INVALID",
        "MEDIA_PROVIDER_NOT_CONFIGURED",
        "MEDIA_PROVIDER_ROUTE_NOT_ASYNC",
        "CONTENT_FACTORY_PROJECT_INVALID",
        "CONTENT_FACTORY_PROJECT_FORBIDDEN",
      ]);

    const status =
      result.success
        ? 200
        : typeof result.code === "string" &&
          clientErrorCodes.has(
            result.code,
          )
          ? 400
          : 500;

    const response =
      applyIdentityCookie(
        jsonResponse(
          {
            ...result,

            userId:
              identity.userId,

            identityMode:
              "anonymous-alpha",

            dataIsolated:
              true,

            locale,

            runtime:
              APP_CONFIG.runtimeId,

            runtimeStage:
              APP_CONFIG.stage,

            runtimeVersion:
              APP_CONFIG.version,

            runtimeRelease:
              APP_CONFIG.release,

            latencyMs:
              Date.now() -
              startedAt,

            timestamp:
              Date.now(),
          },
          status,
        ),
        identity.userId,
      );

    return mediaSession.cookieValue
      ? setMediaSessionCookie(
          response,
          mediaSession.cookieValue,
        )
      : response;
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "AIOS Media Runtime failed.";

    console.error(
      "[AIOS Media Runtime]",
      error,
    );

    return applyIdentityCookie(
      jsonResponse(
        {
          success: false,

          code:
            "MEDIA_RUNTIME_FAILED",

          content:
            message,

          runtime:
            APP_CONFIG.runtimeId,

          runtimeStage:
            APP_CONFIG.stage,

          runtimeVersion:
            APP_CONFIG.version,

          runtimeRelease:
            APP_CONFIG.release,

          userId:
            identity.userId,

          latencyMs:
            Date.now() -
            startedAt,

          timestamp:
            Date.now(),
        },
        500,
      ),
      identity.userId,
    );
  }
}

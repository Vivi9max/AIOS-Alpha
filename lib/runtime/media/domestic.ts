import "server-only";

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

import ffmpegPath from "ffmpeg-static";

import type {
  MediaAsset,
  MediaCapabilityContext,
  Storyboard,
} from "./types";

export interface DomesticMediaGenerationOptions {
  imageModel?: string;
  speechModel?: string;
  voice?: string;
  outputDirectory?: string;
  frameRate?: number;
  width?: number;
  height?: number;
  requestTimeoutMs?: number;
  ffmpegTimeoutMs?: number;
}

export interface DomesticMediaGenerationResult {
  success: boolean;
  provider: "domestic";
  code: string;
  assets: MediaAsset[];
  imageAssets: MediaAsset[];
  voiceAssets: MediaAsset[];
  videoAssets: MediaAsset[];
  errors: string[];
  warnings: string[];
  createdAt: number;
  completedAt?: number;
}

interface GeneratedSceneAsset {
  sceneId: string;
  asset: MediaAsset;
}

interface DashScopeImageResponse {
  output?: {
    choices?: Array<{
      message?: {
        content?: Array<{
          image?: string;
          text?: string;
        }>;
      };
    }>;
    results?: Array<{
      url?: string;
    }>;
  };
  code?: string;
  message?: string;
}

interface DashScopeVoiceResponse {
  output?: {
    audio?: {
      url?: string;
    };
  };
  code?: string;
  message?: string;
}

const DEFAULT_IMAGE_MODEL = "wan2.6-t2i";
const DEFAULT_SPEECH_MODEL = "cosyvoice-v3-flash";
const DEFAULT_VOICE = "longanyang";

const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
const DEFAULT_FFMPEG_TIMEOUT_MS = 120_000;

function normalizeText(value: string | undefined): string {
  return value?.replace(/\s+/g, " ").trim() || "";
}

function safeNumber(
  value: number | undefined,
  fallback: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0
  ) {
    return fallback;
  }

  return value;
}

function safeFileSegment(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80) || "media";
}

function getDashScopeConfiguration(): {
  apiKey: string;
  workspaceId: string;
  baseUrl: string;
} {
  const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
  const workspaceId =
    process.env.DASHSCOPE_WORKSPACE_ID?.trim();

  if (!apiKey) {
    throw new Error("DASHSCOPE_API_KEY is not configured.");
  }

  if (!workspaceId) {
    throw new Error("DASHSCOPE_WORKSPACE_ID is not configured.");
  }

  if (!/^[a-zA-Z0-9_-]+$/.test(workspaceId)) {
    throw new Error("DASHSCOPE_WORKSPACE_ID has an invalid format.");
  }

  return {
    apiKey,
    workspaceId,
    baseUrl:
      `https://${workspaceId}.cn-beijing.maas.aliyuncs.com`,
  };
}

function resolveOutputDirectory(
  requested?: string,
): string {
  const configured = normalizeText(requested);

  if (configured) {
    return configured;
  }

  return path.join(os.tmpdir(), "aios-media");
}

function resolveImageDimensions(
  aspectRatio?: string,
  options: DomesticMediaGenerationOptions = {},
): {
  apiSize: string;
  width: number;
  height: number;
} {
  const ratio = normalizeText(aspectRatio);

  if (ratio === "16:9") {
    return {
      apiSize: "1696*960",
      width: safeNumber(options.width, 1920),
      height: safeNumber(options.height, 1080),
    };
  }

  if (ratio === "1:1") {
    return {
      apiSize: "1280*1280",
      width: safeNumber(options.width, 1080),
      height: safeNumber(options.height, 1080),
    };
  }

  return {
    apiSize: "960*1696",
    width: safeNumber(options.width, 1080),
    height: safeNumber(options.height, 1920),
  };
}

function resolveRequestTimeout(
  options: DomesticMediaGenerationOptions,
): number {
  return Math.max(
    10_000,
    Math.min(
      300_000,
      safeNumber(
        options.requestTimeoutMs,
        DEFAULT_REQUEST_TIMEOUT_MS,
      ),
    ),
  );
}

async function requestJson<T>(
  url: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });

  const raw = await response.text();

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `DashScope returned an invalid JSON response (HTTP ${response.status}).`,
    );
  }

  if (!response.ok) {
    const payload = parsed as {
      code?: string;
      message?: string;
    };

    const code = normalizeText(payload.code);
    const message = normalizeText(payload.message);

    throw new Error(
      [
        `DashScope request failed (HTTP ${response.status}).`,
        code ? `Code: ${code}.` : "",
        message ? `Message: ${message}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  const payload = parsed as {
    code?: string;
    message?: string;
  };

  if (payload.code) {
    throw new Error(
      `DashScope returned an error: ${normalizeText(payload.code)} ${normalizeText(payload.message)}`
        .trim(),
    );
  }

  return parsed as T;
}

function extractImageUrl(
  response: DashScopeImageResponse,
): string {
  const choices = response.output?.choices || [];

  for (const choice of choices) {
    const content = choice.message?.content || [];

    for (const item of content) {
      if (typeof item.image === "string" && item.image) {
        return item.image;
      }
    }
  }

  const resultUrl = response.output?.results?.find(
    (item) => typeof item.url === "string" && item.url,
  )?.url;

  if (resultUrl) {
    return resultUrl;
  }

  throw new Error(
    "DashScope image response did not contain an image URL.",
  );
}

function extractAudioUrl(
  response: DashScopeVoiceResponse,
): string {
  const url = response.output?.audio?.url;

  if (typeof url !== "string" || !url.trim()) {
    throw new Error(
      "DashScope voice response did not contain an audio URL.",
    );
  }

  return url;
}

function validateDownloadUrl(value: string): URL {
  let parsed: URL;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Provider returned an invalid asset URL.");
  }

  if (
    parsed.protocol !== "https:" &&
    parsed.protocol !== "http:"
  ) {
    throw new Error("Provider returned an unsupported asset URL.");
  }

  return parsed;
}

async function downloadProviderAsset(
  url: string,
  destination: string,
  timeoutMs: number,
): Promise<number> {
  validateDownloadUrl(url);

  const response = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
    redirect: "follow",
  });

  if (!response.ok) {
    throw new Error(
      `Provider asset download failed (HTTP ${response.status}).`,
    );
  }

  const contentLength = Number(
    response.headers.get("content-length") || 0,
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_DOWNLOAD_BYTES
  ) {
    throw new Error("Provider asset exceeds the download size limit.");
  }

  const data = Buffer.from(await response.arrayBuffer());

  if (data.byteLength === 0) {
    throw new Error("Provider returned an empty asset.");
  }

  if (data.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("Provider asset exceeds the download size limit.");
  }

  await fs.writeFile(destination, data);

  return data.byteLength;
}

function createImageAsset(
  sceneId: string,
  sceneIndex: number,
  filePath: string,
  fileSizeBytes: number,
  prompt: string,
  createdAt: number,
): MediaAsset {
  return {
    id: `domestic-image-${sceneId}-${createdAt}`,
    type: "image",
    status: "ready",
    provider: "external",
    mimeType: "image/png",
    storageKey: filePath,
    title: `AIOS Scene ${sceneIndex} Image`,
    description: "Generated by Alibaba Cloud DashScope Wan.",
    fileSizeBytes,
    metadata: {
      sceneId,
      sceneIndex,
      generated: true,
      provider: "domestic",
      providerName: "dashscope",
      model: DEFAULT_IMAGE_MODEL,
      prompt,
    },
    createdAt,
    updatedAt: Date.now(),
  };
}

function createVoiceAsset(
  sceneId: string,
  sceneIndex: number,
  filePath: string,
  fileSizeBytes: number,
  text: string,
  createdAt: number,
): MediaAsset {
  const estimatedDuration = Math.max(
    0.8,
    Number((text.length / 4).toFixed(2)),
  );

  return {
    id: `domestic-voice-${sceneId}-${createdAt}`,
    type: "voice",
    status: "ready",
    provider: "external",
    mimeType: "audio/mpeg",
    storageKey: filePath,
    title: `AIOS Scene ${sceneIndex} Voice`,
    description: "Generated by Alibaba Cloud CosyVoice.",
    durationSeconds: estimatedDuration,
    fileSizeBytes,
    metadata: {
      sceneId,
      sceneIndex,
      generated: true,
      provider: "domestic",
      providerName: "dashscope",
      model: DEFAULT_SPEECH_MODEL,
      text,
    },
    createdAt,
    updatedAt: Date.now(),
  };
}

function createVideoAsset(
  sceneId: string,
  sceneIndex: number,
  filePath: string,
  fileSizeBytes: number,
  durationSeconds: number,
  width: number,
  height: number,
  createdAt: number,
): MediaAsset {
  return {
    id: `domestic-scene-video-${sceneId}-${createdAt}`,
    type: "video",
    status: "ready",
    provider: "aios",
    mimeType: "video/mp4",
    storageKey: filePath,
    title: `AIOS Scene ${sceneIndex} Video`,
    description: "FFmpeg scene video composed from a generated image.",
    durationSeconds,
    width,
    height,
    fileSizeBytes,
    metadata: {
      sceneId,
      sceneIndex,
      generated: true,
      sourceProvider: "domestic",
      imageProvider: "dashscope",
      compositionProvider: "ffmpeg",
    },
    createdAt,
    updatedAt: Date.now(),
  };
}

async function generateSceneImage(
  storyboard: Storyboard,
  scene: Storyboard["scenes"][number],
  options: DomesticMediaGenerationOptions,
  outputDirectory: string,
  context?: MediaCapabilityContext,
): Promise<GeneratedSceneAsset> {
  const config = getDashScopeConfiguration();

  const prompt = normalizeText(
    scene.imagePrompt ||
      scene.visualPrompt ||
      scene.description,
  );

  if (!prompt) {
    throw new Error(
      `Scene ${scene.index} does not contain an image prompt.`,
    );
  }

  const dimensions = resolveImageDimensions(
    storyboard.aspectRatio,
    options,
  );

  const response = await requestJson<DashScopeImageResponse>(
    `${config.baseUrl}/api/v1/services/aigc/multimodal-generation/generation`,
    config.apiKey,
    {
      model: options.imageModel || DEFAULT_IMAGE_MODEL,
      input: {
        messages: [
          {
            role: "user",
            content: [
              {
                text: prompt,
              },
            ],
          },
        ],
      },
      parameters: {
        n: 1,
        size: dimensions.apiSize,
        prompt_extend: true,
        watermark: false,
      },
    },
    resolveRequestTimeout(options),
  );

  const imageUrl = extractImageUrl(response);
  const createdAt = Date.now();

  const filePath = path.join(
    outputDirectory,
    `${safeFileSegment(context?.projectId || "media")}-${safeFileSegment(scene.id)}-image.png`,
  );

  const fileSizeBytes = await downloadProviderAsset(
    imageUrl,
    filePath,
    resolveRequestTimeout(options),
  );

  return {
    sceneId: scene.id,
    asset: createImageAsset(
      scene.id,
      scene.index,
      filePath,
      fileSizeBytes,
      prompt,
      createdAt,
    ),
  };
}

async function generateSceneVoice(
  scene: Storyboard["scenes"][number],
  options: DomesticMediaGenerationOptions,
  outputDirectory: string,
  context?: MediaCapabilityContext,
): Promise<GeneratedSceneAsset | undefined> {
  const text = normalizeText(scene.narration);

  if (!text) {
    return undefined;
  }

  const config = getDashScopeConfiguration();

  const response = await requestJson<DashScopeVoiceResponse>(
    `${config.baseUrl}/api/v1/services/audio/tts/SpeechSynthesizer`,
    config.apiKey,
    {
      model: options.speechModel || DEFAULT_SPEECH_MODEL,
      input: {
        text,
        voice: options.voice || DEFAULT_VOICE,
        format: "mp3",
      },
    },
    resolveRequestTimeout(options),
  );

  const audioUrl = extractAudioUrl(response);
  const createdAt = Date.now();

  const filePath = path.join(
    outputDirectory,
    `${safeFileSegment(context?.projectId || "media")}-${safeFileSegment(scene.id)}-voice.mp3`,
  );

  const fileSizeBytes = await downloadProviderAsset(
    audioUrl,
    filePath,
    resolveRequestTimeout(options),
  );

  return {
    sceneId: scene.id,
    asset: createVoiceAsset(
      scene.id,
      scene.index,
      filePath,
      fileSizeBytes,
      text,
      createdAt,
    ),
  };
}

function runProcess(
  executable: string,
  args: string[],
  timeoutMs: number,
): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      callback();
    };

    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });

    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });

    child.on("error", (error) => {
      finish(() => reject(error));
    });

    child.on("close", (code) => {
      finish(() =>
        resolve({
          code: typeof code === "number" ? code : -1,
          stdout,
          stderr,
        }),
      );
    });

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore process termination errors.
      }

      finish(() =>
        reject(
          new Error(
            `FFmpeg scene generation timed out after ${timeoutMs}ms.`,
          ),
        ),
      );
    }, timeoutMs);
  });
}

async function createSceneVideo(
  imageAsset: MediaAsset,
  scene: Storyboard["scenes"][number],
  outputDirectory: string,
  options: DomesticMediaGenerationOptions,
  context?: MediaCapabilityContext,
): Promise<MediaAsset> {
  const executable = ffmpegPath;

  if (typeof executable !== "string" || !executable) {
    throw new Error("FFmpeg binary is not available.");
  }

  const input = imageAsset.storageKey;

  if (!input) {
    throw new Error(
      `Generated image ${imageAsset.id} has no local storage path.`,
    );
  }

  const dimensions = resolveImageDimensions(
    context?.project?.storyboard?.aspectRatio,
    options,
  );

  const width = Math.max(
    2,
    Math.round(safeNumber(options.width, dimensions.width)),
  );

  const height = Math.max(
    2,
    Math.round(safeNumber(options.height, dimensions.height)),
  );

  const frameRate = Math.max(
    1,
    Math.round(safeNumber(options.frameRate, 30)),
  );

  const duration = Math.max(
    0.5,
    safeNumber(scene.durationSeconds, 3),
  );

  const outputPath = path.join(
    outputDirectory,
    `${safeFileSegment(context?.projectId || "media")}-${safeFileSegment(scene.id)}-video.mp4`,
  );

  const args = [
    "-y",
    "-loop",
    "1",
    "-i",
    input,
    "-t",
    String(duration),
    "-vf",
    [
      `scale=${width}:${height}:force_original_aspect_ratio=increase`,
      `crop=${width}:${height}`,
      "setsar=1",
      `fps=${frameRate}`,
      "format=yuv420p",
    ].join(","),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    outputPath,
  ];

  const execution = await runProcess(
    executable,
    args,
    Math.max(
      10_000,
      safeNumber(
        options.ffmpegTimeoutMs,
        DEFAULT_FFMPEG_TIMEOUT_MS,
      ),
    ),
  );

  if (execution.code !== 0) {
    throw new Error(
      execution.stderr ||
        `FFmpeg scene generation failed with code ${execution.code}.`,
    );
  }

  const stats = await fs.stat(outputPath);

  if (!stats.isFile() || stats.size <= 0) {
    throw new Error("FFmpeg did not produce a valid scene video.");
  }

  return createVideoAsset(
    scene.id,
    scene.index,
    outputPath,
    stats.size,
    duration,
    width,
    height,
    Date.now(),
  );
}

export async function generateDomesticMedia(
  storyboard: Storyboard,
  options: DomesticMediaGenerationOptions = {},
  context?: MediaCapabilityContext,
): Promise<DomesticMediaGenerationResult> {
  const createdAt = Date.now();

  const errors: string[] = [];
  const warnings: string[] = [];

  const imageAssets: MediaAsset[] = [];
  const voiceAssets: MediaAsset[] = [];
  const videoAssets: MediaAsset[] = [];

  try {
    getDashScopeConfiguration();
  } catch (error) {
    return {
      success: false,
      provider: "domestic",
      code: "DASHSCOPE_CONFIGURATION_MISSING",
      assets: [],
      imageAssets: [],
      voiceAssets: [],
      videoAssets: [],
      errors: [
        error instanceof Error ? error.message : String(error),
      ],
      warnings: [],
      createdAt,
    };
  }

  if (!storyboard.scenes.length) {
    return {
      success: false,
      provider: "domestic",
      code: "DOMESTIC_STORYBOARD_EMPTY",
      assets: [],
      imageAssets: [],
      voiceAssets: [],
      videoAssets: [],
      errors: ["Storyboard does not contain any scenes."],
      warnings: [],
      createdAt,
    };
  }

  const outputDirectory = resolveOutputDirectory(
    options.outputDirectory,
  );

  try {
    await fs.mkdir(outputDirectory, {
      recursive: true,
    });
  } catch (error) {
    return {
      success: false,
      provider: "domestic",
      code: "DOMESTIC_OUTPUT_DIRECTORY_FAILED",
      assets: [],
      imageAssets: [],
      voiceAssets: [],
      videoAssets: [],
      errors: [
        error instanceof Error ? error.message : String(error),
      ],
      warnings: [],
      createdAt,
    };
  }

  /*
   * Sequential execution is intentional.
   *
   * It keeps provider concurrency and cost predictable.
   * No OpenAI fallback is performed when a domestic request fails.
   */

  for (const scene of storyboard.scenes) {
    let imageAsset: MediaAsset | undefined;

    try {
      const image = await generateSceneImage(
        storyboard,
        scene,
        options,
        outputDirectory,
        context,
      );

      imageAsset = image.asset;
      imageAssets.push(image.asset);
    } catch (error) {
      errors.push(
        `Scene ${scene.index} image generation failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (imageAsset) {
      try {
        const video = await createSceneVideo(
          imageAsset,
          scene,
          outputDirectory,
          options,
          context,
        );

        videoAssets.push(video);
      } catch (error) {
        errors.push(
          `Scene ${scene.index} FFmpeg composition failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    try {
      const voice = await generateSceneVoice(
        scene,
        options,
        outputDirectory,
        context,
      );

      if (voice) {
        voiceAssets.push(voice.asset);
      }
    } catch (error) {
      errors.push(
        `Scene ${scene.index} voice generation failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  if (imageAssets.length !== storyboard.scenes.length) {
    warnings.push(
      "Not every storyboard scene has a generated image.",
    );
  }

  if (videoAssets.length !== storyboard.scenes.length) {
    warnings.push(
      "Not every storyboard scene has a generated FFmpeg video.",
    );
  }

  const narratedSceneCount = storyboard.scenes.filter(
    (scene) => normalizeText(scene.narration).length > 0,
  ).length;

  if (voiceAssets.length !== narratedSceneCount) {
    warnings.push(
      "Not every narrated scene has a generated voice asset.",
    );
  }

  const completedAt = Date.now();

  const success =
    errors.length === 0 &&
    imageAssets.length === storyboard.scenes.length &&
    videoAssets.length === storyboard.scenes.length &&
    voiceAssets.length === narratedSceneCount;

  return {
    success,
    provider: "domestic",
    code: success
      ? "DOMESTIC_MEDIA_GENERATION_COMPLETED"
      : "DOMESTIC_MEDIA_GENERATION_PARTIAL",
    assets: [
      ...imageAssets,
      ...voiceAssets,
      ...videoAssets,
    ],
    imageAssets,
    voiceAssets,
    videoAssets,
    errors,
    warnings,
    createdAt,
    completedAt,
  };
}

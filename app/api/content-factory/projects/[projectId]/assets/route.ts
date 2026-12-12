import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  assertSameOrigin,
  readContentFactorySession,
} from "@/lib/content-factory/auth";

import {
  listOwnerProjects,
} from "@/lib/content-factory/store";

import {
  createProjectAsset,
  deleteProjectAsset,
  listProjectAssets,
} from "@/lib/content-factory/assets";

import {
  cancelPendingMediaUpload,
  completePresignedMediaUpload,
  createPresignedMediaUpload,
  deleteMediaAsset,
} from "@/lib/runtime/media/durable-storage";

import type {
  ContentFactoryAssetKind,
} from "@/lib/content-factory/assets";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ASSET_BYTES = 250 * 1024 * 1024;

type AllowedUpload = {
  kind: "image" | "video" | "voice";
  mimeType: string;
  extensions: string[];
};

const ALLOWED_UPLOADS: Record<string, AllowedUpload> = {
  "image/jpeg": {
    kind: "image",
    mimeType: "image/jpeg",
    extensions: ["jpg", "jpeg"],
  },
  "image/png": {
    kind: "image",
    mimeType: "image/png",
    extensions: ["png"],
  },
  "image/webp": {
    kind: "image",
    mimeType: "image/webp",
    extensions: ["webp"],
  },
  "video/mp4": {
    kind: "video",
    mimeType: "video/mp4",
    extensions: ["mp4"],
  },
  "audio/mpeg": {
    kind: "voice",
    mimeType: "audio/mpeg",
    extensions: ["mp3"],
  },
  "audio/wav": {
    kind: "voice",
    mimeType: "audio/wav",
    extensions: ["wav"],
  },
  "audio/mp4": {
    kind: "voice",
    mimeType: "audio/mp4",
    extensions: ["m4a"],
  },
  "audio/aac": {
    kind: "voice",
    mimeType: "audio/aac",
    extensions: ["aac"],
  },
};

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

async function resolveProjectId(
  context: {
    params: Promise<{ projectId: string }>;
  },
): Promise<string> {
  const params = await context.params;
  return params.projectId;
}

async function assertOwnedProject(
  ownerId: string,
  projectId: string,
): Promise<boolean> {
  const projects = await listOwnerProjects(ownerId);
  return projects.some((project) => project.id === projectId);
}

function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot < 0) return "";
  return fileName.slice(lastDot + 1).toLowerCase();
}

function validateUploadInput(
  body: Record<string, unknown>,
): {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: ContentFactoryAssetKind;
} | null {
  if (
    typeof body.fileName !== "string" ||
    typeof body.mimeType !== "string" ||
    typeof body.sizeBytes !== "number"
  ) {
    return null;
  }

  const fileName = body.fileName
    .replace(/[\/\\\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 180);

  const mimeType = body.mimeType
    .split(";")[0]
    .trim()
    .toLowerCase();

  const allowed = ALLOWED_UPLOADS[mimeType];

  if (
    !fileName ||
    !allowed ||
    !Number.isSafeInteger(body.sizeBytes) ||
    body.sizeBytes <= 0 ||
    body.sizeBytes > MAX_ASSET_BYTES ||
    !allowed.extensions.includes(getFileExtension(fileName))
  ) {
    return null;
  }

  let kind: ContentFactoryAssetKind = allowed.kind;

  if (allowed.kind === "voice") {
    if (
      body.kind !== undefined &&
      body.kind !== "voice" &&
      body.kind !== "music"
    ) {
      return null;
    }

    kind =
      body.kind === "music"
        ? "music"
        : "voice";
  } else if (
    body.kind !== undefined &&
    body.kind !== allowed.kind
  ) {
    return null;
  }

  return {
    fileName,
    mimeType: allowed.mimeType,
    sizeBytes: body.sizeBytes,
    kind,
  };
}

function storageError(error: unknown) {
  const message =
    error instanceof Error ? error.message : "";

  if (
    message.includes("CONTENT_FACTORY_PROJECT_NOT_FOUND")
  ) {
    return json(
      {
        success: false,
        code: "PROJECT_NOT_FOUND",
        error: "项目不存在或无权访问。",
      },
      404,
    );
  }

  if (
    message.includes("CONTENT_FACTORY_REQUIRES_REDIS")
  ) {
    return json(
      {
        success: false,
        code: "REDIS_REQUIRED",
        error: "项目素材存储暂不可用，请检查 Redis 配置。",
      },
      503,
    );
  }

  if (
    message.includes("Durable media storage is not configured")
  ) {
    return json(
      {
        success: false,
        code: "R2_NOT_CONFIGURED",
        error: "媒体存储服务尚未配置。",
      },
      503,
    );
  }

  if (
    message.includes("INVALID_MEDIA_UPLOAD_REQUEST") ||
    message.includes("INVALID_MEDIA_UPLOAD_REFERENCE")
  ) {
    return json(
      {
        success: false,
        code: "INVALID_UPLOAD",
        error: "上传参数无效。",
      },
      400,
    );
  }

  if (
    message.includes("MEDIA_UPLOAD_NOT_FOUND_OR_EXPIRED")
  ) {
    return json(
      {
        success: false,
        code: "UPLOAD_EXPIRED",
        error: "上传凭证不存在或已过期，请重新上传。",
      },
      410,
    );
  }

  if (
    message.includes("MEDIA_UPLOAD_SIZE_MISMATCH") ||
    message.includes("MEDIA_UPLOAD_MIME_TYPE_MISMATCH")
  ) {
    return json(
      {
        success: false,
        code: "UPLOAD_VERIFICATION_FAILED",
        error: "上传文件校验失败，请重新上传。",
      },
      422,
    );
  }

  if (
    message.includes("CONTENT_FACTORY_ASSET_LIMIT_REACHED")
  ) {
    return json(
      {
        success: false,
        code: "ASSET_LIMIT_REACHED",
        error: "项目素材数量已达到上限。",
      },
      409,
    );
  }

  return json(
    {
      success: false,
      code: "CONTENT_FACTORY_ASSET_ERROR",
      error: "素材操作失败，请稍后重试。",
    },
    500,
  );
}

export async function GET(
  request: NextRequest,
  context: {
    params: Promise<{ projectId: string }>;
  },
) {
  const session = readContentFactorySession(request);

  if (!session) {
    return json(
      {
        success: false,
        code: "SESSION_REQUIRED",
        error: "请先创建或打开一个项目。",
      },
      401,
    );
  }

  const projectId = await resolveProjectId(context);

  try {
    const assets = await listProjectAssets(
      session.ownerId,
      projectId,
    );

    return json({
      success: true,
      assets,
    });
  } catch (error) {
    return storageError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: {
    params: Promise<{ projectId: string }>;
  },
) {
  if (!assertSameOrigin(request)) {
    return json(
      {
        success: false,
        code: "INVALID_ORIGIN",
        error: "Invalid request origin.",
      },
      403,
    );
  }

  const session = readContentFactorySession(request);

  if (!session) {
    return json(
      {
        success: false,
        code: "SESSION_REQUIRED",
        error: "Customer session required.",
      },
      401,
    );
  }

  const projectId = await resolveProjectId(context);

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return json(
      {
        success: false,
        code: "INVALID_JSON",
        error: "Invalid JSON body.",
      },
      400,
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return json(
      {
        success: false,
        code: "INVALID_REQUEST",
        error: "Invalid request body.",
      },
      400,
    );
  }

  const data = body as Record<string, unknown>;

  try {
    if (
      !(await assertOwnedProject(
        session.ownerId,
        projectId,
      ))
    ) {
      return json(
        {
          success: false,
          code: "PROJECT_NOT_FOUND",
          error: "项目不存在或无权访问。",
        },
        404,
      );
    }

    if (data.action === "prepare") {
      const input = validateUploadInput(data);

      if (!input) {
        return json(
          {
            success: false,
            code: "INVALID_UPLOAD",
            error: "文件类型、扩展名或文件大小不符合要求。",
          },
          400,
        );
      }

      const upload = await createPresignedMediaUpload({
        ownerUserId: session.ownerId,
        projectId,
        type: input.kind,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
      });

      return json({
        success: true,
        upload: {
          assetId: upload.assetId,
          uploadUrl: upload.uploadUrl,
          headers: upload.headers,
          expiresAt: upload.expiresAt,
        },
      });
    }

    if (data.action === "complete") {
      if (
        typeof data.assetId !== "string" ||
        !/^[a-f0-9]{32}$/.test(data.assetId) ||
        typeof data.fileName !== "string"
      ) {
        return json(
          {
            success: false,
            code: "INVALID_UPLOAD_REFERENCE",
            error: "上传凭证或文件名无效。",
          },
          400,
        );
      }

      const fileName = data.fileName
        .replace(/[\/\\\u0000-\u001f]/g, "_")
        .trim()
        .slice(0, 180);

      if (!fileName) {
        return json(
          {
            success: false,
            code: "INVALID_UPLOAD_REFERENCE",
            error: "文件名无效。",
          },
          400,
        );
      }

      let mediaRecord;

      try {
        mediaRecord = await completePresignedMediaUpload({
          ownerUserId: session.ownerId,
          projectId,
          assetId: data.assetId,
        });
      } catch (error) {
        await cancelPendingMediaUpload({
          ownerUserId: session.ownerId,
          projectId,
          assetId: data.assetId,
        }).catch(() => false);

        throw error;
      }

      try {
        const asset = await createProjectAsset(
          session.ownerId,
          projectId,
          {
            mediaAssetId: mediaRecord.id,
            kind: mediaRecord.type as ContentFactoryAssetKind,
            fileName,
            mimeType: mediaRecord.mimeType,
            sizeBytes: mediaRecord.sizeBytes,
          },
        );

        return json(
          {
            success: true,
            asset,
          },
          201,
        );
      } catch (error) {
        await deleteMediaAsset({
          ownerUserId: session.ownerId,
          assetId: mediaRecord.id,
        });

        throw error;
      }
    }

    return json(
      {
        success: false,
        code: "UNSUPPORTED_ACTION",
        error: "Unsupported asset action.",
      },
      400,
    );
  } catch (error) {
    return storageError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: {
    params: Promise<{ projectId: string }>;
  },
) {
  if (!assertSameOrigin(request)) {
    return json(
      {
        success: false,
        code: "INVALID_ORIGIN",
        error: "Invalid request origin.",
      },
      403,
    );
  }

  const session = readContentFactorySession(request);

  if (!session) {
    return json(
      {
        success: false,
        code: "SESSION_REQUIRED",
        error: "Customer session required.",
      },
      401,
    );
  }

  const projectId = await resolveProjectId(context);
  const assetId =
    request.nextUrl.searchParams.get("assetId") ?? "";

  if (!/^cfa_[a-f0-9-]{36}$/.test(assetId)) {
    return json(
      {
        success: false,
        code: "INVALID_ASSET_ID",
        error: "Invalid asset ID.",
      },
      400,
    );
  }

  try {
    const assets = await listProjectAssets(
      session.ownerId,
      projectId,
    );

    const asset = assets.find(
      (item) => item.id === assetId,
    );

    if (!asset) {
      return json(
        {
          success: false,
          code: "ASSET_NOT_FOUND",
          error: "素材不存在或无权删除。",
        },
        404,
      );
    }

    const deletedMedia = await deleteMediaAsset({
      ownerUserId: session.ownerId,
      assetId: asset.mediaAssetId,
    });

    if (
      !deletedMedia.success &&
      deletedMedia.code !== "MEDIA_ASSET_NOT_FOUND"
    ) {
      return json(
        {
          success: false,
          code: deletedMedia.code || "MEDIA_DELETE_FAILED",
          error: "媒体文件删除失败，素材记录已保留。",
        },
        502,
      );
    }

    const deletedAsset = await deleteProjectAsset(
      session.ownerId,
      projectId,
      assetId,
    );

    if (!deletedAsset) {
      return json(
        {
          success: false,
          code: "ASSET_INDEX_DELETE_FAILED",
          error: "媒体文件已删除，但素材索引清理失败，请重试。",
        },
        500,
      );
    }

    return json({
      success: true,
      deleted: true,
      assetId,
    });
  } catch (error) {
    return storageError(error);
  }
}

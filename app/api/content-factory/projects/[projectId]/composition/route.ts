import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  assertSameOrigin,
  readContentFactorySession,
} from "@/lib/content-factory/auth";

import {
  getOwnerComposition,
  saveOwnerComposition,
} from "@/lib/content-factory/composition";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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

function handleError(error: unknown) {
  const message =
    error instanceof Error ? error.message : "";

  if (message.includes("CONTENT_FACTORY_PROJECT_NOT_FOUND")) {
    return json({
      success: false,
      code: "PROJECT_NOT_FOUND",
      error: "项目不存在或无权访问。",
    }, 404);
  }

  if (message === "INVALID_COMPOSITION_REVISION") {
    return json({
      success: false,
      code: "INVALID_COMPOSITION_REVISION",
      error: "expectedRevision 必须是小于 Number.MAX_SAFE_INTEGER 的非负安全整数。",
    }, 400);
  }

  if (message === "INVALID_COMPOSITION_CONFIG") {
    return json({
      success: false,
      code: "INVALID_COMPOSITION_CONFIG",
      error: "Composition 数据格式无效或超出限制。",
    }, 400);
  }

  if (
    message === "COMPOSITION_SCENE_ASSET_INVALID" ||
    message === "COMPOSITION_AUDIO_ASSET_INVALID"
  ) {
    return json({
      success: false,
      code: "COMPOSITION_ASSET_INVALID",
      error: "场景或音频引用了不存在、不属于当前项目或类型不匹配的素材。",
    }, 422);
  }

  if (message === "COMPOSITION_REVISION_CONFLICT") {
    return json({
      success: false,
      code: "COMPOSITION_REVISION_CONFLICT",
      error: "Composition 已被其他请求更新，请重新读取后再保存。",
    }, 409);
  }

  if (
    message.includes("COMPOSITION_RECORD_CORRUPTED") ||
    message.includes("STORAGE_REVISION_RECORD_CORRUPTED")
  ) {
    return json({
      success: false,
      code: "COMPOSITION_RECORD_CORRUPTED",
      error: "已保存的 Composition 数据损坏，系统拒绝覆盖。",
    }, 500);
  }

  if (message === "COMPOSITION_OWNERSHIP_MISMATCH") {
    return json({
      success: false,
      code: "COMPOSITION_OWNERSHIP_MISMATCH",
      error: "Composition 所有权校验失败。",
    }, 404);
  }

  if (
    message === "COMPOSITION_PERSISTENCE_VERIFICATION_FAILED"
  ) {
    return json({
      success: false,
      code: "COMPOSITION_PERSISTENCE_VERIFICATION_FAILED",
      error: "保存后完整性校验失败。",
    }, 503);
  }

  if (message.includes("CONTENT_FACTORY_REQUIRES_REDIS")) {
    return json({
      success: false,
      code: "REDIS_REQUIRED",
      error: "Composition 存储服务暂不可用。",
    }, 503);
  }

  return json({
    success: false,
    code: "COMPOSITION_STORAGE_ERROR",
    error: "Composition 操作失败，请稍后重试。",
  }, 500);
}

export async function GET(
  request: NextRequest,
  context: {
    params: Promise<{ projectId: string }>;
  },
) {
  const session = readContentFactorySession(request);

  if (!session) {
    return json({
      success: false,
      code: "SESSION_REQUIRED",
      error: "Customer session required.",
    }, 401);
  }

  const projectId = await resolveProjectId(context);

  try {
    const composition = await getOwnerComposition(
      session.ownerId,
      projectId,
    );

    return json({
      success: true,
      composition,
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function PUT(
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

  const projectId = await resolveProjectId(context);

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return json({
      success: false,
      code: "INVALID_JSON",
      error: "Invalid JSON body.",
    }, 400);
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return json({
      success: false,
      code: "INVALID_COMPOSITION_PAYLOAD",
      error: "请求体必须是包含 expectedRevision 和 config 的对象。",
    }, 400);
  }

  const payload = body as {
    expectedRevision?: unknown;
    config?: unknown;
  };

  if (
    !Number.isSafeInteger(payload.expectedRevision) ||
    typeof payload.expectedRevision !== "number" ||
    payload.expectedRevision < 0 ||
    payload.expectedRevision >= Number.MAX_SAFE_INTEGER
  ) {
    return json({
      success: false,
      code: "INVALID_COMPOSITION_REVISION",
      error: "expectedRevision 必须是小于 Number.MAX_SAFE_INTEGER 的非负安全整数。",
    }, 400);
  }

  if (!Object.prototype.hasOwnProperty.call(payload, "config")) {
    return json({
      success: false,
      code: "INVALID_COMPOSITION_PAYLOAD",
      error: "请求体缺少 config。",
    }, 400);
  }

  try {
    const composition = await saveOwnerComposition(
      session.ownerId,
      projectId,
      payload.expectedRevision,
      payload.config,
    );

    return json({
      success: true,
      composition,
    });
  } catch (error) {
    return handleError(error);
  }
}

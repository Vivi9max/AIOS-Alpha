import "server-only";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  generateSpaceMakeoverLearningCandidates,
  getSpaceMakeoverLearningState,
} from "@/lib/commercial/space-makeover-learning";

import {
  getSpaceMakeoverFollowupOperationsInsights,
} from "@/lib/commercial/space-makeover-followup-insights";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function respond(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function authorize(request: NextRequest) {
  if (!isFounderConfigured()) {
    return respond(
      {
        success: false,
        code: "FOUNDER_ACCESS_NOT_CONFIGURED",
      },
      503,
    );
  }

  if (!isFounderRequest(request)) {
    return respond(
      {
        success: false,
        code: "FOUNDER_AUTH_REQUIRED",
      },
      401,
    );
  }

  return null;
}

function mapError(error: unknown) {
  const code =
    error instanceof Error
      ? error.message
      : "SPACE_MAKEOVER_LEARNING_FAILED";

  if (
    code === "SPACE_MAKEOVER_LEARNING_REDIS_REQUIRED" ||
    code === "SPACE_MAKEOVER_LEARNING_REDIS_UNAVAILABLE"
  ) {
    return respond(
      {
        success: false,
        code,
        message:
          "Redis durable storage is required. No learning data was written.",
      },
      503,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_CONCURRENT_UPDATE" ||
    code === "SPACE_MAKEOVER_LEARNING_CANDIDATE_LIMIT" ||
    code === "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_LIMIT"
  ) {
    return respond(
      {
        success: false,
        code,
        message:
          "The learning state changed or reached its safe storage limit. Refresh and retry.",
      },
      409,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_SOURCE_LIMIT"
  ) {
    return respond(
      {
        success: false,
        code,
        message:
          "The source order count exceeds the current learning batch limit.",
      },
      409,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_STORAGE_CORRUPTED"
  ) {
    return respond(
      {
        success: false,
        code,
        message:
          "Stored learning data failed integrity validation. Writes were stopped.",
      },
      500,
    );
  }

  if (
    code.includes("FOLLOWUP_TASK_REDIS") ||
    code.includes("FOLLOWUP_TASK_STORAGE") ||
    code.includes("FOLLOWUP_TASK_CONCURRENT_UPDATE")
  ) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_FOLLOWUP_INSIGHTS_UNAVAILABLE",
        message:
          "跟进任务持久化数据暂不可用，运营观察未能完整生成。",
      },
      503,
    );
  }

  return respond(
    {
      success: false,
      code: "SPACE_MAKEOVER_LEARNING_INTERNAL_ERROR",
      message: "The learning operation failed.",
    },
    500,
  );
}

/**
 * GET
 *
 * 返回正式学习中心状态，以及跨订单跟进运营观察。
 * 只读统计不会自动批准或启用正式知识。
 */
export async function GET(request: NextRequest) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  try {
    const [
      state,
      followupOperations,
    ] = await Promise.all([
      getSpaceMakeoverLearningState(),
      getSpaceMakeoverFollowupOperationsInsights(),
    ]);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_LEARNING_STATE_LOADED",

      ...state,

      followupOperations,

      automaticFollowupAnalysis: true,
      automaticActivation: false,
      humanApprovalRequiredForActivation: true,
      highRiskChangesRequireHumanConfirmation: true,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

/**
 * POST
 *
 * 重新生成结构化学习候选，
 * 并同步返回最新跨订单跟进运营观察。
 *
 * 生成候选不等于批准正式知识。
 */
export async function POST(request: NextRequest) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  const contentLength = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > 2000
  ) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_LEARNING_REQUEST_TOO_LARGE",
      },
      413,
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_LEARNING_INVALID_JSON",
      },
      400,
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_LEARNING_INVALID_BODY",
      },
      400,
    );
  }

  const mode = (
    body as Record<string, unknown>
  ).mode;

  if (mode !== "generate") {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_LEARNING_UNKNOWN_MODE",
        supportedModes: ["generate"],
      },
      400,
    );
  }

  try {
    const [
      result,
      followupOperations,
    ] = await Promise.all([
      generateSpaceMakeoverLearningCandidates(),
      getSpaceMakeoverFollowupOperationsInsights(),
    ]);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_LEARNING_GENERATED",

      generatedCount: result.generatedCount,
      addedCount: result.addedCount,
      refreshedCount: result.refreshedCount,
      existingCount: result.existingCount,

      autoActivatedCount: 0,
      heldForReviewCount: result.heldForReviewCount,
      observationCount: result.observationCount,
      sourceOrderCount: result.sourceOrderCount,

      followupOperations,

      automaticFollowupAnalysis: true,
      automaticActivation: false,
      humanApprovalRequiredForActivation: true,
      highRiskChangesRequireHumanConfirmation: true,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

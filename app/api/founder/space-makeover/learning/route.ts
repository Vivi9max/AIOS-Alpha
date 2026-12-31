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
  const code = error instanceof Error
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

  return respond(
    {
      success: false,
      code: "SPACE_MAKEOVER_LEARNING_INTERNAL_ERROR",
      message: "The learning operation failed.",
    },
    500,
  );
}

export async function GET(request: NextRequest) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  try {
    const state =
      await getSpaceMakeoverLearningState();

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_LEARNING_STATE_LOADED",
      ...state,
      automaticActivation: true,
      humanApprovalRequiredForAutomaticActivation: false,
      highRiskChangesRequireHumanConfirmation: true,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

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
    const result =
      await generateSpaceMakeoverLearningCandidates();

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_LEARNING_GENERATED",
      generatedCount: result.generatedCount,
      addedCount: result.addedCount,
      refreshedCount: result.refreshedCount,
      existingCount: result.existingCount,
      autoActivatedCount: result.autoActivatedCount,
      heldForReviewCount: result.heldForReviewCount,
      observationCount: result.observationCount,
      sourceOrderCount: result.sourceOrderCount,
      automaticActivation: true,
      humanApprovalRequiredForAutomaticActivation: false,
      highRiskChangesRequireHumanConfirmation: true,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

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
  approveSpaceMakeoverLearningCandidate,
  rejectSpaceMakeoverLearningCandidate,
  revokeSpaceMakeoverApprovedKnowledge,
  recordSpaceMakeoverKnowledgeUse,
} from "@/lib/commercial/space-makeover-learning";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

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

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function mapError(error: unknown) {
  const code = error instanceof Error
    ? error.message
    : "SPACE_MAKEOVER_LEARNING_FAILED";

  if (
    code === "SPACE_MAKEOVER_LEARNING_INVALID_ID" ||
    code === "SPACE_MAKEOVER_LEARNING_REVIEW_NOTE_REQUIRED"
  ) {
    return respond(
      {
        success: false,
        code,
      },
      400,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_CANDIDATE_NOT_FOUND" ||
    code === "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_NOT_FOUND"
  ) {
    return respond(
      {
        success: false,
        code,
      },
      404,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_NOT_ACTIVE"
  ) {
    return respond(
      {
        success: false,
        code,
      },
      409,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_CANDIDATE_NOT_PENDING" ||
    code === "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_ALREADY_REVOKED" ||
    code === "SPACE_MAKEOVER_LEARNING_CONCURRENT_UPDATE" ||
    code === "SPACE_MAKEOVER_LEARNING_CANDIDATE_LIMIT" ||
    code === "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_LIMIT"
  ) {
    return respond(
      {
        success: false,
        code,
      },
      409,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_REDIS_REQUIRED" ||
    code === "SPACE_MAKEOVER_LEARNING_REDIS_UNAVAILABLE"
  ) {
    return respond(
      {
        success: false,
        code,
      },
      503,
    );
  }

  if (
    code === "SPACE_MAKEOVER_LEARNING_STORAGE_CORRUPTED"
  ) {
    return respond(
      {
        success: false,
        code,
      },
      500,
    );
  }

  return respond(
    {
      success: false,
      code: "SPACE_MAKEOVER_LEARNING_INTERNAL_ERROR",
    },
    500,
  );
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  const contentLength = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > 4000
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

  if (!isObject(body)) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_LEARNING_INVALID_BODY",
      },
      400,
    );
  }

  const mode =
    typeof body.mode === "string"
      ? body.mode
      : "";

  const reviewNote =
    typeof body.reviewNote === "string"
      ? body.reviewNote
      : "";

  try {
    const { id } = await context.params;

    if (mode === "approve") {
      const knowledge =
        await approveSpaceMakeoverLearningCandidate(
          id,
          reviewNote,
        );

      return respond({
        success: true,
        code: "SPACE_MAKEOVER_LEARNING_APPROVED",
        knowledge,
        productionRuleChanged: false,
        externalSideEffectExecuted: false,
      });
    }

    if (mode === "reject") {
      const rejected =
        await rejectSpaceMakeoverLearningCandidate(
          id,
          reviewNote,
        );

      return respond({
        success: true,
        code: "SPACE_MAKEOVER_LEARNING_REJECTED",
        rejected,
        productionRuleChanged: false,
        externalSideEffectExecuted: false,
      });
    }

    if (mode === "revoke") {
      const revoked =
        await revokeSpaceMakeoverApprovedKnowledge(
          id,
          reviewNote,
        );

      return respond({
        success: true,
        code: "SPACE_MAKEOVER_LEARNING_REVOKED",
        revoked,
        productionRuleChanged: false,
        externalSideEffectExecuted: false,
      });
    }

    if (mode === "use") {
      const used =
        await recordSpaceMakeoverKnowledgeUse(id);

      return respond({
        success: true,
        code: "SPACE_MAKEOVER_LEARNING_USE_RECORDED",
        used,
        externalSideEffectExecuted: false,
      });
    }

    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_LEARNING_UNKNOWN_MODE",
        supportedModes: [
          "approve",
          "reject",
          "revoke",
          "use",
        ],
      },
      400,
    );
  } catch (error) {
    return mapError(error);
  }
}

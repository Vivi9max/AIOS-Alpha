import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  decideSpaceMakeoverQuote,
  getPublicSpaceMakeoverQuote,
} from "@/lib/commercial/space-makeover-quotes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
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

function isRecord(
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
    : "SPACE_MAKEOVER_PUBLIC_QUOTE_FAILED";

  if (
    code === "SPACE_MAKEOVER_QUOTE_INVALID_ORDER_ID" ||
    code === "SPACE_MAKEOVER_QUOTE_MESSAGE_REQUIRED"
  ) {
    return respond(
      { success: false, code },
      400,
    );
  }

  if (
    code.includes("STORAGE_UNAVAILABLE")
  ) {
    return respond(
      { success: false, code },
      503,
    );
  }

  if (
    code.includes("CONCURRENT_UPDATE")
  ) {
    return respond(
      { success: false, code },
      409,
    );
  }

  if (
    code.includes("STORAGE_CORRUPTED")
  ) {
    return respond(
      { success: false, code },
      500,
    );
  }

  return respond(
    {
      success: false,
      code: "SPACE_MAKEOVER_PUBLIC_QUOTE_INTERNAL_ERROR",
    },
    500,
  );
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { id } = await context.params;
    const token =
      request.nextUrl.searchParams.get("token") ?? "";

    if (!token || token.length > 256) {
      return respond(
        {
          success: false,
          code: "SPACE_MAKEOVER_QUOTE_TOKEN_REQUIRED",
        },
        403,
      );
    }

    const quote = await getPublicSpaceMakeoverQuote(
      id,
      token,
    );

    if (!quote) {
      return respond(
        {
          success: false,
          code: "SPACE_MAKEOVER_QUOTE_INVALID_OR_EXPIRED",
        },
        403,
      );
    }

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_PUBLIC_QUOTE_FOUND",
      quote,
      paymentRequiredBeforeDesign: true,
      paymentVerified: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  const contentLength = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > 6000
  ) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_QUOTE_REQUEST_TOO_LARGE",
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
        code: "SPACE_MAKEOVER_QUOTE_INVALID_JSON",
      },
      400,
    );
  }

  if (!isRecord(body)) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_QUOTE_INVALID_BODY",
      },
      400,
    );
  }

  const token =
    typeof body.token === "string"
      ? body.token
      : "";

  const decision = body.decision;

  const message =
    typeof body.message === "string"
      ? body.message
      : "";

  if (
    !token ||
    token.length > 256 ||
    (
      decision !== "accepted" &&
      decision !== "revision-requested"
    )
  ) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_QUOTE_INVALID_DECISION",
      },
      400,
    );
  }

  try {
    const { id } = await context.params;

    const quote = await decideSpaceMakeoverQuote(
      id,
      token,
      decision,
      message,
    );

    if (!quote) {
      return respond(
        {
          success: false,
          code: "SPACE_MAKEOVER_QUOTE_INVALID_EXPIRED_OR_ALREADY_DECIDED",
        },
        409,
      );
    }

    return respond({
      success: true,
      code:
        decision === "accepted"
          ? "SPACE_MAKEOVER_QUOTE_ACCEPTED"
          : "SPACE_MAKEOVER_QUOTE_REVISION_REQUESTED",
      quote,
      paymentStatus: "NOT_VERIFIED",
      designMayStart: false,
      nextStep:
        "Founder must independently verify payment before design work starts.",
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

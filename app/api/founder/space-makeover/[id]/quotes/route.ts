import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  createSpaceMakeoverQuote,
  listSpaceMakeoverQuotes,
  revokeSpaceMakeoverQuote,
  type SpaceMakeoverQuoteInput,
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
    : "SPACE_MAKEOVER_QUOTE_FAILED";

  if (
    code === "SPACE_MAKEOVER_QUOTE_INVALID_ORDER_ID" ||
    code === "SPACE_MAKEOVER_QUOTE_INVALID_INPUT" ||
    code === "SPACE_MAKEOVER_QUOTE_MESSAGE_REQUIRED"
  ) {
    return respond(
      { success: false, code },
      400,
    );
  }

  if (
    code === "SPACE_MAKEOVER_QUOTE_ORDER_NOT_FOUND"
  ) {
    return respond(
      { success: false, code },
      404,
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
    code.includes("CONCURRENT_UPDATE") ||
    code.includes("LIMIT_REACHED")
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
      code: "SPACE_MAKEOVER_QUOTE_INTERNAL_ERROR",
    },
    500,
  );
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const quotes = await listSpaceMakeoverQuotes(id);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_QUOTES_LISTED",
      orderId: id,
      quotes,
      count: quotes.length,
      paymentVerification: "MANUAL_ONLY",
    });
  } catch (error) {
    return mapError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  const contentLength = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > 12000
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

  try {
    const { id } = await context.params;

    if (body.mode === "create") {
      if (!isRecord(body.input)) {
        return respond(
          {
            success: false,
            code: "SPACE_MAKEOVER_QUOTE_INPUT_REQUIRED",
          },
          400,
        );
      }

      const input =
        body.input as unknown as SpaceMakeoverQuoteInput;

      const result = await createSpaceMakeoverQuote(
        id,
        input,
      );

      const customerUrl = new URL(
        `/space-makeover/quote/${id}`,
        request.nextUrl.origin,
      );

      customerUrl.searchParams.set(
        "token",
        result.token,
      );

      return respond(
        {
          success: true,
          code: "SPACE_MAKEOVER_QUOTE_CREATED",
          quote: result.quote,
          customerUrl: customerUrl.toString(),
          tokenIssuedOnce: true,
          paymentVerification: "NOT_PAID",
          designMayStart: false,
          externalSideEffectExecuted: false,
        },
        201,
      );
    }

    if (body.mode === "revoke") {
      const quoteId =
        typeof body.quoteId === "string"
          ? body.quoteId.trim()
          : "";

      if (!quoteId) {
        return respond(
          {
            success: false,
            code: "SPACE_MAKEOVER_QUOTE_ID_REQUIRED",
          },
          400,
        );
      }

      const revoked = await revokeSpaceMakeoverQuote(
        id,
        quoteId,
      );

      if (!revoked) {
        return respond(
          {
            success: false,
            code: "SPACE_MAKEOVER_QUOTE_NOT_FOUND_OR_REVOKED",
          },
          404,
        );
      }

      return respond({
        success: true,
        code: "SPACE_MAKEOVER_QUOTE_REVOKED",
        quoteId,
        externalSideEffectExecuted: false,
      });
    }

    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_QUOTE_UNKNOWN_MODE",
        supportedModes: ["create", "revoke"],
      },
      400,
    );
  } catch (error) {
    return mapError(error);
  }
}

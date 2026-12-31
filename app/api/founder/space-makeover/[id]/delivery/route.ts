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
  getSpaceMakeoverDelivery,
  saveSpaceMakeoverDelivery,
} from "@/lib/commercial/space-makeover-delivery-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function jsonError(
  code: string,
  message: string,
  status: number,
): NextResponse {
  return jsonResponse(
    {
      success: false,
      code,
      message,
      externalSideEffectExecuted: false,
    },
    status,
  );
}

function authorize(
  request: NextRequest,
): NextResponse | null {
  if (!isFounderConfigured()) {
    return jsonError(
      "FOUNDER_ACCESS_NOT_CONFIGURED",
      "Founder access is not configured.",
      503,
    );
  }

  if (!isFounderRequest(request)) {
    return jsonError(
      "FOUNDER_AUTH_REQUIRED",
      "Founder authentication required.",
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

function mapError(error: unknown): NextResponse {
  const message = error instanceof Error
    ? error.message
    : "";

  if (
    message === "SPACE_MAKEOVER_REDIS_REQUIRED" ||
    message === "SPACE_MAKEOVER_REDIS_UNAVAILABLE"
  ) {
    return jsonError(
      message,
      "Redis durable storage is required. No delivery data was written.",
      503,
    );
  }

  if (message === "SPACE_MAKEOVER_RECORD_NOT_FOUND") {
    return jsonError(
      message,
      "The requested customer order does not exist.",
      404,
    );
  }

  if (
    message.startsWith("SPACE_MAKEOVER_AGENT_")
  ) {
    return jsonError(
      message,
      "The Agent blocked this design operation because quotation or payment conditions were not satisfied.",
      409,
    );
  }

  if (
    message === "SPACE_MAKEOVER_DELIVERY_REVISION_CONFLICT"
  ) {
    return jsonError(
      message,
      "The delivery document changed elsewhere. Reload it before saving again.",
      409,
    );
  }

  if (
    message === "SPACE_MAKEOVER_DELIVERY_STORAGE_CORRUPTED"
  ) {
    return jsonError(
      message,
      "Stored delivery data failed integrity validation. Writes were stopped.",
      500,
    );
  }

  if (
    message.startsWith("SPACE_MAKEOVER_DELIVERY_INVALID_") ||
    message === "SPACE_MAKEOVER_DELIVERY_TOO_MANY_ITEMS"
  ) {
    return jsonError(
      message,
      "The delivery document contains invalid fields.",
      400,
    );
  }

  return jsonError(
    "SPACE_MAKEOVER_DELIVERY_INTERNAL_ERROR",
    "The delivery document operation failed.",
    500,
  );
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  try {
    const { id } = await context.params;

    const document = await getSpaceMakeoverDelivery(id);

    const budgetTotalFen =
      document.shoppingItems.reduce(
        (sum, item) =>
          sum +
          Math.round(
            item.quantity * item.unitPriceFen,
          ),
        0,
      );

    return jsonResponse({
      success: true,
      code: "SPACE_MAKEOVER_DELIVERY_LOADED",
      document,
      budgetTotalFen,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

export async function PUT(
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
    contentLength > 32000
  ) {
    return jsonError(
      "SPACE_MAKEOVER_DELIVERY_REQUEST_TOO_LARGE",
      "Request body exceeds the 32 KB limit.",
      413,
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonError(
      "SPACE_MAKEOVER_DELIVERY_INVALID_JSON",
      "Request body must be valid JSON.",
      400,
    );
  }

  if (
    !isObject(body) ||
    !Number.isSafeInteger(body.expectedRevision) ||
    !isObject(body.document)
  ) {
    return jsonError(
      "SPACE_MAKEOVER_DELIVERY_INVALID_BODY",
      "expectedRevision and document are required.",
      400,
    );
  }

  try {
    const { id } = await context.params;

    const document = await saveSpaceMakeoverDelivery(
      id,
      Number(body.expectedRevision),
      body.document,
    );

    const budgetTotalFen =
      document.shoppingItems.reduce(
        (sum, item) =>
          sum +
          Math.round(
            item.quantity * item.unitPriceFen,
          ),
        0,
      );

    return jsonResponse({
      success: true,
      code: "SPACE_MAKEOVER_DELIVERY_SAVED",
      document,
      budgetTotalFen,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapError(error);
  }
}

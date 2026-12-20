import "server-only";

import { NextRequest, NextResponse } from "next/server";
import {
  getPublicSpaceMakeoverDelivery,
  recordSpaceMakeoverDeliveryEvent,
} from "@/lib/commercial/space-makeover-delivery-access";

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

function mapError(error: unknown) {
  const code = error instanceof Error
    ? error.message
    : "SPACE_MAKEOVER_DELIVERY_ACCESS_FAILED";

  if (code.includes("INVALID_OR_EXPIRED")) {
    return respond({ success: false, code }, 403);
  }

  if (code.includes("VERSION_NOT_FOUND")) {
    return respond({ success: false, code }, 404);
  }

  if (code.includes("REDIS")) {
    return respond({ success: false, code }, 503);
  }

  return respond({ success: false, code }, 500);
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { id } = await context.params;
    const token = request.nextUrl.searchParams.get("token") || "";

    if (!token) {
      return respond(
        { success: false, code: "DELIVERY_TOKEN_REQUIRED" },
        403,
      );
    }

    const result = await getPublicSpaceMakeoverDelivery(id, token);

    await recordSpaceMakeoverDeliveryEvent(
      id,
      token,
      "access",
    );

    return respond({
      success: true,
      version: result.version,
    });
  } catch (error) {
    return mapError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => null);

    if (
      !body ||
      typeof body !== "object" ||
      typeof body.token !== "string" ||
      !["download", "completed"].includes(body.event)
    ) {
      return respond(
        { success: false, code: "INVALID_DELIVERY_EVENT" },
        400,
      );
    }

    await recordSpaceMakeoverDeliveryEvent(
      id,
      body.token,
      body.event,
    );

    return respond({
      success: true,
      code: "DELIVERY_EVENT_RECORDED",
    });
  } catch (error) {
    return mapError(error);
  }
}

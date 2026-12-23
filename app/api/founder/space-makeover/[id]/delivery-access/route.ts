import "server-only";

import { NextRequest, NextResponse } from "next/server";
import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";
import {
  createSpaceMakeoverDeliveryShare,
  listSpaceMakeoverDeliveryShares,
  revokeSpaceMakeoverDeliveryShare,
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
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function authorize(request: NextRequest) {
  if (!isFounderConfigured()) {
    return respond(
      { success: false, code: "FOUNDER_ACCESS_NOT_CONFIGURED" },
      503,
    );
  }

  if (!isFounderRequest(request)) {
    return respond(
      { success: false, code: "FOUNDER_AUTH_REQUIRED" },
      401,
    );
  }

  return null;
}

function mapError(error: unknown) {
  const code = error instanceof Error
    ? error.message
    : "SPACE_MAKEOVER_ACCESS_FAILED";

  if (code.includes("VERSION_NOT_FOUND")) {
    return respond({ success: false, code }, 404);
  }

  if (code.includes("REDIS")) {
    return respond({ success: false, code }, 503);
  }

  if (code.includes("REVISION_CONFLICT")) {
    return respond({ success: false, code }, 409);
  }

  if (code.includes("INVALID_") || code.includes("SHARE_LIMIT")) {
    return respond({ success: false, code }, 400);
  }

  return respond({ success: false, code }, 500);
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const { id } = await context.params;
    const shares = await listSpaceMakeoverDeliveryShares(id);

    return respond({
      success: true,
      shares,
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

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return respond({ success: false, code: "INVALID_JSON" }, 400);
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return respond({ success: false, code: "INVALID_BODY" }, 400);
  }

  const input = body as Record<string, unknown>;

  try {
    const { id } = await context.params;

    if (
      input.action === "create" &&
      typeof input.versionId === "string"
    ) {
      const result = await createSpaceMakeoverDeliveryShare(
        id,
        input.versionId,
        typeof input.expiresInDays === "number"
          ? input.expiresInDays
          : 30,
      );

      return respond({
        success: true,
        code: "SPACE_MAKEOVER_SHARE_CREATED",
        share: result.share,
        token: result.token,
      }, 201);
    }

    if (
      input.action === "revoke" &&
      typeof input.shareId === "string"
    ) {
      const revoked = await revokeSpaceMakeoverDeliveryShare(
        id,
        input.shareId,
      );

      return respond({
        success: true,
        code: revoked
          ? "SPACE_MAKEOVER_SHARE_REVOKED"
          : "SPACE_MAKEOVER_SHARE_NOT_FOUND",
        revoked,
      });
    }

    return respond(
      { success: false, code: "INVALID_ACTION" },
      400,
    );
  } catch (error) {
    return mapError(error);
  }
}

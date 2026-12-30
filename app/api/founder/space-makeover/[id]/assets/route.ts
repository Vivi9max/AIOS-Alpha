import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  attachCompletedSpaceMakeoverImage,
  cancelSpaceMakeoverImageUpload,
  createSpaceMakeoverImageUpload,
  listSpaceMakeoverImageAssets,
} from "@/lib/commercial/space-makeover-media";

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
  const message =
    error instanceof Error ? error.message : "";

  if (message === "SPACE_MAKEOVER_RECORD_NOT_FOUND") {
    return respond(
      { success: false, code: message },
      404,
    );
  }

  if (
    message.startsWith("SPACE_MAKEOVER_AGENT_")
  ) {
    return respond(
      {
        success: false,
        code: message,
        designMayStart: false,
      },
      409,
    );
  }

  if (
    message === "SPACE_MAKEOVER_MEDIA_INVALID_ORDER_ID" ||
    message === "SPACE_MAKEOVER_MEDIA_INVALID_IMAGE" ||
    message === "SPACE_MAKEOVER_MEDIA_INVALID_ASSET_ID"
  ) {
    return respond(
      { success: false, code: message },
      400,
    );
  }

  if (
    message === "SPACE_MAKEOVER_MEDIA_IMAGE_LIMIT"
  ) {
    return respond(
      { success: false, code: message },
      409,
    );
  }

  if (message.includes("NOT_FOUND_OR_EXPIRED")) {
    return respond(
      { success: false, code: message },
      410,
    );
  }

  if (
    message.includes("REDIS") ||
    message.includes("storage is not configured")
  ) {
    return respond(
      { success: false, code: message },
      503,
    );
  }

  if (
    message.includes("REVISION_CONFLICT") ||
    message.includes("ATTACH_CONFLICT")
  ) {
    return respond(
      { success: false, code: message },
      409,
    );
  }

  return respond(
    {
      success: false,
      code:
        message ||
        "SPACE_MAKEOVER_MEDIA_FAILED",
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

    const assets =
      await listSpaceMakeoverImageAssets(id);

    return respond({
      success: true,
      assets,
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

  const length = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(length) &&
    length > 4096
  ) {
    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_MEDIA_REQUEST_TOO_LARGE",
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
        code: "INVALID_JSON",
      },
      400,
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return respond(
      {
        success: false,
        code: "INVALID_BODY",
      },
      400,
    );
  }

  const input = body as Record<string, unknown>;
  const { id } = await context.params;

  try {
    if (input.action === "create") {
      if (
        typeof input.mimeType !== "string" ||
        typeof input.sizeBytes !== "number"
      ) {
        return respond(
          {
            success: false,
            code: "INVALID_IMAGE_METADATA",
          },
          400,
        );
      }

      const upload =
        await createSpaceMakeoverImageUpload(
          id,
          {
            mimeType: input.mimeType,
            sizeBytes: input.sizeBytes,
          },
        );

      return respond({
        success: true,
        upload,
      });
    }

    if (
      input.action === "complete" &&
      typeof input.assetId === "string"
    ) {
      const document =
        await attachCompletedSpaceMakeoverImage(
          id,
          input.assetId,
        );

      return respond({
        success: true,
        document,
      });
    }

    if (
      input.action === "cancel" &&
      typeof input.assetId === "string"
    ) {
      const cancelled =
        await cancelSpaceMakeoverImageUpload(
          id,
          input.assetId,
        );

      return respond({
        success: true,
        cancelled,
      });
    }

    return respond(
      {
        success: false,
        code: "INVALID_ACTION",
      },
      400,
    );
  } catch (error) {
    return mapError(error);
  }
}

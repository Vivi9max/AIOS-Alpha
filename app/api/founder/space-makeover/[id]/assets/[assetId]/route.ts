import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  readSpaceMakeoverImageAsset,
  removeSpaceMakeoverImageReference,
} from "@/lib/commercial/space-makeover-media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
    assetId: string;
  }>;
};

function authorize(request: NextRequest) {
  if (!isFounderConfigured()) {
    return NextResponse.json(
      { success: false, code: "FOUNDER_ACCESS_NOT_CONFIGURED" },
      { status: 503 },
    );
  }

  if (!isFounderRequest(request)) {
    return NextResponse.json(
      { success: false, code: "FOUNDER_AUTH_REQUIRED" },
      { status: 401 },
    );
  }

  return null;
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const { id, assetId } = await context.params;

    const asset = await readSpaceMakeoverImageAsset(id, assetId);

    return new Response(asset.body, {
      status: 200,
      headers: {
        "Content-Type": asset.contentType,
        "Content-Length": String(asset.sizeBytes),
        "Cache-Control": "private, no-store, max-age=0",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "";

    return NextResponse.json(
      {
        success: false,
        code: message || "SPACE_MAKEOVER_MEDIA_READ_FAILED",
      },
      {
        status: message.includes("NOT_FOUND") ? 404 : 500,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const { id, assetId } = await context.params;

    const document = await removeSpaceMakeoverImageReference(
      id,
      assetId,
    );

    return NextResponse.json(
      {
        success: true,
        removed: true,
        physicalAssetDeleted: false,
        document,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "";

    const status =
      message.includes("NOT_FOUND") ? 404 :
      message.includes("CONFLICT") ? 409 :
      500;

    return NextResponse.json(
      {
        success: false,
        code: message || "SPACE_MAKEOVER_MEDIA_REMOVE_FAILED",
      },
      {
        status,
        headers: {
          "Cache-Control": "no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
}

import "server-only";

import { NextRequest, NextResponse } from "next/server";
import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";
import {
  readSpaceMakeoverImageAsset,
} from "@/lib/commercial/space-makeover-media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
    assetId: string;
  }>;
};

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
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

  try {
    const { id, assetId } = await context.params;
    const asset = await readSpaceMakeoverImageAsset(
      id,
      assetId,
    );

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

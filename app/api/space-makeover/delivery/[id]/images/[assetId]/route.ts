import "server-only";

import { NextRequest, NextResponse } from "next/server";
import {
  readAuthorizedSpaceMakeoverImage,
} from "@/lib/commercial/space-makeover-delivery-access";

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
  try {
    const { id, assetId } = await context.params;
    const token = request.nextUrl.searchParams.get("token") || "";

    if (!token) {
      return NextResponse.json(
        { success: false, code: "DELIVERY_TOKEN_REQUIRED" },
        { status: 403 },
      );
    }

    const versionId =
      request.nextUrl.searchParams.get("versionId") || "";

    if (!versionId) {
      return NextResponse.json(
        { success: false, code: "DELIVERY_VERSION_REQUIRED" },
        { status: 400 },
      );
    }

    const image = await readAuthorizedSpaceMakeoverImage(
      id,
      token,
      versionId,
      assetId,
    );

    return new NextResponse(image.body, {
      status: 200,
      headers: {
        "Content-Type": image.contentType,
        "Content-Length": String(image.sizeBytes),
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "DELIVERY_IMAGE_NOT_AVAILABLE" },
      {
        status: 404,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }
}

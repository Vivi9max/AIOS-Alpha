import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  getPublicSpaceMakeoverDelivery,
  recordSpaceMakeoverDeliveryEvent,
} from "@/lib/commercial/space-makeover-delivery-access";

import { generateSpaceMakeoverDeliveryPdf } from "@/lib/commercial/space-makeover-delivery-pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ id: string }>;
};

function errorResponse(status: number, code: string) {
  return NextResponse.json(
    {
      success: false,
      code,
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  try {
    const { id } = await context.params;
    const token =
      request.nextUrl.searchParams.get("token") || "";

    if (!token) {
      return errorResponse(403, "DELIVERY_TOKEN_REQUIRED");
    }

    if (!/^sm-[0-9a-f-]{36}$/i.test(id)) {
      return errorResponse(400, "INVALID_DELIVERY_ORDER_ID");
    }

    const authorized =
      await getPublicSpaceMakeoverDelivery(id, token);

    const pdf = await generateSpaceMakeoverDeliveryPdf({
      orderId: id,
      token,
      version: authorized.version,
    });

    // Record a download only after successful PDF generation.
    // Tracking failure must not invalidate an authorized PDF.
    try {
      await recordSpaceMakeoverDeliveryEvent(
        id,
        token,
        "download",
      );
    } catch (error) {
      console.error(
        "[SpaceMakeover] PDF download event recording failed",
        error,
      );
    }

    const filename =
      `space-makeover-${id}-v${authorized.version.versionNumber}.pdf`;

    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(pdf.byteLength),
        "Content-Disposition":
          `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    const code =
      error instanceof Error
        ? error.message
        : "SPACE_MAKEOVER_PDF_GENERATION_FAILED";

    console.error(
      "[SpaceMakeover] PDF generation failed",
      error,
    );

    if (
      code.includes("INVALID_OR_EXPIRED") ||
      code.includes("VERSION_MISMATCH")
    ) {
      return errorResponse(403, "DELIVERY_ACCESS_DENIED");
    }

    if (
      code.includes("VERSION_NOT_FOUND") ||
      code.includes("IMAGE_NOT_IN_VERSION")
    ) {
      return errorResponse(404, "DELIVERY_VERSION_NOT_FOUND");
    }

    if (code.includes("REDIS")) {
      return errorResponse(503, "DELIVERY_STORAGE_UNAVAILABLE");
    }

    if (
      code.includes("PDF_IMAGE") ||
      code.includes("PDF_INVALID")
    ) {
      return errorResponse(422, "PDF_CONTENT_INVALID");
    }

    return errorResponse(
      500,
      "SPACE_MAKEOVER_PDF_GENERATION_FAILED",
    );
  }
}

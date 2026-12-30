import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  createSpaceMakeoverDeliveryVersion,
  listSpaceMakeoverDeliveryVersions,
} from "@/lib/commercial/space-makeover-delivery-versions";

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
  const code = error instanceof Error
    ? error.message
    : "SPACE_MAKEOVER_VERSION_FAILED";

  if (code === "SPACE_MAKEOVER_RECORD_NOT_FOUND") {
    return respond(
      { success: false, code },
      404,
    );
  }

  if (
    code.startsWith("SPACE_MAKEOVER_AGENT_")
  ) {
    return respond(
      {
        success: false,
        code,
        designMayStart: false,
      },
      409,
    );
  }

  if (
    code.includes("REDIS_REQUIRED") ||
    code.includes("REDIS_UNAVAILABLE")
  ) {
    return respond(
      { success: false, code },
      503,
    );
  }

  if (
    code.includes("REVISION_CONFLICT") ||
    code.includes("DOCUMENT_CHANGED") ||
    code.includes("ALREADY_ARCHIVED")
  ) {
    return respond(
      { success: false, code },
      409,
    );
  }

  if (code.includes("IMAGE_NOT_OWNED")) {
    return respond(
      { success: false, code },
      422,
    );
  }

  if (
    code.includes("INVALID_") ||
    code.includes("EMPTY_DOCUMENT") ||
    code.includes("DUPLICATE_IMAGE") ||
    code.includes("VERSION_LIMIT")
  ) {
    return respond(
      { success: false, code },
      400,
    );
  }

  return respond(
    { success: false, code },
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

    const state =
      await listSpaceMakeoverDeliveryVersions(id);

    return respond({
      success: true,
      revision: state.revision,
      versions: state.versions,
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
        code: "REQUEST_TOO_LARGE",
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

  if (
    !Number.isSafeInteger(input.expectedArchiveRevision) ||
    !Number.isSafeInteger(input.expectedDocumentRevision)
  ) {
    return respond(
      {
        success: false,
        code: "INVALID_REVISION",
      },
      400,
    );
  }

  try {
    const { id } = await context.params;

    const version =
      await createSpaceMakeoverDeliveryVersion(
        id,
        Number(input.expectedArchiveRevision),
        Number(input.expectedDocumentRevision),
      );

    return respond(
      {
        success: true,
        code: "SPACE_MAKEOVER_VERSION_ARCHIVED",
        version,
      },
      201,
    );
  } catch (error) {
    return mapError(error);
  }
}

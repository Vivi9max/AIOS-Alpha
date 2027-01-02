import "server-only";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  getFounderAuthDiagnostics,
} from "@/lib/founder/auth";

import {
  getControlPlaneSnapshot,
  runControlPlaneCycle,
} from "@/lib/control-plane/engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

function json(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(
    {
      ...body,
      timestamp: Date.now(),
    },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

function authorize(request: NextRequest) {
  const diagnostics = getFounderAuthDiagnostics(request);

  if (!diagnostics.configured) {
    return json(
      {
        success: false,
        code: "FOUNDER_ACCESS_NOT_CONFIGURED",
        authFailure: diagnostics.failure,
        configuredSource: diagnostics.configuredSource,
        requestSource: diagnostics.source,
      },
      503,
    );
  }

  if (!diagnostics.authenticated) {
    return json(
      {
        success: false,
        code: "FOUNDER_AUTH_REQUIRED",
        authFailure: diagnostics.failure,
        configuredSource: diagnostics.configuredSource,
        requestSource: diagnostics.source,
      },
      401,
    );
  }

  return null;
}

export async function GET(request: NextRequest) {
  const authError = authorize(request);

  if (authError) return authError;

  try {
    const snapshot = await getControlPlaneSnapshot();

    return json(
      {
        success: snapshot.ready,
        code: snapshot.ready
          ? "CONTROL_PLANE_READY"
          : "CONTROL_PLANE_STORAGE_UNAVAILABLE",
        snapshot,
      },
      snapshot.ready ? 200 : 503,
    );
  } catch (error) {
    return json(
      {
        success: false,
        code: "CONTROL_PLANE_READ_FAILED",
        error:
          error instanceof Error
            ? error.message
            : "Control Plane read failed.",
      },
      503,
    );
  }
}

export async function POST(request: NextRequest) {
  const authError = authorize(request);

  if (authError) return authError;

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return json(
      {
        success: false,
        code: "CONTROL_PLANE_INVALID_JSON",
      },
      400,
    );
  }

  if (
    !body ||
    typeof body !== "object" ||
    (body as Record<string, unknown>).mode !== "run"
  ) {
    return json(
      {
        success: false,
        code: "CONTROL_PLANE_INVALID_ACTION",
        message: "Only mode=run is supported.",
      },
      400,
    );
  }

  const result = await runControlPlaneCycle({
    trigger: "manual",
    limit: 60,
  });

  return json(
    {
      ...result,
      service: "AIOS Control Plane",
    },
    result.success || result.skipped ? 200 : 503,
  );
}

import "server-only";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  runControlPlaneCycle,
} from "@/lib/control-plane/engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Space Makeover Cron compatibility endpoint.
 *
 * The actual scheduling, queue execution, backfill,
 * lease protection and run history are delegated to
 * the shared AIOS Control Plane.
 *
 * The legacy URL is intentionally preserved so that
 * existing callers do not break.
 */

function isAuthorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();

  if (!secret) {
    return false;
  }

  const authorization =
    request.headers.get("authorization");

  return authorization === `Bearer ${secret}`;
}

function response(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(
    {
      service: "AIOS Control Plane",
      adapter: "space-makeover-cron",
      timestamp: Date.now(),
      ...body,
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

export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) {
    return response(
      {
        success: false,
        code: process.env.CRON_SECRET?.trim()
          ? "CRON_UNAUTHORIZED"
          : "CRON_SECRET_NOT_CONFIGURED",
      },
      process.env.CRON_SECRET?.trim() ? 401 : 503,
    );
  }

  try {
    const result = await runControlPlaneCycle({
      trigger: "cron",
      limit: 60,
    });

    if (result.skipped) {
      return response(
        {
          success: true,
          skipped: true,
          code: "CONTROL_PLANE_ALREADY_RUNNING",
          message:
            "Another Control Plane execution already holds the scheduler lease. No duplicate execution was started.",
          run: null,
          externalSideEffectExecuted: false,
        },
        200,
      );
    }

    if (!result.success) {
      return response(
        {
          ...result,
          success: false,
          code:
            result.code ??
            "CONTROL_PLANE_EXECUTION_FAILED",
          externalSideEffectExecuted: false,
        },
        503,
      );
    }

    return response(
      {
        ...result,
        success: true,
        code: "CONTROL_PLANE_RUN_COMPLETED",
        externalSideEffectExecuted: false,
        automaticCustomerContact: false,
        automaticPaymentAction: false,
      },
      200,
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown Control Plane execution error.";

    console.error(
      "[SPACE_MAKEOVER_CONTROL_PLANE_CRON_FAILED]",
      {
        message,
        timestamp: Date.now(),
      },
    );

    return response(
      {
        success: false,
        code: "CONTROL_PLANE_CRON_FAILED",
        error: message.slice(0, 500),
        externalSideEffectExecuted: false,
      },
      503,
    );
  }
}

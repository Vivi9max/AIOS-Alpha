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

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();

  return Boolean(
    secret &&
    request.headers.get("authorization") ===
      `Bearer ${secret}`,
  );
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json(
      {
        success: false,
        code: "CONTROL_PLANE_CRON_UNAUTHORIZED",
      },
      {
        status: 401,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const result = await runControlPlaneCycle({
    trigger: "cron",
    limit: 60,
  });

  return NextResponse.json(
    {
      ...result,
      service: "AIOS Control Plane",
      scheduler: "unified",
      externalMessageSent: false,
      automaticCustomerContact: false,
      automaticPaymentAction: false,
      timestamp: Date.now(),
    },
    {
      status:
        result.success || result.skipped
          ? 200
          : 503,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

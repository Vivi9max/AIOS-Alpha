import "server-only";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  getSpaceMakeoverFollowup,
} from "@/lib/commercial/space-makeover-followup-agent";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function respond(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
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

export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  try {
    const { id } = await context.params;
    const followup = await getSpaceMakeoverFollowup(id);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_FOLLOWUP_READY",
      followup,
      externalMessageSent: false,
      automaticCustomerContact: false,
    });
  } catch (error) {
    const code =
      error instanceof Error
        ? error.message
        : "SPACE_MAKEOVER_FOLLOWUP_FAILED";

    if (
      code === "SPACE_MAKEOVER_FOLLOWUP_INVALID_ORDER_ID"
    ) {
      return respond(
        {
          success: false,
          code,
        },
        400,
      );
    }

    if (
      code === "SPACE_MAKEOVER_FOLLOWUP_ORDER_NOT_FOUND"
    ) {
      return respond(
        {
          success: false,
          code,
        },
        404,
      );
    }

    if (
      code.includes("REDIS") ||
      code.includes("STORAGE") ||
      code.includes("REVISION")
    ) {
      return respond(
        {
          success: false,
          code: "SPACE_MAKEOVER_FOLLOWUP_STORAGE_UNAVAILABLE",
          message:
            "持久化业务数据暂不可读取。Agent 未生成临时或猜测数据。",
        },
        503,
      );
    }

    return respond(
      {
        success: false,
        code: "SPACE_MAKEOVER_FOLLOWUP_FAILED",
        message: "交付跟进分析失败，请刷新后重试。",
      },
      500,
    );
  }
}

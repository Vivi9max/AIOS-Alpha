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

import {
  listSpaceMakeoverFollowupTasks,
  syncSpaceMakeoverFollowupTask,
  updateSpaceMakeoverFollowupTask,
} from "@/lib/commercial/space-makeover-followup-tasks";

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

function errorResponse(error: unknown) {
  const code =
    error instanceof Error
      ? error.message
      : "SPACE_MAKEOVER_FOLLOWUP_TASK_FAILED";

  if (code.includes("INVALID")) {
    return respond(
      { success: false, code },
      400,
    );
  }

  if (code.includes("NOT_FOUND")) {
    return respond(
      { success: false, code },
      404,
    );
  }

  if (
    code.includes("NOT_OPEN") ||
    code.includes("CONCURRENT_UPDATE")
  ) {
    return respond(
      { success: false, code },
      409,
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
        code: "SPACE_MAKEOVER_FOLLOWUP_TASK_STORAGE_UNAVAILABLE",
        message:
          "持久化任务暂不可用，系统没有使用临时数据替代。",
      },
      503,
    );
  }

  return respond(
    {
      success: false,
      code: "SPACE_MAKEOVER_FOLLOWUP_TASK_FAILED",
      message: "任务处理失败，请刷新后重试。",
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

    // 每次读取时先根据真实订单数据同步任务。
    const followup = await getSpaceMakeoverFollowup(id);

    await syncSpaceMakeoverFollowupTask(followup);

    const tasks =
      await listSpaceMakeoverFollowupTasks(id);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_FOLLOWUP_TASKS_READY",
      tasks,
      followup,
      automaticTaskSync: true,
      automaticCustomerContact: false,
      externalMessageSent: false,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const { id } = await context.params;

    let body: Record<string, unknown>;

    try {
      const parsed: unknown = await request.json();

      if (
        !parsed ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      ) {
        return respond(
          {
            success: false,
            code: "INVALID_REQUEST_BODY",
          },
          400,
        );
      }

      body = parsed as Record<string, unknown>;
    } catch {
      return respond(
        {
          success: false,
          code: "INVALID_REQUEST_BODY",
        },
        400,
      );
    }

    if (
      body.mode !== "complete" &&
      body.mode !== "dismiss"
    ) {
      return respond(
        {
          success: false,
          code: "INVALID_TASK_ACTION",
        },
        400,
      );
    }

    if (typeof body.taskId !== "string") {
      return respond(
        {
          success: false,
          code: "INVALID_TASK_ID",
        },
        400,
      );
    }

    if (
      body.outcomeNote !== undefined &&
      typeof body.outcomeNote !== "string"
    ) {
      return respond(
        {
          success: false,
          code: "INVALID_OUTCOME_NOTE",
        },
        400,
      );
    }

    const task = await updateSpaceMakeoverFollowupTask({
      orderId: id,
      taskId: body.taskId,
      action: body.mode,
      outcomeNote:
        typeof body.outcomeNote === "string"
          ? body.outcomeNote
          : "",
    });

    const tasks =
      await listSpaceMakeoverFollowupTasks(id);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_FOLLOWUP_TASK_UPDATED",
      task,
      tasks,
      externalMessageSent: false,
      automaticCustomerContact: false,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

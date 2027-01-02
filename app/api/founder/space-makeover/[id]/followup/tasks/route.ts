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
  getSpaceMakeoverFollowupTaskInsights,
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

/**
 * GET
 *
 * 1. 读取真实订单跟进状态。
 * 2. 自动同步持久化任务。
 * 3. 返回任务列表和运营统计。
 *
 * 只进行内部数据同步，不会联系客户。
 */
export async function GET(
  request: NextRequest,
  context: RouteContext,
) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const { id } = await context.params;

    // 根据真实订单状态自动同步跟进任务。
    const followup =
      await getSpaceMakeoverFollowup(id);

    await syncSpaceMakeoverFollowupTask(followup);

    // 获取当前任务列表。
    const tasks =
      await listSpaceMakeoverFollowupTasks(id);

    // 根据持久化任务计算运营统计。
    const insights =
      await getSpaceMakeoverFollowupTaskInsights(id);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_FOLLOWUP_TASKS_READY",

      tasks,
      followup,
      insights,

      automaticTaskSync: true,
      automaticInsights: true,

      automaticCustomerContact: false,
      externalMessageSent: false,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * POST
 *
 * 仅允许更新内部任务状态：
 * - complete：标记已处理。
 * - dismiss：标记不再跟进。
 *
 * 不执行客户消息发送、报价或收款。
 */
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

    // 更新任务状态。
    const task =
      await updateSpaceMakeoverFollowupTask({
        orderId: id,
        taskId: body.taskId,
        action: body.mode,
        outcomeNote:
          typeof body.outcomeNote === "string"
            ? body.outcomeNote
            : "",
      });

    // 返回更新后的任务列表。
    const tasks =
      await listSpaceMakeoverFollowupTasks(id);

    // 同步返回最新运营统计。
    const insights =
      await getSpaceMakeoverFollowupTaskInsights(id);

    return respond({
      success: true,
      code: "SPACE_MAKEOVER_FOLLOWUP_TASK_UPDATED",

      task,
      tasks,
      insights,

      automaticInsights: true,
      externalMessageSent: false,
      automaticCustomerContact: false,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

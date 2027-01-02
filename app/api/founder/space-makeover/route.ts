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
  createSpaceMakeoverRecord,
  getSpaceMakeoverHealth,
  getSpaceMakeoverStats,
  listSpaceMakeoverRecords,
  updateSpaceMakeoverRecord,
} from "@/lib/commercial/space-makeover-store";

import type {
  CreateSpaceMakeoverInput,
  UpdateSpaceMakeoverInput,
} from "@/lib/commercial/space-makeover-store";

import {
  assertSpaceMakeoverDesignAllowed,
  recordSpaceMakeoverManualPayment,
} from "@/lib/commercial/space-makeover-agent";

import {
  enqueueSpaceMakeoverFollowupJob,
} from "@/lib/commercial/space-makeover-followup-queue";

import {
  runControlPlaneCycle,
} from "@/lib/control-plane/engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function jsonError(
  code: string,
  message: string,
  status: number,
): NextResponse {
  return jsonResponse(
    {
      success: false,
      code,
      message,
      externalSideEffectExecuted: false,
    },
    status,
  );
}

function authorize(
  request: NextRequest,
): NextResponse | null {
  if (!isFounderConfigured()) {
    return jsonError(
      "FOUNDER_ACCESS_NOT_CONFIGURED",
      "Founder access is not configured.",
      503,
    );
  }

  if (!isFounderRequest(request)) {
    return jsonError(
      "FOUNDER_AUTH_REQUIRED",
      "Founder authentication required.",
      401,
    );
  }

  return null;
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function getErrorMessage(
  error: unknown,
): string {
  return error instanceof Error
    ? error.message
    : "Unknown space makeover error.";
}

function mapStoreError(
  error: unknown,
): NextResponse {
  const message = getErrorMessage(error);

  if (
    message === "SPACE_MAKEOVER_REDIS_REQUIRED" ||
    message === "SPACE_MAKEOVER_REDIS_UNAVAILABLE"
  ) {
    return jsonError(
      message,
      "Redis durable storage is required. No business record was accepted.",
      503,
    );
  }

  if (
    message === "SPACE_MAKEOVER_CONCURRENT_UPDATE"
  ) {
    return jsonError(
      message,
      "Concurrent updates prevented the save. Refresh and retry.",
      409,
    );
  }

  if (
    message === "SPACE_MAKEOVER_PAYMENT_EXCEEDS_QUOTE"
  ) {
    return jsonError(
      message,
      "Recorded payment cannot exceed the current quotation.",
      400,
    );
  }

  if (
    message.startsWith("SPACE_MAKEOVER_AGENT_")
  ) {
    return jsonError(
      message,
      "The Agent blocked this operation because quotation or payment conditions were not satisfied.",
      409,
    );
  }

  if (
    message.startsWith("SPACE_MAKEOVER_INVALID_")
  ) {
    return jsonError(
      message,
      "The submitted business record contains invalid fields.",
      400,
    );
  }

  if (
    message === "SPACE_MAKEOVER_RECORD_LIMIT"
  ) {
    return jsonError(
      message,
      "The maximum number of records has been reached.",
      409,
    );
  }

  if (
    message === "SPACE_MAKEOVER_STORAGE_CORRUPTED"
  ) {
    return jsonError(
      message,
      "Stored business data failed integrity validation. Writes were stopped.",
      500,
    );
  }

  if (
    message === "SPACE_MAKEOVER_RECORD_NOT_FOUND"
  ) {
    return jsonError(
      message,
      "The requested customer order does not exist.",
      404,
    );
  }

  return jsonError(
    "SPACE_MAKEOVER_INTERNAL_ERROR",
    "The space makeover operation failed.",
    500,
  );
}

/**
 * 订单写入成功后，将最新订单版本放入持久化队列。
 *
 * 队列失败不会伪装成订单写入失败：
 * 订单仍然保留，并通过 warning 和日志暴露问题。
 *
 * 这里只执行内部任务，不联系客户、不修改报价、
 * 不执行收费或退款。
 */
async function enqueueAndProcessOrder(
  order: {
    id: string;
    updatedAt: number;
  },
): Promise<Record<string, unknown>> {
  try {
    const queued =
      await enqueueSpaceMakeoverFollowupJob({
        orderId: order.id,
        eventVersion: order.updatedAt,
      });

    const execution =
      await runControlPlaneCycle({
        trigger: "event",
        limit: 1,
      });

    return {
      enqueued: queued.enqueued,
      jobId: queued.jobId,
      execution,
      warning: execution.success
        ? null
        : execution.skipped
          ? "CONTROL_PLANE_BUSY"
          : "CONTROL_PLANE_EXECUTION_FAILED",
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown Control Plane enqueue error";

    console.error(
      "[SPACE_MAKEOVER_CONTROL_PLANE_EVENT_FAILED]",
      {
        orderId: order.id,
        updatedAt: order.updatedAt,
        error: message,
        timestamp: Date.now(),
      },
    );

    return {
      enqueued: false,
      jobId: null,
      execution: null,
      warning: "CONTROL_PLANE_EVENT_FAILED",
    };
  }
}

export async function GET(
  request: NextRequest,
) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  try {
    const health = await getSpaceMakeoverHealth();

    if (!health.success) {
      return jsonResponse(
        {
          success: false,
          code: "SPACE_MAKEOVER_STORAGE_NOT_READY",
          message:
            "Redis durable storage is required before customer records can be read or written.",
          health,
          records: [],
          stats: null,
        },
        503,
      );
    }

    const mode =
      request.nextUrl.searchParams.get("mode");

    if (mode === "health") {
      return jsonResponse({
        success: true,
        code: "SPACE_MAKEOVER_STORAGE_READY",
        health,
      });
    }

    const [records, stats] = await Promise.all([
      listSpaceMakeoverRecords(),
      getSpaceMakeoverStats(),
    ]);

    return jsonResponse({
      success: true,
      code: "SPACE_MAKEOVER_RECORDS_LISTED",
      version: "0.11.5",
      health,
      records,
      stats,
      count: records.length,
      paymentVerification: "MANUAL_ENTRY_ONLY",
      agentWorkflow: true,
      incrementalFollowupQueue: true,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return mapStoreError(error);
  }
}

export async function POST(
  request: NextRequest,
) {
  const authError = authorize(request);

  if (authError) {
    return authError;
  }

  const contentLength = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > 20000
  ) {
    return jsonError(
      "SPACE_MAKEOVER_REQUEST_TOO_LARGE",
      "Request body exceeds the 20 KB limit.",
      413,
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return jsonError(
      "SPACE_MAKEOVER_INVALID_JSON",
      "Request body must be valid JSON.",
      400,
    );
  }

  if (!isRecord(body)) {
    return jsonError(
      "SPACE_MAKEOVER_INVALID_BODY",
      "Request body must be a JSON object.",
      400,
    );
  }

  const mode =
    typeof body.mode === "string"
      ? body.mode
      : "";

  try {
    const health = await getSpaceMakeoverHealth();

    if (!health.success) {
      return jsonResponse(
        {
          success: false,
          code: "SPACE_MAKEOVER_STORAGE_NOT_READY",
          message:
            "Redis durable storage is required. No customer or order data was written.",
          health,
        },
        503,
      );
    }

    if (mode === "create") {
      if (!isRecord(body.input)) {
        return jsonError(
          "SPACE_MAKEOVER_INPUT_REQUIRED",
          "The input field must be a JSON object.",
          400,
        );
      }

      const record =
        await createSpaceMakeoverRecord(
          body.input as unknown as CreateSpaceMakeoverInput,
        );

      const automationQueue =
        await enqueueAndProcessOrder({
          id: record.id,
          updatedAt: record.updatedAt,
        });

      return jsonResponse(
        {
          success: true,
          code: "SPACE_MAKEOVER_RECORD_CREATED",
          record,
          automationQueue,
          paymentVerification: "NOT_PAID",
          externalSideEffectExecuted: false,
        },
        201,
      );
    }

    if (mode === "update") {
      const id =
        typeof body.id === "string"
          ? body.id.trim()
          : "";

      if (!id || !isRecord(body.updates)) {
        return jsonError(
          "SPACE_MAKEOVER_UPDATE_INPUT_REQUIRED",
          "A record id and updates object are required.",
          400,
        );
      }

      const updates =
        body.updates as unknown as UpdateSpaceMakeoverInput;

      let record;

      if (updates.paidAmountFen !== undefined) {
        const paymentResult =
          await recordSpaceMakeoverManualPayment(
            id,
            updates.paidAmountFen,
            updates.paymentNote ?? "",
          );

        record = paymentResult.order;

        const automationQueue =
          await enqueueAndProcessOrder({
            id: record.id,
            updatedAt: record.updatedAt,
          });

        return jsonResponse({
          success: true,
          code: "SPACE_MAKEOVER_PAYMENT_RECORDED",
          record,
          automationQueue,
          paymentVerification: "MANUALLY_VERIFIED",
          paymentVerified: paymentResult.paymentVerified,
          designMayStart: paymentResult.canStartDesign,
          paymentRequiredFen:
            paymentResult.paymentRequiredFen,
          externalSideEffectExecuted: false,
        });
      }

      if (
        updates.stage === "in-progress" ||
        updates.stage === "review" ||
        updates.stage === "delivered"
      ) {
        await assertSpaceMakeoverDesignAllowed(id);
      }

      record = await updateSpaceMakeoverRecord(
        id,
        updates,
      );

      if (!record) {
        return jsonError(
          "SPACE_MAKEOVER_RECORD_NOT_FOUND",
          "The requested record does not exist.",
          404,
        );
      }

      const automationQueue =
        await enqueueAndProcessOrder({
          id: record.id,
          updatedAt: record.updatedAt,
        });

      return jsonResponse({
        success: true,
        code: "SPACE_MAKEOVER_RECORD_UPDATED",
        record,
        automationQueue,
        paymentVerification: "MANUAL_ENTRY_ONLY",
        externalSideEffectExecuted: false,
      });
    }

    return jsonError(
      "SPACE_MAKEOVER_UNKNOWN_MODE",
      "Supported modes are create and update.",
      400,
    );
  } catch (error) {
    return mapStoreError(error);
  }
}

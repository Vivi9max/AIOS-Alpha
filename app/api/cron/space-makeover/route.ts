import "server-only";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  listSpaceMakeoverRecords,
} from "@/lib/commercial/space-makeover-store";

import {
  getSpaceMakeoverFollowup,
} from "@/lib/commercial/space-makeover-followup-agent";

import {
  syncSpaceMakeoverFollowupTask,
} from "@/lib/commercial/space-makeover-followup-tasks";

import {
  generateSpaceMakeoverLearningCandidates,
} from "@/lib/commercial/space-makeover-learning";

import {
  getSpaceMakeoverFollowupOperationsInsights,
} from "@/lib/commercial/space-makeover-followup-insights";

import {
  recordSpaceMakeoverAutomationRun,
  getSpaceMakeoverRuntimeReadiness,
  type SpaceMakeoverAutomationRunOutcome,
} from "@/lib/commercial/space-makeover-runtime-readiness";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CONCURRENCY = 3;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();

  if (!secret) return false;

  return (
    request.headers.get("authorization") ===
    `Bearer ${secret}`
  );
}

function response(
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

async function recordRunSafely(input: {
  outcome: SpaceMakeoverAutomationRunOutcome;
  orderCount: number;
  processedCount: number;
  failedCount: number;
  openTaskCount?: number | null;
  durationMs: number;
}) {
  try {
    await recordSpaceMakeoverAutomationRun(input);
    return true;
  } catch (error) {
    console.error(
      "[SPACE_MAKEOVER_RUNTIME_TELEMETRY_FAILED]",
      {
        error:
          error instanceof Error
            ? error.message
            : "Unknown telemetry error",
        timestamp: Date.now(),
      },
    );

    // 运行遥测故障不能覆盖真实订单同步结果。
    return false;
  }
}

/**
 * 有限并发处理订单。
 *
 * 每个订单独立失败记录，不因单笔订单异常
 * 而丢失其他订单已经完成的同步结果。
 */
async function syncOrders(
  orderIds: string[],
): Promise<{
  processed: number;
  failed: number;
}> {
  let cursor = 0;
  let processed = 0;
  let failed = 0;

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;

      if (index >= orderIds.length) return;

      const orderId = orderIds[index];

      try {
        const followup =
          await getSpaceMakeoverFollowup(orderId);

        await syncSpaceMakeoverFollowupTask(followup);

        processed += 1;
      } catch (error) {
        failed += 1;

        console.error(
          "[SPACE_MAKEOVER_CRON_ORDER_FAILED]",
          {
            orderId,
            error:
              error instanceof Error
                ? error.message
                : "Unknown order sync error",
            timestamp: Date.now(),
          },
        );
      }
    }
  }

  await Promise.all(
    Array.from(
      {
        length: Math.min(
          CONCURRENCY,
          orderIds.length,
        ),
      },
      () => worker(),
    ),
  );

  return { processed, failed };
}

/**
 * Vercel Cron entry.
 *
 * 自动同步订单跟进任务及学习候选，
 * 同时记录运行指标并判断是否需要评估
 * 更及时的事件驱动运行架构。
 *
 * 不发送外部消息，不修改报价或财务数据，
 * 不自动增加调度频率或付费资源。
 */
export async function GET(request: NextRequest) {
  const startedAt = Date.now();

  if (!authorized(request)) {
    return response(
      {
        success: false,
        code: "SPACE_MAKEOVER_CRON_UNAUTHORIZED",
      },
      401,
    );
  }

  let orderCount = 0;
  let processedCount = 0;
  let failedCount = 0;

  try {
    const orders = await listSpaceMakeoverRecords();

    const orderIds = orders.map((order) => order.id);
    orderCount = orderIds.length;

    const syncResult = await syncOrders(orderIds);

    processedCount = syncResult.processed;
    failedCount = syncResult.failed;

    // 任何订单同步失败时，不宣称本轮完整成功。
    if (syncResult.failed > 0) {
      const durationMs = Date.now() - startedAt;

      await recordRunSafely({
        outcome: "partial_failure",
        orderCount,
        processedCount,
        failedCount,
        durationMs,
      });

      console.error(
        "[SPACE_MAKEOVER_CRON_PARTIAL_FAILURE]",
        {
          orderCount,
          processed: processedCount,
          failed: failedCount,
          durationMs,
        },
      );

      return response(
        {
          success: false,
          code: "SPACE_MAKEOVER_CRON_ORDER_SYNC_PARTIAL",
          orderCount,
          processed: processedCount,
          failed: failedCount,
          retryOnNextSchedule: true,
          externalMessageSent: false,
          durationMs,
          timestamp: Date.now(),
        },
        503,
      );
    }

    // 所有订单任务同步成功后，生成学习候选。
    const learning =
      await generateSpaceMakeoverLearningCandidates();

    const followupOperations =
      await getSpaceMakeoverFollowupOperationsInsights();

    const durationMs = Date.now() - startedAt;

    await recordRunSafely({
      outcome: "success",
      orderCount,
      processedCount,
      failedCount: 0,
      openTaskCount: followupOperations.openCount,
      durationMs,
    });

    let runtimeReadiness = null;

    try {
      runtimeReadiness =
        await getSpaceMakeoverRuntimeReadiness();
    } catch (error) {
      console.error(
        "[SPACE_MAKEOVER_RUNTIME_READINESS_UNAVAILABLE]",
        {
          error:
            error instanceof Error
              ? error.message
              : "Unknown readiness error",
          timestamp: Date.now(),
        },
      );
    }

    console.info(
      "[SPACE_MAKEOVER_CRON_COMPLETED]",
      {
        orderCount,
        processed: processedCount,
        generatedCandidates: learning.generatedCount,
        addedCandidates: learning.addedCount,
        refreshedCandidates: learning.refreshedCount,
        durationMs,
        timestamp: Date.now(),
      },
    );

    return response({
      success: true,
      code: "SPACE_MAKEOVER_CRON_COMPLETED",

      orderCount,
      processed: processedCount,
      failed: 0,

      learning: {
        generatedCount: learning.generatedCount,
        addedCount: learning.addedCount,
        refreshedCount: learning.refreshedCount,
        existingCount: learning.existingCount,
        autoActivatedCount: 0,
        observationCount: learning.observationCount,
      },

      followupOperations,
      runtimeReadiness,

      automaticTaskSync: true,
      automaticLearningAnalysis: true,
      automaticRuntimeMonitoring: true,
      automaticActivation: false,

      externalMessageSent: false,
      automaticCustomerContact: false,
      automaticPaymentAction: false,
      automaticScheduleUpgrade: false,
      automaticPaidResourceProvisioning: false,

      durationMs,
      timestamp: Date.now(),
    });
  } catch (error) {
    const durationMs = Date.now() - startedAt;

    const message =
      error instanceof Error
        ? error.message
        : "Unknown automation error";

    await recordRunSafely({
      outcome: "failed",
      orderCount,
      processedCount,
      failedCount: Math.max(1, failedCount),
      durationMs,
    });

    console.error(
      "[SPACE_MAKEOVER_CRON_FAILED]",
      {
        error: message,
        durationMs,
        timestamp: Date.now(),
      },
    );

    return response(
      {
        success: false,
        code: "SPACE_MAKEOVER_CRON_FAILED",
        message: "后台同步或学习生成失败，请检查运行日志。",
        durationMs,
        timestamp: Date.now(),
      },
      503,
    );
  }
}

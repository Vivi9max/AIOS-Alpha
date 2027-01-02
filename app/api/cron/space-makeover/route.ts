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
 * 自动同步订单跟进任务及学习候选。
 * 不发送外部消息，不修改报价或财务数据。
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

  try {
    const orders = await listSpaceMakeoverRecords();

    const orderIds = orders.map((order) => order.id);

    const syncResult = await syncOrders(orderIds);

    // 任何订单同步失败时，不宣称本轮完整成功。
    // 下次调度会再次安全同步，已有任务通过指纹去重。
    if (syncResult.failed > 0) {
      console.error(
        "[SPACE_MAKEOVER_CRON_PARTIAL_FAILURE]",
        {
          orderCount: orderIds.length,
          processed: syncResult.processed,
          failed: syncResult.failed,
          durationMs: Date.now() - startedAt,
        },
      );

      return response(
        {
          success: false,
          code: "SPACE_MAKEOVER_CRON_ORDER_SYNC_PARTIAL",
          orderCount: orderIds.length,
          processed: syncResult.processed,
          failed: syncResult.failed,
          retryOnNextSchedule: true,
          externalMessageSent: false,
          durationMs: Date.now() - startedAt,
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

    console.info(
      "[SPACE_MAKEOVER_CRON_COMPLETED]",
      {
        orderCount: orderIds.length,
        processed: syncResult.processed,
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

      orderCount: orderIds.length,
      processed: syncResult.processed,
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

      automaticTaskSync: true,
      automaticLearningAnalysis: true,
      automaticActivation: false,

      externalMessageSent: false,
      automaticCustomerContact: false,
      automaticPaymentAction: false,

      durationMs,
      timestamp: Date.now(),
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown automation error";

    console.error(
      "[SPACE_MAKEOVER_CRON_FAILED]",
      {
        error: message,
        durationMs: Date.now() - startedAt,
        timestamp: Date.now(),
      },
    );

    return response(
      {
        success: false,
        code: "SPACE_MAKEOVER_CRON_FAILED",
        message: "后台同步或学习生成失败，请检查运行日志。",
        durationMs: Date.now() - startedAt,
        timestamp: Date.now(),
      },
      503,
    );
  }
}

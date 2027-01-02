import "server-only";

import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  processSpaceMakeoverFollowupQueue,
  getSpaceMakeoverFollowupQueueInsights,
} from "@/lib/commercial/space-makeover-followup-queue";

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

import {
  acquireSpaceMakeoverCronLease,
  renewSpaceMakeoverCronLease,
  releaseSpaceMakeoverCronLease,
  type SpaceMakeoverCronLease,
} from "@/lib/commercial/space-makeover-cron-lock";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const QUEUE_BATCH_LIMIT = 60;
const QUEUE_CONCURRENCY = 3;
const LEASE_RENEW_INTERVAL_MS = 60 * 1000;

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

    return false;
  }
}

function startLeaseHeartbeat(
  initialLease: SpaceMakeoverCronLease,
) {
  let currentLease = initialLease;
  let lost = false;
  let renewalInFlight = false;
  let lastRenewedAt = Date.now();
  let lastError: string | null = null;

  const timer = setInterval(async () => {
    if (lost || renewalInFlight) return;

    renewalInFlight = true;

    try {
      const renewed =
        await renewSpaceMakeoverCronLease(currentLease);

      if (!renewed) {
        lost = true;
        lastError = "LEASE_OWNERSHIP_LOST";

        console.error(
          "[SPACE_MAKEOVER_CRON_LEASE_LOST]",
          {
            timestamp: Date.now(),
          },
        );

        return;
      }

      currentLease = renewed;
      lastRenewedAt = Date.now();
      lastError = null;
    } catch (error) {
      lost = true;
      lastError =
        error instanceof Error
          ? error.message
          : "Unknown lease renewal error";

      console.error(
        "[SPACE_MAKEOVER_CRON_LEASE_RENEW_FAILED]",
        {
          error: lastError,
          timestamp: Date.now(),
        },
      );
    } finally {
      renewalInFlight = false;
    }
  }, LEASE_RENEW_INTERVAL_MS);

  return {
    isLost: () => lost,
    getLastRenewedAt: () => lastRenewedAt,
    getError: () => lastError,
    stop: () => clearInterval(timer),
  };
}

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

  let lease: SpaceMakeoverCronLease | null = null;

  try {
    lease = await acquireSpaceMakeoverCronLease();
  } catch (error) {
    console.error(
      "[SPACE_MAKEOVER_CRON_LOCK_UNAVAILABLE]",
      {
        error:
          error instanceof Error
            ? error.message
            : "Unknown lock error",
        timestamp: Date.now(),
      },
    );

    return response(
      {
        success: false,
        code: "SPACE_MAKEOVER_CRON_LOCK_UNAVAILABLE",
        message: "无法确认后台执行锁状态，本轮任务已安全停止。",
      },
      503,
    );
  }

  if (!lease) {
    return response(
      {
        success: true,
        code: "SPACE_MAKEOVER_CRON_ALREADY_RUNNING",
        skipped: true,
        retryOnNextSchedule: true,
        externalMessageSent: false,
      },
      202,
    );
  }

  const heartbeat = startLeaseHeartbeat(lease);

  let orderCount = 0;
  let processedCount = 0;
  let failedCount = 0;

  try {
    if (heartbeat.isLost()) {
      throw new Error("SPACE_MAKEOVER_CRON_LEASE_LOST");
    }

    /**
     * 增量执行：
     * 不再读取全部订单并逐笔重新计算。
     * 新订单由 Founder API 即时入队；
     * 失败任务通过队列租约和退避机制恢复。
     */
    const queueExecution =
      await processSpaceMakeoverFollowupQueue({
        limit: QUEUE_BATCH_LIMIT,
        concurrency: QUEUE_CONCURRENCY,
      });

    orderCount = queueExecution.claimed;
    processedCount = queueExecution.processed;
    failedCount =
      queueExecution.failed +
      queueExecution.deadLettered;

    if (heartbeat.isLost()) {
      const durationMs = Date.now() - startedAt;

      await recordRunSafely({
        outcome: "partial_failure",
        orderCount,
        processedCount,
        failedCount: Math.max(1, failedCount),
        durationMs,
      });

      return response(
        {
          success: false,
          code: "SPACE_MAKEOVER_CRON_LEASE_LOST",
          message:
            "执行租约续期失败。本轮不再启动新的队列批次，未完成任务等待队列租约到期后恢复。",
          orderCount,
          processed: processedCount,
          failed: failedCount,
          queueExecution,
          leaseRenewalFailed: true,
          lastLeaseError: heartbeat.getError(),
          externalMessageSent: false,
          durationMs,
          timestamp: Date.now(),
        },
        503,
      );
    }

    const queueInsights =
      await getSpaceMakeoverFollowupQueueInsights();

    if (failedCount > 0) {
      const durationMs = Date.now() - startedAt;

      await recordRunSafely({
        outcome: "partial_failure",
        orderCount,
        processedCount,
        failedCount,
        durationMs,
      });

      return response(
        {
          success: false,
          code: "SPACE_MAKEOVER_CRON_QUEUE_PARTIAL",
          orderCount,
          processed: processedCount,
          failed: failedCount,
          queueExecution,
          queueInsights,
          retryOnNextSchedule: true,
          externalMessageSent: false,
          durationMs,
          timestamp: Date.now(),
        },
        503,
      );
    }

    if (heartbeat.isLost()) {
      throw new Error("SPACE_MAKEOVER_CRON_LEASE_LOST");
    }

    /**
     * 只有队列批次正常完成后才生成学习候选。
     * 学习候选仍然需要人工批准，不自动成为正式知识。
     */
    const learning =
      await generateSpaceMakeoverLearningCandidates();

    if (heartbeat.isLost()) {
      throw new Error("SPACE_MAKEOVER_CRON_LEASE_LOST");
    }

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
        claimed: queueExecution.claimed,
        processed: queueExecution.processed,
        remaining: queueExecution.remaining,
        deadLettered: queueExecution.deadLettered,
        generatedCandidates: learning.generatedCount,
        addedCandidates: learning.addedCount,
        refreshedCandidates: learning.refreshedCount,
        durationMs,
        lastLeaseRenewedAt: heartbeat.getLastRenewedAt(),
        timestamp: Date.now(),
      },
    );

    return response({
      success: true,
      code: "SPACE_MAKEOVER_CRON_COMPLETED",

      orderCount,
      processed: processedCount,
      failed: 0,

      queueExecution,
      queueInsights,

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
      incrementalQueueExecution: true,
      automaticLearningAnalysis: true,
      automaticRuntimeMonitoring: true,
      automaticActivation: false,

      leaseRenewal: {
        enabled: true,
        intervalMs: LEASE_RENEW_INTERVAL_MS,
        lastRenewedAt: heartbeat.getLastRenewedAt(),
      },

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
        message: "后台队列同步或学习生成失败，请检查运行日志。",
        leaseLost: heartbeat.isLost(),
        lastLeaseError: heartbeat.getError(),
        durationMs,
        timestamp: Date.now(),
      },
      503,
    );
  } finally {
    heartbeat.stop();

    try {
      await releaseSpaceMakeoverCronLease(lease);
    } catch (error) {
      console.error(
        "[SPACE_MAKEOVER_CRON_LOCK_RELEASE_FAILED]",
        {
          error:
            error instanceof Error
              ? error.message
              : "Unknown lock release error",
          timestamp: Date.now(),
        },
      );
    }
  }
}

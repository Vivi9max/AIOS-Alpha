import "server-only";

import { randomUUID } from "node:crypto";

import { storage } from "@/lib/server-storage";

import {
  backfillSpaceMakeoverFollowupQueue,
  processSpaceMakeoverFollowupQueue,
  getSpaceMakeoverFollowupQueueInsights,
  type SpaceMakeoverQueueBackfillResult,
  type SpaceMakeoverQueueRunResult,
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

const STATE_KEY = "aios:control-plane:v1";
const LEASE_KEY = "aios:control-plane:v1:lease";

const MAX_RUN_HISTORY = 50;
const MAX_CAS_ATTEMPTS = 8;
const LEASE_DURATION_MS = 8 * 60 * 1000;

export type ControlPlaneTrigger =
  | "event"
  | "cron"
  | "manual";

export interface ControlPlaneRun {
  id: string;
  trigger: ControlPlaneTrigger;
  outcome: SpaceMakeoverAutomationRunOutcome;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  claimed: number;
  processed: number;
  failed: number;
  deadLettered: number;
  remaining: number;
  backfill: SpaceMakeoverQueueBackfillResult | null;
  error: string | null;
}

interface ControlPlaneState {
  revision: number;
  runs: ControlPlaneRun[];
  updatedAt: number;
}

interface LeaseState {
  revision: number;
  token: string | null;
  expiresAt: number;
  updatedAt: number;
}

export interface ControlPlaneLease {
  token: string;
  expiresAt: number;
}

export const CONTROL_PLANE_SERVICES = [
  {
    id: "space-makeover.followup",
    name: "Space Makeover 订单跟进",
    status: "enabled",
    triggerMode: "event + scheduled reconciliation",
    schedule: "57 3 * * *",
    scheduleTimezone: "UTC",
    description:
      "处理订单事件、历史订单迁移、跟进任务同步和学习分析。",
    safetyBoundary:
      "内部任务自动执行；不自动联系客户、报价、收款或退款。",
  },
] as const;

function emptyState(): ControlPlaneState {
  return {
    revision: 0,
    runs: [],
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): ControlPlaneState {
  if (value === null) {
    return emptyState();
  }

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error("CONTROL_PLANE_STATE_CORRUPTED");
  }

  const item = value as Partial<ControlPlaneState>;

  if (
    !Number.isSafeInteger(item.revision) ||
    (item.revision ?? -1) < 1 ||
    !Array.isArray(item.runs)
  ) {
    throw new Error("CONTROL_PLANE_STATE_CORRUPTED");
  }

  return {
    revision: item.revision as number,
    runs: item.runs
      .filter(
        (run): run is ControlPlaneRun =>
          Boolean(
            run &&
            typeof run === "object" &&
            typeof run.id === "string" &&
            typeof run.startedAt === "number" &&
            typeof run.finishedAt === "number",
          ),
      )
      .slice(-MAX_RUN_HISTORY),
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
  };
}

function normalizeLease(value: unknown): LeaseState {
  if (value === null) {
    return {
      revision: 0,
      token: null,
      expiresAt: 0,
      updatedAt: Date.now(),
    };
  }

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error("CONTROL_PLANE_LEASE_CORRUPTED");
  }

  const item = value as Partial<LeaseState>;

  if (
    !Number.isSafeInteger(item.revision) ||
    (item.revision ?? -1) < 1 ||
    !Number.isFinite(item.expiresAt) ||
    (typeof item.token !== "string" && item.token !== null)
  ) {
    throw new Error("CONTROL_PLANE_LEASE_CORRUPTED");
  }

  return {
    revision: item.revision as number,
    token: item.token ?? null,
    expiresAt: item.expiresAt as number,
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error("CONTROL_PLANE_REDIS_REQUIRED");
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error("CONTROL_PLANE_REDIS_UNAVAILABLE");
  }
}

async function readState(): Promise<ControlPlaneState> {
  await assertReady();

  return normalizeState(
    await storage.get<unknown>(STATE_KEY),
  );
}

async function mutateState(
  mutate: (current: ControlPlaneState) => ControlPlaneState,
): Promise<ControlPlaneState> {
  await assertReady();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = await readState();
    const changed = mutate(current);

    if (changed === current) {
      return current;
    }

    const next: ControlPlaneState = {
      ...changed,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved = await storage.compareAndSetRevision(
      STATE_KEY,
      current.revision,
      next,
    );

    if (saved) {
      return next;
    }
  }

  throw new Error("CONTROL_PLANE_STATE_CONCURRENT_UPDATE");
}

async function appendRun(run: ControlPlaneRun): Promise<void> {
  await mutateState((current) => ({
    ...current,
    runs: [
      ...current.runs,
      run,
    ].slice(-MAX_RUN_HISTORY),
  }));
}

async function acquireLease(): Promise<ControlPlaneLease | null> {
  await assertReady();

  const token = randomUUID();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = normalizeLease(
      await storage.get<unknown>(LEASE_KEY),
    );

    const now = Date.now();

    if (current.token && current.expiresAt > now) {
      return null;
    }

    const next: LeaseState = {
      revision: current.revision + 1,
      token,
      expiresAt: now + LEASE_DURATION_MS,
      updatedAt: now,
    };

    const saved = await storage.compareAndSetRevision(
      LEASE_KEY,
      current.revision,
      next,
    );

    if (saved) {
      return {
        token,
        expiresAt: next.expiresAt,
      };
    }
  }

  throw new Error("CONTROL_PLANE_LEASE_CONCURRENT_UPDATE");
}

async function releaseLease(
  lease: ControlPlaneLease,
): Promise<boolean> {
  await assertReady();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = normalizeLease(
      await storage.get<unknown>(LEASE_KEY),
    );

    if (current.token !== lease.token) {
      return false;
    }

    const next: LeaseState = {
      revision: current.revision + 1,
      token: null,
      expiresAt: 0,
      updatedAt: Date.now(),
    };

    const saved = await storage.compareAndSetRevision(
      LEASE_KEY,
      current.revision,
      next,
    );

    if (saved) {
      return true;
    }
  }

  throw new Error("CONTROL_PLANE_LEASE_RELEASE_CONFLICT");
}

function errorMessage(error: unknown): string {
  return (
    error instanceof Error
      ? error.message
      : "Unknown Control Plane execution error."
  ).slice(0, 500);
}

export async function runControlPlaneCycle(
  options: {
    trigger: ControlPlaneTrigger;
    limit?: number;
  },
) {
  const startedAt = Date.now();
  const runId = `cpr-${randomUUID()}`;

  let lease: ControlPlaneLease | null = null;

  try {
    lease = await acquireLease();
  } catch (error) {
    return {
      success: false,
      skipped: false,
      code: "CONTROL_PLANE_LOCK_UNAVAILABLE",
      error: errorMessage(error),
      run: null,
    };
  }

  if (!lease) {
    return {
      success: true,
      skipped: true,
      code: "CONTROL_PLANE_ALREADY_RUNNING",
      message:
        "已有执行实例持有统一调度租约，本次不重复执行。",
      run: null,
    };
  }

  let backfill: SpaceMakeoverQueueBackfillResult | null = null;
  let queueExecution: SpaceMakeoverQueueRunResult | null = null;

  try {
    /**
     * 订单事件只处理刚刚入队的增量任务。
     * Cron / Founder 手动运行负责历史迁移。
     */
    if (options.trigger !== "event") {
      backfill = await backfillSpaceMakeoverFollowupQueue({
        batchSize: 100,
      });
    }

    const defaultLimit =
      options.trigger === "event" ? 1 : 60;

    const limit = Math.min(
      60,
      Math.max(
        1,
        Math.floor(options.limit ?? defaultLimit),
      ),
    );

    queueExecution =
      await processSpaceMakeoverFollowupQueue({
        limit,
        concurrency: options.trigger === "event" ? 1 : 3,
      });

    const failed =
      queueExecution.failed +
      queueExecution.deadLettered;

    let learning = null;
    let followupOperations = null;

    /**
     * 只在定时或人工完整运行时执行跨订单分析。
     * 事件触发保持轻量，不在每次订单更新时重复分析。
     */
    if (
      options.trigger !== "event" &&
      failed === 0
    ) {
      learning =
        await generateSpaceMakeoverLearningCandidates();

      followupOperations =
        await getSpaceMakeoverFollowupOperationsInsights();
    }

    const outcome: SpaceMakeoverAutomationRunOutcome =
      failed > 0
        ? "partial_failure"
        : "success";

    const durationMs = Date.now() - startedAt;

    try {
      await recordSpaceMakeoverAutomationRun({
        outcome,
        orderCount: queueExecution.claimed,
        processedCount: queueExecution.processed,
        failedCount: failed,
        openTaskCount:
          followupOperations?.openCount ?? null,
        durationMs,
      });
    } catch (error) {
      console.error(
        "[CONTROL_PLANE_BUSINESS_TELEMETRY_FAILED]",
        errorMessage(error),
      );
    }

    const run: ControlPlaneRun = {
      id: runId,
      trigger: options.trigger,
      outcome,
      startedAt,
      finishedAt: Date.now(),
      durationMs,
      claimed: queueExecution.claimed,
      processed: queueExecution.processed,
      failed: queueExecution.failed,
      deadLettered: queueExecution.deadLettered,
      remaining: queueExecution.remaining,
      backfill,
      error: null,
    };

    await appendRun(run);

    let runtimeReadiness = null;

    try {
      runtimeReadiness =
        await getSpaceMakeoverRuntimeReadiness();
    } catch (error) {
      console.error(
        "[CONTROL_PLANE_READINESS_READ_FAILED]",
        errorMessage(error),
      );
    }

    const queueInsights =
      await getSpaceMakeoverFollowupQueueInsights();

    return {
      success: outcome === "success",
      skipped: false,
      code:
        outcome === "success"
          ? "CONTROL_PLANE_RUN_COMPLETED"
          : "CONTROL_PLANE_RUN_PARTIAL_FAILURE",
      run,
      backfill,
      queueExecution,
      queueInsights,
      learning,
      followupOperations,
      runtimeReadiness,
      externalSideEffectExecuted: false,
    };
  } catch (error) {
    const message = errorMessage(error);
    const durationMs = Date.now() - startedAt;

    try {
      await recordSpaceMakeoverAutomationRun({
        outcome: "failed",
        orderCount: queueExecution?.claimed ?? 0,
        processedCount: queueExecution?.processed ?? 0,
        failedCount: Math.max(
          1,
          queueExecution?.failed ?? 0,
        ),
        durationMs,
      });
    } catch {
      // Preserve the original execution failure.
    }

    const run: ControlPlaneRun = {
      id: runId,
      trigger: options.trigger,
      outcome: "failed",
      startedAt,
      finishedAt: Date.now(),
      durationMs,
      claimed: queueExecution?.claimed ?? 0,
      processed: queueExecution?.processed ?? 0,
      failed: queueExecution?.failed ?? 1,
      deadLettered: queueExecution?.deadLettered ?? 0,
      remaining: queueExecution?.remaining ?? 0,
      backfill,
      error: message,
    };

    try {
      await appendRun(run);
    } catch (persistError) {
      console.error(
        "[CONTROL_PLANE_RUN_RECORD_FAILED]",
        errorMessage(persistError),
      );
    }

    return {
      success: false,
      skipped: false,
      code: "CONTROL_PLANE_RUN_FAILED",
      error: message,
      run,
      externalSideEffectExecuted: false,
    };
  } finally {
    try {
      await releaseLease(lease);
    } catch (error) {
      console.error(
        "[CONTROL_PLANE_LEASE_RELEASE_FAILED]",
        errorMessage(error),
      );
    }
  }
}

export async function getControlPlaneSnapshot() {
  const health = await storage.health();

  if (
    storage.mode !== "redis" ||
    !health.success ||
    health.mode !== "redis"
  ) {
    return {
      ready: false,
      status: "storage_unavailable",
      storage: {
        ...health,
        mode: storage.mode,
      },
      services: CONTROL_PLANE_SERVICES,
      state: null,
      queue: null,
      runtimeReadiness: null,
      generatedAt: Date.now(),
    };
  }

  const [
    state,
    queue,
    runtimeReadiness,
  ] = await Promise.all([
    readState(),
    getSpaceMakeoverFollowupQueueInsights(),
    getSpaceMakeoverRuntimeReadiness().catch(() => null),
  ]);

  const latestRun =
    state.runs[state.runs.length - 1] ?? null;

  const status =
    queue.deadLettered > 0 ||
    latestRun?.outcome === "failed" ||
    latestRun?.outcome === "partial_failure"
      ? "attention"
      : "operational";

  return {
    ready: true,
    status,
    storage: {
      mode: storage.mode,
      success: health.success,
    },
    services: CONTROL_PLANE_SERVICES,
    state: {
      revision: state.revision,
      totalRuns: state.runs.length,
      latestRun,
      runs: [...state.runs].reverse(),
      updatedAt: state.updatedAt,
    },
    queue,
    runtimeReadiness,
    generatedAt: Date.now(),
  };
}

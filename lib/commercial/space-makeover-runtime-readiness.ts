import "server-only";

import { storage } from "@/lib/server-storage";

export type SpaceMakeoverAutomationRunOutcome =
  | "success"
  | "partial_failure"
  | "failed";

export interface SpaceMakeoverAutomationRun {
  id: string;
  outcome: SpaceMakeoverAutomationRunOutcome;
  orderCount: number;
  processedCount: number;
  failedCount: number;
  openTaskCount: number | null;
  durationMs: number;
  timestamp: number;
}

interface RuntimeState {
  revision: number;
  runs: SpaceMakeoverAutomationRun[];
  updatedAt: number;
}

export interface SpaceMakeoverRuntimeReadiness {
  available: boolean;
  currentMode: "scheduled";
  recommendation:
    | "collecting_data"
    | "stable"
    | "monitor"
    | "evaluate_event_driven"
    | "investigate_failures";
  realtimeUpgradeRecommended: boolean;
  sampleCount: number;
  recentFailureCount: number;
  latestRun: SpaceMakeoverAutomationRun | null;
  metrics: {
    latestOrderCount: number;
    latestOpenTaskCount: number | null;
    latestDurationMs: number | null;
    averageDurationMs: number | null;
  };
  reasons: string[];
  nextAction: string;
  generatedAt: number;
}

const STORAGE_KEY =
  "aios:founder:space-makeover:runtime-readiness";

const MAX_RUNS = 30;
const MAX_CAS_ATTEMPTS = 5;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function emptyState(): RuntimeState {
  return {
    revision: 0,
    runs: [],
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): RuntimeState {
  if (value === null) return emptyState();

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_RUNTIME_STORAGE_CORRUPTED",
    );
  }

  const item = value as Partial<RuntimeState>;

  if (
    !Number.isSafeInteger(item.revision) ||
    (item.revision ?? -1) < 1 ||
    !Array.isArray(item.runs) ||
    item.runs.length > MAX_RUNS
  ) {
    throw new Error(
      "SPACE_MAKEOVER_RUNTIME_STORAGE_CORRUPTED",
    );
  }

  return {
    revision: item.revision as number,
    runs: item.runs as SpaceMakeoverAutomationRun[],
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_RUNTIME_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_RUNTIME_REDIS_UNAVAILABLE",
    );
  }
}

/**
 * 记录一次后台自动化运行。
 *
 * 只记录运行指标，不保存客户沟通正文、
 * 报价内容、支付信息或其他敏感业务内容。
 */
export async function recordSpaceMakeoverAutomationRun(
  input: {
    outcome: SpaceMakeoverAutomationRunOutcome;
    orderCount: number;
    processedCount: number;
    failedCount: number;
    openTaskCount?: number | null;
    durationMs: number;
  },
): Promise<SpaceMakeoverAutomationRun> {
  await assertReady();

  const run: SpaceMakeoverAutomationRun = {
    id: `smrun-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 10)}`,
    outcome: input.outcome,
    orderCount: Math.max(0, Math.floor(input.orderCount)),
    processedCount: Math.max(
      0,
      Math.floor(input.processedCount),
    ),
    failedCount: Math.max(
      0,
      Math.floor(input.failedCount),
    ),
    openTaskCount:
      typeof input.openTaskCount === "number"
        ? Math.max(0, Math.floor(input.openTaskCount))
        : null,
    durationMs: Math.max(
      0,
      Math.floor(input.durationMs),
    ),
    timestamp: Date.now(),
  };

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = normalizeState(
      await storage.get<unknown>(STORAGE_KEY),
    );

    const next: RuntimeState = {
      revision: current.revision + 1,
      runs: [
        run,
        ...current.runs,
      ].slice(0, MAX_RUNS),
      updatedAt: Date.now(),
    };

    const saved =
      await storage.compareAndSetRevision(
        STORAGE_KEY,
        current.revision,
        next,
      );

    if (saved) return run;
  }

  throw new Error(
    "SPACE_MAKEOVER_RUNTIME_CONCURRENT_UPDATE",
  );
}

/**
 * 根据真实运行数据判断是否值得升级持续运行机制。
 *
 * 这里的阈值是架构评估信号，不是自动扩容指令。
 * 任何资源升级或调度频率变更都需要明确授权。
 */
export async function getSpaceMakeoverRuntimeReadiness():
  Promise<SpaceMakeoverRuntimeReadiness> {
  await assertReady();

  const state = normalizeState(
    await storage.get<unknown>(STORAGE_KEY),
  );

  const now = Date.now();

  const recentRuns = state.runs.filter(
    (run) =>
      now - run.timestamp <= SEVEN_DAYS_MS,
  );

  const recentFailureCount = recentRuns.filter(
    (run) => run.outcome !== "success",
  ).length;

  const latestRun = state.runs[0] ?? null;

  const averageDurationMs =
    recentRuns.length > 0
      ? Math.round(
          recentRuns.reduce(
            (sum, run) => sum + run.durationMs,
            0,
          ) / recentRuns.length,
        )
      : null;

  const reasons: string[] = [];

  let recommendation:
    SpaceMakeoverRuntimeReadiness["recommendation"] =
      "collecting_data";

  let realtimeUpgradeRecommended = false;

  if (state.runs.length === 0) {
    reasons.push(
      "尚无后台运行样本，系统正在等待首次自动化执行记录。",
    );
  } else if (recentFailureCount >= 2) {
    recommendation = "investigate_failures";

    reasons.push(
      `最近 7 天出现 ${recentFailureCount} 次失败或部分失败，需要先排查稳定性，再评估是否升级运行模式。`,
    );
  } else {
    const latestOrderCount =
      latestRun?.orderCount ?? 0;

    const latestOpenTaskCount =
      latestRun?.openTaskCount ?? null;

    const longExecution =
      (latestRun?.durationMs ?? 0) >= 25000;

    const largeOrderVolume =
      latestOrderCount >= 30;

    const largeTaskBacklog =
      latestOpenTaskCount !== null &&
      latestOpenTaskCount >= 20;

    if (
      longExecution ||
      largeOrderVolume ||
      largeTaskBacklog
    ) {
      recommendation = "evaluate_event_driven";
      realtimeUpgradeRecommended = true;

      if (longExecution) {
        reasons.push(
          "最近一次后台执行耗时达到或超过 25 秒，建议评估拆分任务和队列处理。",
        );
      }

      if (largeOrderVolume) {
        reasons.push(
          `最近一次扫描涉及 ${latestOrderCount} 笔订单，建议评估增量扫描和事件驱动处理。`,
        );
      }

      if (largeTaskBacklog) {
        reasons.push(
          `当前记录的开放任务达到 ${latestOpenTaskCount} 项，建议评估更及时的任务触发机制。`,
        );
      }
    } else if (
      latestOrderCount >= 10 ||
      (latestOpenTaskCount ?? 0) >= 5 ||
      (latestRun?.durationMs ?? 0) >= 10000
    ) {
      recommendation = "monitor";

      reasons.push(
        "订单量、待处理任务或执行耗时正在增长，建议继续观察趋势。",
      );
    } else {
      recommendation = "stable";

      reasons.push(
        "当前运行数据暂未显示必须升级为持续运行机制的信号。",
      );
    }
  }

  if (recentRuns.length < 3) {
    reasons.push(
      "目前运行样本较少，升级判断属于早期信号，建议继续积累数据。",
    );
  }

  let nextAction =
    "保持当前定时运行，继续积累执行数据。";

  if (recommendation === "monitor") {
    nextAction =
      "继续监控订单量、执行耗时和任务积压；暂不提高调度频率。";
  }

  if (recommendation === "evaluate_event_driven") {
    nextAction =
      "建议评估事件驱动队列、增量任务和失败重试；确认成本与风险后再升级。";
  }

  if (recommendation === "investigate_failures") {
    nextAction =
      "优先检查失败日志、Redis 状态和任务幂等性，稳定后再评估持续运行。";
  }

  return {
    available: true,
    currentMode: "scheduled",
    recommendation,
    realtimeUpgradeRecommended,
    sampleCount: recentRuns.length,
    recentFailureCount,
    latestRun,
    metrics: {
      latestOrderCount: latestRun?.orderCount ?? 0,
      latestOpenTaskCount:
        latestRun?.openTaskCount ?? null,
      latestDurationMs:
        latestRun?.durationMs ?? null,
      averageDurationMs,
    },
    reasons,
    nextAction,
    generatedAt: now,
  };
}

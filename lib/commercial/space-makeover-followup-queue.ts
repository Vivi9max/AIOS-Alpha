import "server-only";

import { randomUUID } from "node:crypto";
import { storage } from "@/lib/server-storage";
import {
  getSpaceMakeoverFollowup,
} from "@/lib/commercial/space-makeover-followup-agent";
import {
  syncSpaceMakeoverFollowupTask,
} from "@/lib/commercial/space-makeover-followup-tasks";

export type SpaceMakeoverQueueJobState =
  | "pending"
  | "processing"
  | "dead";

export interface SpaceMakeoverQueueJob {
  id: string;
  orderId: string;
  dedupeKey: string;
  state: SpaceMakeoverQueueJobState;
  attempts: number;
  availableAt: number;
  leaseToken: string | null;
  leaseExpiresAt: number;
  createdAt: number;
  updatedAt: number;
  lastError: string;
}

interface QueueState {
  revision: number;
  jobs: SpaceMakeoverQueueJob[];
  completedKeys: string[];
  updatedAt: number;
}

export interface SpaceMakeoverQueueRunResult {
  claimed: number;
  processed: number;
  failed: number;
  deadLettered: number;
  remaining: number;
  generatedAt: number;
}

const STORAGE_KEY =
  "aios:founder:space-makeover:followup-queue";

const MAX_JOBS = 5000;
const MAX_COMPLETED_KEYS = 2000;
const MAX_CAS_ATTEMPTS = 8;
const MAX_ATTEMPTS = 8;
const JOB_LEASE_MS = 10 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;
const WORKER_CONCURRENCY = 3;

function emptyState(): QueueState {
  return {
    revision: 0,
    jobs: [],
    completedKeys: [],
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): QueueState {
  if (value === null) return emptyState();

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_STORAGE_CORRUPTED",
    );
  }

  const item = value as Partial<QueueState>;

  if (
    !Number.isSafeInteger(item.revision) ||
    (item.revision ?? -1) < 1 ||
    !Array.isArray(item.jobs) ||
    item.jobs.length > MAX_JOBS ||
    !Array.isArray(item.completedKeys)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_STORAGE_CORRUPTED",
    );
  }

  return {
    revision: item.revision as number,
    jobs: item.jobs as SpaceMakeoverQueueJob[],
    completedKeys: item.completedKeys
      .filter((key): key is string => typeof key === "string")
      .slice(-MAX_COMPLETED_KEYS),
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_REDIS_UNAVAILABLE",
    );
  }
}

async function readState(): Promise<QueueState> {
  await assertReady();

  return normalizeState(
    await storage.get<unknown>(STORAGE_KEY),
  );
}

async function mutateState(
  mutate: (current: QueueState) => QueueState,
): Promise<QueueState> {
  await assertReady();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = await readState();
    const changed = mutate(current);

    if (changed === current) return current;

    const next: QueueState = {
      ...changed,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved = await storage.compareAndSetRevision(
      STORAGE_KEY,
      current.revision,
      next,
    );

    if (saved) return next;
  }

  throw new Error(
    "SPACE_MAKEOVER_QUEUE_CONCURRENT_UPDATE",
  );
}

/**
 * 订单创建或更新后写入增量事件。
 *
 * 同一订单同一更新时间只入队一次。
 * 不依赖进程内存，服务重启后仍可恢复。
 */
export async function enqueueSpaceMakeoverFollowupJob(
  input: {
    orderId: string;
    eventVersion: number;
  },
): Promise<{
  enqueued: boolean;
  jobId: string | null;
}> {
  const orderId = input.orderId.trim();

  if (
    !/^sm-[0-9a-f-]{36}$/i.test(orderId) ||
    !Number.isFinite(input.eventVersion) ||
    input.eventVersion <= 0
  ) {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_INVALID_EVENT",
    );
  }

  const dedupeKey =
    `${orderId}:${Math.floor(input.eventVersion)}`;

  let result: {
    enqueued: boolean;
    jobId: string | null;
  } = {
    enqueued: false,
    jobId: null,
  };

  await mutateState((current) => {
    if (current.completedKeys.includes(dedupeKey)) {
      return current;
    }

    const existing = current.jobs.find(
      (job) => job.dedupeKey === dedupeKey,
    );

    if (existing) {
      result = {
        enqueued: false,
        jobId: existing.id,
      };
      return current;
    }

    if (current.jobs.length >= MAX_JOBS) {
      throw new Error(
        "SPACE_MAKEOVER_QUEUE_CAPACITY_REACHED",
      );
    }

    const now = Date.now();

    const job: SpaceMakeoverQueueJob = {
      id: `smq-${randomUUID()}`,
      orderId,
      dedupeKey,
      state: "pending",
      attempts: 0,
      availableAt: now,
      leaseToken: null,
      leaseExpiresAt: 0,
      createdAt: now,
      updatedAt: now,
      lastError: "",
    };

    result = {
      enqueued: true,
      jobId: job.id,
    };

    return {
      ...current,
      jobs: [...current.jobs, job],
    };
  });

  return result;
}

async function claimNextJob():
  Promise<SpaceMakeoverQueueJob | null> {
  let claimed: SpaceMakeoverQueueJob | null = null;

  await mutateState((current) => {
    const now = Date.now();

    const candidate = current.jobs
      .filter((job) => {
        if (job.state === "dead") return false;

        if (job.state === "pending") {
          return job.availableAt <= now;
        }

        return (
          job.state === "processing" &&
          job.leaseExpiresAt <= now
        );
      })
      .sort((a, b) => {
        if (a.availableAt !== b.availableAt) {
          return a.availableAt - b.availableAt;
        }

        return a.createdAt - b.createdAt;
      })[0];

    if (!candidate) return current;

    const leaseToken = randomUUID();

    claimed = {
      ...candidate,
      state: "processing",
      leaseToken,
      leaseExpiresAt: now + JOB_LEASE_MS,
      updatedAt: now,
    };

    return {
      ...current,
      jobs: current.jobs.map((job) =>
        job.id === candidate.id ? claimed! : job,
      ),
    };
  });

  return claimed;
}

async function completeJob(
  job: SpaceMakeoverQueueJob,
): Promise<boolean> {
  let completed = false;

  await mutateState((current) => {
    const existing = current.jobs.find(
      (item) => item.id === job.id,
    );

    if (
      !existing ||
      existing.state !== "processing" ||
      existing.leaseToken !== job.leaseToken
    ) {
      return current;
    }

    completed = true;

    return {
      ...current,
      jobs: current.jobs.filter(
        (item) => item.id !== job.id,
      ),
      completedKeys: [
        ...current.completedKeys.filter(
          (key) => key !== job.dedupeKey,
        ),
        job.dedupeKey,
      ].slice(-MAX_COMPLETED_KEYS),
    };
  });

  return completed;
}

async function retryJob(
  job: SpaceMakeoverQueueJob,
  error: unknown,
): Promise<"retry" | "dead" | "lost"> {
  let outcome: "retry" | "dead" | "lost" = "lost";

  const message = (
    error instanceof Error
      ? error.message
      : "Unknown queue execution error"
  ).slice(0, 500);

  await mutateState((current) => {
    const existing = current.jobs.find(
      (item) => item.id === job.id,
    );

    if (
      !existing ||
      existing.state !== "processing" ||
      existing.leaseToken !== job.leaseToken
    ) {
      return current;
    }

    const attempts = existing.attempts + 1;
    const dead = attempts >= MAX_ATTEMPTS;
    const now = Date.now();

    const delay = Math.min(
      30_000 * Math.pow(2, Math.max(0, attempts - 1)),
      MAX_RETRY_DELAY_MS,
    );

    outcome = dead ? "dead" : "retry";

    return {
      ...current,
      jobs: current.jobs.map((item) =>
        item.id === job.id
          ? {
              ...item,
              state: dead ? "dead" : "pending",
              attempts,
              availableAt: dead ? now : now + delay,
              leaseToken: null,
              leaseExpiresAt: 0,
              updatedAt: now,
              lastError: message,
            }
          : item,
      ),
    };
  });

  return outcome;
}

async function executeClaimedJob(
  job: SpaceMakeoverQueueJob,
): Promise<"success" | "failed" | "dead"> {
  try {
    const followup =
      await getSpaceMakeoverFollowup(job.orderId);

    await syncSpaceMakeoverFollowupTask(followup);

    const acknowledged = await completeJob(job);

    if (!acknowledged) {
      throw new Error(
        "SPACE_MAKEOVER_QUEUE_ACK_LEASE_LOST",
      );
    }

    return "success";
  } catch (error) {
    console.error(
      "[SPACE_MAKEOVER_QUEUE_JOB_FAILED]",
      {
        jobId: job.id,
        orderId: job.orderId,
        error:
          error instanceof Error
            ? error.message
            : "Unknown queue error",
        timestamp: Date.now(),
      },
    );

    const result = await retryJob(job, error);

    return result === "dead" ? "dead" : "failed";
  }
}

/**
 * 领取并执行有限数量的增量任务。
 *
 * 任务领取使用 CAS + 独立租约；
 * 执行中断后租约过期，其他执行器可以恢复。
 */
export async function processSpaceMakeoverFollowupQueue(
  options: {
    limit?: number;
    concurrency?: number;
  } = {},
): Promise<SpaceMakeoverQueueRunResult> {
  const limit = Math.min(
    100,
    Math.max(1, Math.floor(options.limit ?? 30)),
  );

  const concurrency = Math.min(
    WORKER_CONCURRENCY,
    Math.max(1, Math.floor(options.concurrency ?? 3)),
  );

  let claimed = 0;
  let processed = 0;
  let failed = 0;
  let deadLettered = 0;

  async function worker() {
    while (claimed < limit) {
      const job = await claimNextJob();

      if (!job) return;

      claimed += 1;

      const result = await executeClaimedJob(job);

      if (result === "success") processed += 1;
      if (result === "failed") failed += 1;
      if (result === "dead") deadLettered += 1;
    }
  }

  await Promise.all(
    Array.from(
      { length: concurrency },
      () => worker(),
    ),
  );

  const state = await readState();

  return {
    claimed,
    processed,
    failed,
    deadLettered,
    remaining: state.jobs.filter(
      (job) => job.state !== "dead",
    ).length,
    generatedAt: Date.now(),
  };
}

/**
 * 读取队列运行指标，供 Founder 工作台和 Cron 监控使用。
 */
export async function getSpaceMakeoverFollowupQueueInsights() {
  const state = await readState();

  const pending = state.jobs.filter(
    (job) => job.state === "pending",
  );

  const processing = state.jobs.filter(
    (job) => job.state === "processing",
  );

  const dead = state.jobs.filter(
    (job) => job.state === "dead",
  );

  return {
    total: state.jobs.length,
    pending: pending.length,
    processing: processing.length,
    deadLettered: dead.length,
    oldestPendingAt:
      pending.length > 0
        ? Math.min(...pending.map((job) => job.createdAt))
        : null,
    nextAvailableAt:
      pending.length > 0
        ? Math.min(...pending.map((job) => job.availableAt))
        : null,
    generatedAt: Date.now(),
  };
}

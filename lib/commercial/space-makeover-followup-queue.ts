import "server-only";

import { randomUUID } from "node:crypto";

import { storage } from "@/lib/server-storage";

import {
  listSpaceMakeoverRecords,
  type SpaceMakeoverRecord,
} from "@/lib/commercial/space-makeover-store";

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

  /**
   * null 表示尚未建立存量订单快照。
   * [] 表示快照已建立且没有需要迁移的订单。
   */
  backfillRecordIds: string[] | null;
  backfillCursor: number;
  backfillCompleted: boolean;
}

export interface SpaceMakeoverQueueRunResult {
  claimed: number;
  processed: number;
  failed: number;
  deadLettered: number;
  remaining: number;
  generatedAt: number;
}

export interface SpaceMakeoverQueueBackfillResult {
  initialized: boolean;
  completed: boolean;
  processed: number;
  cursor: number;
  total: number;
  remaining: number;
  generatedAt: number;
}

const STORAGE_KEY =
  "aios:founder:space-makeover:followup-queue";

const MAX_JOBS = 5000;
const MAX_DEAD_LETTERS = 500;
const MAX_COMPLETED_KEYS = 2000;
const MAX_BACKFILL_RECORDS = 1000;

const MAX_CAS_ATTEMPTS = 8;
const MAX_ATTEMPTS = 8;

const JOB_LEASE_MS = 10 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;

const WORKER_CONCURRENCY = 3;
const DEFAULT_BACKFILL_BATCH_SIZE = 100;

function emptyState(): QueueState {
  return {
    revision: 0,
    jobs: [],
    completedKeys: [],
    updatedAt: Date.now(),
    backfillRecordIds: null,
    backfillCursor: 0,
    backfillCompleted: false,
  };
}

function normalizeState(value: unknown): QueueState {
  if (value === null) {
    return emptyState();
  }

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

  const snapshot =
    item.backfillRecordIds === undefined
      ? null
      : item.backfillRecordIds;

  if (
    snapshot !== null &&
    (
      !Array.isArray(snapshot) ||
      snapshot.length > MAX_BACKFILL_RECORDS ||
      !snapshot.every(
        (id) => typeof id === "string",
      )
    )
  ) {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_STORAGE_CORRUPTED",
    );
  }

  const cursor =
    typeof item.backfillCursor === "number" &&
    Number.isSafeInteger(item.backfillCursor) &&
    item.backfillCursor >= 0
      ? item.backfillCursor
      : 0;

  if (
    snapshot !== null &&
    cursor > snapshot.length
  ) {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_STORAGE_CORRUPTED",
    );
  }

  return {
    revision: item.revision as number,
    jobs: item.jobs as SpaceMakeoverQueueJob[],
    completedKeys: item.completedKeys
      .filter(
        (key): key is string =>
          typeof key === "string",
      )
      .slice(-MAX_COMPLETED_KEYS),
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
    backfillRecordIds: snapshot,
    backfillCursor: cursor,
    backfillCompleted:
      item.backfillCompleted === true,
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_QUEUE_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (
    !health.success ||
    health.mode !== "redis"
  ) {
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

    if (changed === current) {
      return current;
    }

    const next: QueueState = {
      ...changed,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved =
      await storage.compareAndSetRevision(
        STORAGE_KEY,
        current.revision,
        next,
      );

    if (saved) {
      return next;
    }
  }

  throw new Error(
    "SPACE_MAKEOVER_QUEUE_CONCURRENT_UPDATE",
  );
}

function retainJobs(
  jobs: SpaceMakeoverQueueJob[],
): SpaceMakeoverQueueJob[] {
  const active = jobs.filter(
    (job) => job.state !== "dead",
  );

  const dead = jobs
    .filter((job) => job.state === "dead")
    .sort(
      (a, b) => b.updatedAt - a.updatedAt,
    )
    .slice(0, MAX_DEAD_LETTERS);

  return [...active, ...dead];
}

/**
 * 订单创建或更新后写入增量事件。
 *
 * 同一订单同一更新时间只入队一次。
 * 死信保留最近 500 条，避免无限占用队列容量。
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

  let result = {
    enqueued: false,
    jobId: null as string | null,
  };

  await mutateState((current) => {
    if (
      current.completedKeys.includes(dedupeKey)
    ) {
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

    const retainedJobs =
      retainJobs(current.jobs);

    if (retainedJobs.length >= MAX_JOBS) {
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
      jobs: [...retainedJobs, job],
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
        if (job.state === "dead") {
          return false;
        }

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

    if (!candidate) {
      return current;
    }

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
        job.id === candidate.id
          ? claimed!
          : job,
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
  let outcome:
    | "retry"
    | "dead"
    | "lost" = "lost";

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
      30_000 *
        Math.pow(
          2,
          Math.max(0, attempts - 1),
        ),
      MAX_RETRY_DELAY_MS,
    );

    outcome = dead ? "dead" : "retry";

const nextState: SpaceMakeoverQueueJobState =
  dead ? "dead" : "pending";

const jobs: SpaceMakeoverQueueJob[] =
  current.jobs.map(
    (item): SpaceMakeoverQueueJob =>
      item.id === job.id
        ? {
            ...item,
            state: nextState,
            attempts,
            availableAt: dead
              ? now
              : now + delay,
            leaseToken: null,
            leaseExpiresAt: 0,
            updatedAt: now,
            lastError: message,
          }
        : item,
  );

    return {
      ...current,
      jobs: retainJobs(jobs),
    };
  });

  return outcome;
}

async function executeClaimedJob(
  job: SpaceMakeoverQueueJob,
): Promise<"success" | "failed" | "dead"> {
  try {
    const followup =
      await getSpaceMakeoverFollowup(
        job.orderId,
      );

    await syncSpaceMakeoverFollowupTask(
      followup,
    );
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

    try {
      const result = await retryJob(job, error);

      return result === "dead"
        ? "dead"
        : "failed";
    } catch (retryError) {
      /**
       * Redis 不可用时不伪造重试成功。
       * 任务保留 processing 状态，等待租约到期恢复。
       */
      console.error(
        "[SPACE_MAKEOVER_QUEUE_RETRY_PERSIST_FAILED]",
        {
          jobId: job.id,
          error:
            retryError instanceof Error
              ? retryError.message
              : "Unknown retry persistence error",
          timestamp: Date.now(),
        },
      );

      return "failed";
    }
  }

  try {
    const acknowledged = await completeJob(job);

    if (!acknowledged) {
      console.warn(
        "[SPACE_MAKEOVER_QUEUE_ACK_LEASE_LOST]",
        {
          jobId: job.id,
          timestamp: Date.now(),
        },
      );

      return "failed";
    }

    return "success";
  } catch (error) {
    /**
     * 同步动作可能已经完成，但 ACK 持久化失败。
     * 不用旧 lease token 强行重试；
     * 等待租约恢复后幂等同步。
     */
    console.error(
      "[SPACE_MAKEOVER_QUEUE_ACK_FAILED]",
      {
        jobId: job.id,
        error:
          error instanceof Error
            ? error.message
            : "Unknown acknowledgement error",
        timestamp: Date.now(),
      },
    );

    return "failed";
  }
}

/**
 * 首次运行时固定存量订单 ID 快照。
 *
 * 快照只建立一次；之后使用持久化游标分批迁移。
 * 入队成功但游标更新失败时，重试依靠 dedupeKey 幂等。
 */
export async function backfillSpaceMakeoverFollowupQueue(
  options: {
    batchSize?: number;
  } = {},
): Promise<SpaceMakeoverQueueBackfillResult> {
  const batchSize = Math.min(
    200,
    Math.max(
      1,
      Math.floor(
        options.batchSize ??
          DEFAULT_BACKFILL_BATCH_SIZE,
      ),
    ),
  );

  let initialized = false;

  let state = await readState();

  if (state.backfillCompleted) {
    return {
      initialized: false,
      completed: true,
      processed: 0,
      cursor: state.backfillCursor,
      total: state.backfillRecordIds?.length ?? 0,
      remaining: 0,
      generatedAt: Date.now(),
    };
  }

  if (state.backfillRecordIds === null) {
    const records =
      await listSpaceMakeoverRecords();

    if (records.length > MAX_BACKFILL_RECORDS) {
      throw new Error(
        "SPACE_MAKEOVER_QUEUE_BACKFILL_SOURCE_LIMIT",
      );
    }

    const snapshotIds = records.map(
      (record) => record.id,
    );

    await mutateState((current) => {
      if (current.backfillRecordIds !== null) {
        return current;
      }

      initialized = true;

      return {
        ...current,
        backfillRecordIds: snapshotIds,
        backfillCursor: 0,
        backfillCompleted:
          snapshotIds.length === 0,
      };
    });

    state = await readState();
  }

  if (state.backfillCompleted) {
    return {
      initialized,
      completed: true,
      processed: 0,
      cursor: state.backfillCursor,
      total: state.backfillRecordIds?.length ?? 0,
      remaining: 0,
      generatedAt: Date.now(),
    };
  }

  const snapshotIds =
    state.backfillRecordIds ?? [];

  const start = state.backfillCursor;

  const batchIds = snapshotIds.slice(
    start,
    start + batchSize,
  );

  const records =
    await listSpaceMakeoverRecords();

const recordMap = new Map<string, SpaceMakeoverRecord>(
  records.map(
    (record): [string, SpaceMakeoverRecord] => [
      record.id,
      record,
    ],
  ),
);

  let processed = 0;

  for (const orderId of batchIds) {
    const record = recordMap.get(orderId);

    if (record) {
      await enqueueSpaceMakeoverFollowupJob({
        orderId: record.id,
        eventVersion: record.updatedAt,
      });
    }

    processed += 1;
  }

  const nextCursor = start + batchIds.length;
  const completed =
    nextCursor >= snapshotIds.length;

  await mutateState((current) => {
    /**
     * 仅当游标仍与本批次起点一致时推进。
     * 其他执行器已推进时不回退游标。
     */
    if (
      current.backfillCompleted ||
      current.backfillCursor !== start
    ) {
      return current;
    }

    return {
      ...current,
      backfillCursor: nextCursor,
      backfillCompleted: completed,
    };
  });

  state = await readState();

  return {
    initialized,
    completed: state.backfillCompleted,
    processed,
    cursor: state.backfillCursor,
    total: state.backfillRecordIds?.length ?? 0,
    remaining: Math.max(
      0,
      (state.backfillRecordIds?.length ?? 0) -
        state.backfillCursor,
    ),
    generatedAt: Date.now(),
  };
}

/**
 * 领取并执行有限数量的增量任务。
 *
 * claimReservations 在 await 前同步预占限额，
 * 确保多个 worker 不会超过本轮 limit。
 */
export async function processSpaceMakeoverFollowupQueue(
  options: {
    limit?: number;
    concurrency?: number;
  } = {},
): Promise<SpaceMakeoverQueueRunResult> {
  const limit = Math.min(
    100,
    Math.max(
      1,
      Math.floor(options.limit ?? 30),
    ),
  );

  const concurrency = Math.min(
    WORKER_CONCURRENCY,
    Math.max(
      1,
      Math.floor(options.concurrency ?? 3),
    ),
  );

  let claimReservations = 0;
  let claimed = 0;
  let processed = 0;
  let failed = 0;
  let deadLettered = 0;

  async function worker() {
    while (true) {
      if (claimReservations >= limit) {
        return;
      }

      claimReservations += 1;

      let job: SpaceMakeoverQueueJob | null;

      try {
        job = await claimNextJob();
      } catch (error) {
        claimReservations -= 1;
        throw error;
      }

      if (!job) {
        claimReservations -= 1;
        return;
      }

      claimed += 1;

      const result =
        await executeClaimedJob(job);

      if (result === "success") {
        processed += 1;
      } else if (result === "dead") {
        deadLettered += 1;
      } else {
        failed += 1;
      }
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
 * 队列运行指标，供统一管理中枢读取。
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

  const totalBackfill =
    state.backfillRecordIds?.length ?? 0;

  return {
    total: state.jobs.length,
    pending: pending.length,
    processing: processing.length,
    deadLettered: dead.length,

    backfill: {
      initialized:
        state.backfillRecordIds !== null,
      completed:
        state.backfillCompleted,
      cursor:
        state.backfillCursor,
      total:
        totalBackfill,
      remaining:
        Math.max(
          0,
          totalBackfill - state.backfillCursor,
        ),
    },

    oldestPendingAt:
      pending.length > 0
        ? Math.min(
            ...pending.map(
              (job) => job.createdAt,
            ),
          )
        : null,

    nextAvailableAt:
      pending.length > 0
        ? Math.min(
            ...pending.map(
              (job) => job.availableAt,
            ),
          )
        : null,

    generatedAt: Date.now(),
  };
}

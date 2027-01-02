import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { storage } from "@/lib/server-storage";
import type { SpaceMakeoverFollowupResult } from "@/lib/commercial/space-makeover-followup-agent";

export type FollowupTaskState =
  | "open"
  | "completed"
  | "dismissed"
  | "superseded";

export interface SpaceMakeoverFollowupTask {
  id: string;
  orderId: string;
  customerName: string;
  status: SpaceMakeoverFollowupResult["status"];
  title: string;
  reason: string;
  draft: string;
  canContactCustomer: boolean;
  archiveCount: number;
  hasActiveCustomerLink: boolean;
  customerAccepted: boolean | null;
  fingerprint: string;
  state: FollowupTaskState;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  dismissedAt: number | null;
  outcomeNote: string;
}

export interface SpaceMakeoverFollowupTaskInsights {
  totalCount: number;
  openCount: number;
  completedCount: number;
  dismissedCount: number;
  supersededCount: number;
  closedCount: number;
  outcomeNoteCount: number;
  completionRate: number | null;
  generatedAt: number;
}

interface TaskState {
  revision: number;
  tasks: SpaceMakeoverFollowupTask[];
  updatedAt: number;
}

const STORAGE_KEY =
  "aios:founder:space-makeover:followup-tasks";

const MAX_TASKS = 3000;
const MAX_CAS_ATTEMPTS = 5;

function emptyState(): TaskState {
  return {
    revision: 0,
    tasks: [],
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): TaskState {
  if (value === null) return emptyState();

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_FOLLOWUP_TASK_STORAGE_CORRUPTED",
    );
  }

  const item = value as Partial<TaskState>;

  if (
    !Number.isSafeInteger(item.revision) ||
    (item.revision ?? -1) < 1 ||
    !Array.isArray(item.tasks) ||
    item.tasks.length > MAX_TASKS
  ) {
    throw new Error(
      "SPACE_MAKEOVER_FOLLOWUP_TASK_STORAGE_CORRUPTED",
    );
  }

  return {
    revision: item.revision as number,
    tasks: item.tasks as SpaceMakeoverFollowupTask[],
    updatedAt:
      typeof item.updatedAt === "number"
        ? item.updatedAt
        : Date.now(),
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_FOLLOWUP_TASK_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_FOLLOWUP_TASK_REDIS_UNAVAILABLE",
    );
  }
}

async function readState(): Promise<TaskState> {
  await assertReady();

  return normalizeState(
    await storage.get<unknown>(STORAGE_KEY),
  );
}

/**
 * Mutations returning the original state are treated as no-ops.
 * This avoids unnecessary Redis writes and revision increments.
 */
async function mutateState(
  mutate: (current: TaskState) => TaskState,
): Promise<TaskState> {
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

    const next: TaskState = {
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

    if (saved) return next;
  }

  throw new Error(
    "SPACE_MAKEOVER_FOLLOWUP_TASK_CONCURRENT_UPDATE",
  );
}

function makeFingerprint(
  result: SpaceMakeoverFollowupResult,
): string {
  const stable = JSON.stringify([
    result.orderId,
    result.status,
    result.title,
    result.reason,
    result.draft,
    result.canContactCustomer,
    result.archiveCount,
    result.hasActiveCustomerLink,
    result.customerAccepted,
  ]);

  return createHash("sha256")
    .update(stable)
    .digest("hex");
}

function isTaskWorthy(
  result: SpaceMakeoverFollowupResult,
): boolean {
  return (
    result.status !== "NOT_READY" &&
    result.status !== "CUSTOMER_ACCEPTED"
  );
}

/**
 * 根据实时订单跟进结果自动同步持久化任务。
 *
 * 同一订单、同一状态只保留一个开放任务。
 * 状态变化时旧任务归档，新任务自动生成。
 * 客户实际验收时自动关闭开放任务。
 *
 * 此操作只维护内部跟进任务，
 * 不会向客户发送消息，也不会修改财务记录。
 */
export async function syncSpaceMakeoverFollowupTask(
  result: SpaceMakeoverFollowupResult,
): Promise<SpaceMakeoverFollowupTask | null> {
  const fingerprint = makeFingerprint(result);
  let selected: SpaceMakeoverFollowupTask | null = null;

  await mutateState((current) => {
    const tasks = [...current.tasks];

    const openIndex = tasks.findIndex(
      (task) =>
        task.orderId === result.orderId &&
        task.state === "open",
    );

    if (
      result.customerAccepted === true ||
      result.status === "CUSTOMER_ACCEPTED"
    ) {
      const now = Date.now();
      let changed = false;

      for (let i = 0; i < tasks.length; i += 1) {
        if (
          tasks[i].orderId === result.orderId &&
          tasks[i].state === "open"
        ) {
          tasks[i] = {
            ...tasks[i],
            state: "completed",
            updatedAt: now,
            completedAt: now,
            outcomeNote:
              "系统根据订单复盘中的客户验收记录自动关闭。",
          };

          changed = true;
        }
      }

      return changed
        ? { ...current, tasks }
        : current;
    }

    if (!isTaskWorthy(result)) {
      return current;
    }

    if (
      openIndex >= 0 &&
      tasks[openIndex].fingerprint === fingerprint
    ) {
      selected = tasks[openIndex];
      return current;
    }

    const now = Date.now();

    if (openIndex >= 0) {
      tasks[openIndex] = {
        ...tasks[openIndex],
        state: "superseded",
        updatedAt: now,
        outcomeNote:
          "订单状态变化，系统已生成更新后的跟进任务。",
      };
    }

    if (tasks.length >= MAX_TASKS) {
      throw new Error(
        "SPACE_MAKEOVER_FOLLOWUP_TASK_LIMIT",
      );
    }

    selected = {
      id: `smft-${randomUUID()}`,
      orderId: result.orderId,
      customerName: result.customerName,
      status: result.status,
      title: result.title,
      reason: result.reason,
      draft: result.draft,
      canContactCustomer: result.canContactCustomer,
      archiveCount: result.archiveCount,
      hasActiveCustomerLink:
        result.hasActiveCustomerLink,
      customerAccepted: result.customerAccepted,
      fingerprint,
      state: "open",
      createdAt: now,
      updatedAt: now,
      completedAt: null,
      dismissedAt: null,
      outcomeNote: "",
    };

    tasks.push(selected);

    return { ...current, tasks };
  });

  return selected;
}

/**
 * 一次读取全部持久化任务。
 *
 * 供跨订单统计使用，避免每笔订单重复读取
 * 同一份全局 Redis 任务记录。
 */
export async function listAllSpaceMakeoverFollowupTasks():
  Promise<SpaceMakeoverFollowupTask[]> {
  const state = await readState();

  return [...state.tasks].sort(
    (a, b) => b.createdAt - a.createdAt,
  );
}

/**
 * 获取指定订单的全部跟进任务历史。
 */
export async function listSpaceMakeoverFollowupTasks(
  orderId: string,
): Promise<SpaceMakeoverFollowupTask[]> {
  const tasks = await listAllSpaceMakeoverFollowupTasks();

  return tasks.filter(
    (task) => task.orderId === orderId,
  );
}

/**
 * 自动统计指定订单的跟进任务运营指标。
 *
 * completed 代表内部跟进任务已处理，
 * 不代表客户验收、成交或收款。
 */
export async function getSpaceMakeoverFollowupTaskInsights(
  orderId: string,
): Promise<SpaceMakeoverFollowupTaskInsights> {
  const tasks =
    await listSpaceMakeoverFollowupTasks(orderId);

  const openCount = tasks.filter(
    (task) => task.state === "open",
  ).length;

  const completedCount = tasks.filter(
    (task) => task.state === "completed",
  ).length;

  const dismissedCount = tasks.filter(
    (task) => task.state === "dismissed",
  ).length;

  const supersededCount = tasks.filter(
    (task) => task.state === "superseded",
  ).length;

  const closedCount =
    completedCount + dismissedCount;

  const outcomeNoteCount = tasks.filter(
    (task) => Boolean(task.outcomeNote.trim()),
  ).length;

  return {
    totalCount: tasks.length,
    openCount,
    completedCount,
    dismissedCount,
    supersededCount,
    closedCount,
    outcomeNoteCount,
    completionRate:
      closedCount > 0
        ? completedCount / closedCount
        : null,
    generatedAt: Date.now(),
  };
}

/**
 * 更新跟进任务状态。
 *
 * complete：标记内部跟进工作已处理。
 * dismiss：标记当前任务不再跟进。
 *
 * 不会触发客户消息、报价、收费或退款。
 */
export async function updateSpaceMakeoverFollowupTask(
  input: {
    orderId: string;
    taskId: string;
    action: "complete" | "dismiss";
    outcomeNote?: string;
  },
): Promise<SpaceMakeoverFollowupTask> {
  const note = (input.outcomeNote ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);

  if (
    !/^sm-[0-9a-f-]{36}$/i.test(input.orderId) ||
    !/^smft-[0-9a-f-]{36}$/i.test(input.taskId)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_FOLLOWUP_TASK_INVALID_ID",
    );
  }

  let updated: SpaceMakeoverFollowupTask | null = null;

  await mutateState((current) => {
    const index = current.tasks.findIndex(
      (task) =>
        task.id === input.taskId &&
        task.orderId === input.orderId,
    );

    if (index < 0) {
      throw new Error(
        "SPACE_MAKEOVER_FOLLOWUP_TASK_NOT_FOUND",
      );
    }

    const task = current.tasks[index];

    if (task.state !== "open") {
      throw new Error(
        "SPACE_MAKEOVER_FOLLOWUP_TASK_NOT_OPEN",
      );
    }

    const now = Date.now();

    updated = {
      ...task,
      state:
        input.action === "complete"
          ? "completed"
          : "dismissed",
      updatedAt: now,
      completedAt:
        input.action === "complete" ? now : null,
      dismissedAt:
        input.action === "dismiss" ? now : null,
      outcomeNote: note,
    };

    const tasks = [...current.tasks];
    tasks[index] = updated;

    return { ...current, tasks };
  });

  if (!updated) {
    throw new Error(
      "SPACE_MAKEOVER_FOLLOWUP_TASK_UPDATE_FAILED",
    );
  }

  return updated;
}

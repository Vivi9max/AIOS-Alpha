import "server-only";

import { listSpaceMakeoverRecords } from "@/lib/commercial/space-makeover-store";

import {
  listAllSpaceMakeoverFollowupTasks,
  type SpaceMakeoverFollowupTask,
} from "@/lib/commercial/space-makeover-followup-tasks";

export interface SpaceMakeoverFollowupOperationsInsights {
  orderCount: number;
  ordersWithTasks: number;
  ordersWithOpenTasks: number;
  totalTaskCount: number;
  openCount: number;
  completedCount: number;
  dismissedCount: number;
  supersededCount: number;
  closedCount: number;
  outcomeNoteCount: number;
  completionRate: number | null;
  supersededRate: number | null;
  observations: string[];
  generatedAt: number;
}

function countState(
  tasks: SpaceMakeoverFollowupTask[],
  state: SpaceMakeoverFollowupTask["state"],
): number {
  return tasks.filter(
    (task) => task.state === state,
  ).length;
}

/**
 * 汇总所有订单的跟进任务，生成只读运营观察。
 *
 * 优化：
 * 1. 订单记录读取一次。
 * 2. 全局任务记录读取一次。
 * 3. 内存分组统计，不再逐订单重复读取 Redis。
 *
 * 不读取 outcomeNote 正文，不接触客户原始沟通内容。
 * 不修改任务、正式知识、报价、财务或客户状态。
 */
export async function getSpaceMakeoverFollowupOperationsInsights():
  Promise<SpaceMakeoverFollowupOperationsInsights> {
  const [orders, allTasks] = await Promise.all([
    listSpaceMakeoverRecords(),
    listAllSpaceMakeoverFollowupTasks(),
  ]);

  const taskGroups = new Map<
    string,
    SpaceMakeoverFollowupTask[]
  >();

  for (const task of allTasks) {
    const group = taskGroups.get(task.orderId) ?? [];
    group.push(task);
    taskGroups.set(task.orderId, group);
  }

  // 只统计当前仍存在的订单，保持原有统计口径。
  const currentOrderTasks = orders.flatMap(
    (order) => taskGroups.get(order.id) ?? [],
  );

  const openCount = countState(
    currentOrderTasks,
    "open",
  );

  const completedCount = countState(
    currentOrderTasks,
    "completed",
  );

  const dismissedCount = countState(
    currentOrderTasks,
    "dismissed",
  );

  const supersededCount = countState(
    currentOrderTasks,
    "superseded",
  );

  const closedCount =
    completedCount + dismissedCount;

  const ordersWithTasks = orders.filter(
    (order) =>
      (taskGroups.get(order.id)?.length ?? 0) > 0,
  ).length;

  const ordersWithOpenTasks = orders.filter(
    (order) =>
      (taskGroups.get(order.id) ?? []).some(
        (task) => task.state === "open",
      ),
  ).length;

  const outcomeNoteCount = currentOrderTasks.filter(
    (task) => Boolean(task.outcomeNote.trim()),
  ).length;

  const completionRate =
    closedCount > 0
      ? completedCount / closedCount
      : null;

  const supersededRate =
    currentOrderTasks.length > 0
      ? supersededCount / currentOrderTasks.length
      : null;

  const observations: string[] = [];

  if (currentOrderTasks.length === 0) {
    observations.push(
      "目前尚无持久化跟进任务记录。随着真实订单进入跟进流程，系统会逐步形成运营观察。",
    );
  } else {
    if (openCount > completedCount) {
      observations.push(
        `当前待处理任务 ${openCount} 项，多于已完成任务 ${completedCount} 项。建议优先检查仍处于开放状态的订单，避免遗漏后续动作。`,
      );
    }

    if (
      currentOrderTasks.length >= 3 &&
      supersededRate !== null &&
      supersededRate >= 0.3
    ) {
      observations.push(
        `约 ${Math.round(supersededRate * 100)}% 的任务因订单状态变化而被替代。建议检查订单状态更新是否及时，以及任务生成条件是否过于敏感。`,
      );
    }

    if (
      closedCount >= 3 &&
      completionRate !== null
    ) {
      observations.push(
        `已关闭任务中，内部标记为已处理的比例约为 ${Math.round(completionRate * 100)}%。该比例反映内部任务处理情况，不代表客户验收或成交率。`,
      );
    }

    if (ordersWithOpenTasks > 0) {
      observations.push(
        `${ordersWithOpenTasks} 笔订单仍有开放跟进任务。系统可以优先呈现这些订单，减少人工逐单查找。`,
      );
    }

    if (outcomeNoteCount === 0 && closedCount > 0) {
      observations.push(
        "已有任务关闭，但尚无处理结果备注。后续可记录简短结果，帮助区分已联系、已补资料、客户暂缓等内部处理情况。",
      );
    }

    if (observations.length === 0) {
      observations.push(
        "当前跟进任务数据尚未显示明显的重复阻塞信号。系统将继续积累真实任务结果，不根据少量样本提前改变业务规则。",
      );
    }
  }

  return {
    orderCount: orders.length,
    ordersWithTasks,
    ordersWithOpenTasks,
    totalTaskCount: currentOrderTasks.length,
    openCount,
    completedCount,
    dismissedCount,
    supersededCount,
    closedCount,
    outcomeNoteCount,
    completionRate,
    supersededRate,
    observations,
    generatedAt: Date.now(),
  };
}

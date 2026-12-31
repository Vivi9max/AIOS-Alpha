import "server-only";

import {
  listSpaceMakeoverRecords,
  type SpaceMakeoverRecord,
} from "@/lib/commercial/space-makeover-store";
import {
  listSpaceMakeoverCloseouts,
  type SpaceMakeoverCloseout,
} from "@/lib/commercial/space-makeover-closeout";
import {
  listSpaceMakeoverDeliveryVersions,
} from "@/lib/commercial/space-makeover-delivery-versions";
import {
  listSpaceMakeoverDeliveryShares,
} from "@/lib/commercial/space-makeover-delivery-access";

export type SpaceMakeoverFollowupStatus =
  | "NOT_READY"
  | "NEEDS_ARCHIVE"
  | "NEEDS_CUSTOMER_LINK"
  | "WAITING_FOR_CUSTOMER"
  | "NEEDS_ISSUE_CONFIRMATION"
  | "CUSTOMER_ACCEPTED";

export interface SpaceMakeoverFollowupResult {
  orderId: string;
  customerName: string;
  status: SpaceMakeoverFollowupStatus;
  title: string;
  reason: string;
  draft: string;
  canContactCustomer: boolean;
  archiveCount: number;
  hasActiveCustomerLink: boolean;
  customerAccepted: boolean | null;
  externalMessageSent: false;
}

function result(
  order: SpaceMakeoverRecord,
  values: Omit<
    SpaceMakeoverFollowupResult,
    "orderId" | "customerName" | "externalMessageSent"
  >,
): SpaceMakeoverFollowupResult {
  return {
    orderId: order.id,
    customerName: order.customerName,
    ...values,
    externalMessageSent: false,
  };
}

function buildInitialFollowup(
  order: SpaceMakeoverRecord,
): string {
  return (
    `${order.customerName}，您好！想跟进确认一下，` +
    "之前发送的空间优化方案和交付文件是否已经顺利收到？" +
    "您可以先看看布局建议、效果参考和预算说明是否符合之前沟通的需求。" +
    "如果有不清楚或希望进一步调整的地方，也欢迎直接告诉我们具体位置和问题。" +
    "我们会先核对已确认的服务范围，再与您沟通后续处理。"
  );
}

function buildIssueFollowup(
  order: SpaceMakeoverRecord,
  closeout: SpaceMakeoverCloseout,
): string {
  const feedback = closeout.customerFeedback.trim();

  const feedbackLine = feedback
    ? `您之前提到的情况是：「${feedback.slice(0, 500)}」。我们想进一步确认具体需要调整的位置或内容。`
    : "为了准确处理您尚未确认的部分，想请您指出具体不符合预期的位置或内容。";

  return (
    `${order.customerName}，您好！关于这次${order.spaceType}空间优化方案，` +
    "我们想继续确认您的实际使用感受。" +
    feedbackLine +
    "您可以告诉我们最希望优先处理的1至2个问题，" +
    "我们会先对照原始需求和已确认的服务范围核对，再回复您可行的处理方式。" +
    "在确认具体问题前，我们不会预先承诺额外服务或修改范围。"
  );
}

export async function getSpaceMakeoverFollowup(
  orderId: string,
): Promise<SpaceMakeoverFollowupResult> {
  const cleanId = orderId.trim();

  if (!/^sm-[0-9a-f-]{36}$/i.test(cleanId)) {
    throw new Error("SPACE_MAKEOVER_FOLLOWUP_INVALID_ORDER_ID");
  }

  const [orders, closeouts] = await Promise.all([
    listSpaceMakeoverRecords(),
    listSpaceMakeoverCloseouts(),
  ]);

  const order = orders.find((item) => item.id === cleanId);

  if (!order) {
    throw new Error("SPACE_MAKEOVER_FOLLOWUP_ORDER_NOT_FOUND");
  }

  const closeout =
    closeouts.find((item) => item.orderId === cleanId) ?? null;

  if (order.stage !== "delivered") {
    return result(order, {
      status: "NOT_READY",
      title: "订单尚未进入已交付阶段",
      reason:
        "当前订单状态不是已交付。请先完成正式交付，不要提前向客户发送交付验收跟进。",
      draft: "",
      canContactCustomer: false,
      archiveCount: 0,
      hasActiveCustomerLink: false,
      customerAccepted: closeout?.customerAccepted ?? null,
    });
  }

  const archive = await listSpaceMakeoverDeliveryVersions(cleanId);
  const archiveCount = archive.versions.length;

  if (archiveCount < 1) {
    return result(order, {
      status: "NEEDS_ARCHIVE",
      title: "需要先完成正式交付归档",
      reason:
        "订单已标记交付，但没有找到正式归档版本。请先检查交付文档和图片，再创建正式交付版本。",
      draft: "",
      canContactCustomer: false,
      archiveCount,
      hasActiveCustomerLink: false,
      customerAccepted: closeout?.customerAccepted ?? null,
    });
  }

  const shares = await listSpaceMakeoverDeliveryShares(cleanId);
  const now = Date.now();

  const hasActiveCustomerLink = shares.some(
    (share) =>
      share.revokedAt === null &&
      share.expiresAt > now,
  );

  if (!hasActiveCustomerLink) {
    return result(order, {
      status: "NEEDS_CUSTOMER_LINK",
      title: "需要先签发有效客户交付链接",
      reason:
        "当前没有有效的客户交付链接。请先签发或重新签发链接，确认客户能够安全访问正式交付内容。",
      draft: "",
      canContactCustomer: false,
      archiveCount,
      hasActiveCustomerLink: false,
      customerAccepted: closeout?.customerAccepted ?? null,
    });
  }

  if (closeout?.customerAccepted === true) {
    return result(order, {
      status: "CUSTOMER_ACCEPTED",
      title: "客户已确认验收",
      reason:
        "现有交付复盘已记录客户确认验收。Agent 不再生成重复跟进消息。",
      draft: "",
      canContactCustomer: false,
      archiveCount,
      hasActiveCustomerLink: true,
      customerAccepted: true,
    });
  }

  if (closeout && closeout.customerAccepted === false) {
    return result(order, {
      status: "NEEDS_ISSUE_CONFIRMATION",
      title: "需要确认客户尚未验收的具体问题",
      reason:
        "交付复盘记录显示客户尚未确认验收。建议先了解具体问题，再核对原报价和交付范围。",
      draft: buildIssueFollowup(order, closeout),
      canContactCustomer: true,
      archiveCount,
      hasActiveCustomerLink: true,
      customerAccepted: false,
    });
  }

  return result(order, {
    status: "WAITING_FOR_CUSTOMER",
    title: "等待客户反馈交付体验",
    reason:
      "订单已交付且存在正式归档和有效客户链接，但尚无客户验收复盘记录。建议先确认客户是否收到并查看交付内容。",
    draft: buildInitialFollowup(order),
    canContactCustomer: true,
    archiveCount,
    hasActiveCustomerLink: true,
    customerAccepted: null,
  });
}

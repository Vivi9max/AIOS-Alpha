import "server-only";

import {
  listSpaceMakeoverRecords,
  updateSpaceMakeoverRecord,
  type SpaceMakeoverRecord,
} from "@/lib/commercial/space-makeover-store";

import {
  listSpaceMakeoverQuotes,
  type SpaceMakeoverQuote,
} from "@/lib/commercial/space-makeover-quotes";

export type SpaceMakeoverAgentAction =
  | "CREATE_QUOTE"
  | "WAIT_CUSTOMER_CONFIRMATION"
  | "REVISE_QUOTE"
  | "VERIFY_PAYMENT"
  | "START_DESIGN"
  | "CONTINUE_DELIVERY"
  | "CUSTOMER_ACCEPTANCE"
  | "CLOSED";

export interface SpaceMakeoverAgentState {
  orderId: string;
  order: SpaceMakeoverRecord;
  latestQuote: SpaceMakeoverQuote | null;
  action: SpaceMakeoverAgentAction;
  canStartDesign: boolean;
  paymentVerified: boolean;
  reason: string;
}

async function loadOrder(
  orderId: string,
): Promise<SpaceMakeoverRecord> {
  const records = await listSpaceMakeoverRecords();

  const order = records.find(
    (record) => record.id === orderId,
  );

  if (!order) {
    throw new Error("SPACE_MAKEOVER_RECORD_NOT_FOUND");
  }

  return order;
}

async function loadLatestQuote(
  orderId: string,
): Promise<SpaceMakeoverQuote | null> {
  const quotes = await listSpaceMakeoverQuotes(orderId);

  return quotes[0] ?? null;
}

function isFullyPaid(
  order: SpaceMakeoverRecord,
  quote: SpaceMakeoverQuote,
): boolean {
  return (
    quote.amountFen > 0 &&
    order.quotedAmountFen === quote.amountFen &&
    order.paymentStatus === "paid" &&
    order.paidAmountFen >= quote.amountFen
  );
}

export async function syncAcceptedSpaceMakeoverQuote(
  orderId: string,
  quoteId: string,
) {
  const [order, quote] = await Promise.all([
    loadOrder(orderId),
    loadLatestQuote(orderId),
  ]);

  if (!quote || quote.id !== quoteId) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_QUOTE_NOT_LATEST",
    );
  }

  if (quote.decision !== "accepted") {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_QUOTE_NOT_ACCEPTED",
    );
  }

  if (
    !Number.isSafeInteger(quote.amountFen) ||
    quote.amountFen <= 0
  ) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_INVALID_QUOTE_AMOUNT",
    );
  }

  if (order.paidAmountFen > quote.amountFen) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_PAYMENT_EXCEEDS_QUOTE",
    );
  }

  if (
    order.paidAmountFen > 0 &&
    order.quotedAmountFen !== quote.amountFen
  ) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_EXISTING_PAYMENT_CONFLICT",
    );
  }

  const nextStage =
    order.stage === "delivered" ||
    order.stage === "closed"
      ? order.stage
      : isFullyPaid(order, quote)
        ? "in-progress"
        : "awaiting-payment";

  const updated = await updateSpaceMakeoverRecord(
    orderId,
    {
      quotedAmountFen: quote.amountFen,
      stage: nextStage,
    },
  );

  if (!updated) {
    throw new Error(
      "SPACE_MAKEOVER_RECORD_NOT_FOUND",
    );
  }

  return {
    order: updated,
    quote,
    paymentRequiredFen: Math.max(
      0,
      quote.amountFen - updated.paidAmountFen,
    ),
    paymentVerified: isFullyPaid(updated, quote),
    designMayStart: isFullyPaid(updated, quote),
  };
}

export async function recordSpaceMakeoverManualPayment(
  orderId: string,
  amountFen: number,
  verificationNote: string,
) {
  const [order, quote] = await Promise.all([
    loadOrder(orderId),
    loadLatestQuote(orderId),
  ]);

  if (!quote || quote.decision !== "accepted") {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_ACCEPTED_QUOTE_REQUIRED",
    );
  }

  if (quote.amountFen <= 0) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_INVALID_QUOTE_AMOUNT",
    );
  }

  if (order.quotedAmountFen !== quote.amountFen) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_QUOTE_NOT_SYNCED",
    );
  }

  if (
    !Number.isSafeInteger(amountFen) ||
    amountFen < order.paidAmountFen ||
    amountFen > quote.amountFen
  ) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_INVALID_PAYMENT_AMOUNT",
    );
  }

  const note = verificationNote
    .trim()
    .slice(0, 1000);

  if (note.length < 3) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_PAYMENT_NOTE_REQUIRED",
    );
  }

  const fullyPaid = amountFen >= quote.amountFen;

  const nextStage =
    order.stage === "delivered" ||
    order.stage === "closed"
      ? order.stage
      : fullyPaid
        ? "in-progress"
        : "awaiting-payment";

  const updated = await updateSpaceMakeoverRecord(
    orderId,
    {
      quotedAmountFen: quote.amountFen,
      paidAmountFen: amountFen,
      paymentNote: note,
      stage: nextStage,
    },
  );

  if (!updated) {
    throw new Error(
      "SPACE_MAKEOVER_RECORD_NOT_FOUND",
    );
  }

  const paymentVerified = isFullyPaid(
    updated,
    quote,
  );

  return {
    order: updated,
    paymentVerified,
    canStartDesign: paymentVerified,
    paymentRequiredFen: Math.max(
      0,
      quote.amountFen - updated.paidAmountFen,
    ),
  };
}

export async function assertSpaceMakeoverDesignAllowed(
  orderId: string,
): Promise<void> {
  const [order, quote] = await Promise.all([
    loadOrder(orderId),
    loadLatestQuote(orderId),
  ]);

  if (!quote || quote.decision !== "accepted") {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_ACCEPTED_QUOTE_REQUIRED",
    );
  }

  if (!isFullyPaid(order, quote)) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_PAYMENT_REQUIRED",
    );
  }

  if (
    order.stage === "closed" ||
    order.stage === "delivered"
  ) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_ORDER_CLOSED",
    );
  }
}

export async function getSpaceMakeoverAgentState(
  orderId: string,
): Promise<SpaceMakeoverAgentState> {
  const [order, quote] = await Promise.all([
    loadOrder(orderId),
    loadLatestQuote(orderId),
  ]);

  const paymentVerified =
    quote !== null && isFullyPaid(order, quote);

  let action: SpaceMakeoverAgentAction;
  let reason: string;

  if (order.stage === "closed") {
    action = "CLOSED";
    reason = "订单已经关闭。";
  } else if (order.stage === "delivered") {
    action = "CUSTOMER_ACCEPTANCE";
    reason = "交付已经完成，等待客户验收或后续处理。";
  } else if (!quote) {
    action = "CREATE_QUOTE";
    reason = "尚未创建正式报价。";
  } else if (quote.decision === "pending") {
    action = "WAIT_CUSTOMER_CONFIRMATION";
    reason = "正式报价已创建，等待客户确认。";
  } else if (
    quote.decision === "revision-requested"
  ) {
    action = "REVISE_QUOTE";
    reason = "客户提出报价修改意见，需要创建新版本。";
  } else if (quote.decision !== "accepted") {
    action = "CREATE_QUOTE";
    reason = "当前报价不可继续使用，需要创建新报价。";
  } else if (!paymentVerified) {
    action = "VERIFY_PAYMENT";
    reason = "报价已确认，等待人工核实实际到账。";
  } else if (order.stage === "review") {
    action = "CUSTOMER_ACCEPTANCE";
    reason = "方案已进入客户验收阶段。";
  } else {
    action = "CONTINUE_DELIVERY";
    reason = "报价和足额收款均已核实，可以继续设计与交付。";
  }

  return {
    orderId,
    order,
    latestQuote: quote,
    action,
    canStartDesign: paymentVerified,
    paymentVerified,
    reason,
  };
}

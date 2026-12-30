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

function latestQuote(
  quotes: SpaceMakeoverQuote[],
): SpaceMakeoverQuote | null {
  return [...quotes].sort(
    (a, b) => b.version - a.version,
  )[0] ?? null;
}

async function loadOrder(orderId: string) {
  const records = await listSpaceMakeoverRecords();
  const order = records.find(
    (record) => record.id === orderId,
  );

  if (!order) {
    throw new Error("SPACE_MAKEOVER_RECORD_NOT_FOUND");
  }

  return order;
}

async function loadLatestQuote(orderId: string) {
  const quotes = await listSpaceMakeoverQuotes(orderId);
  return latestQuote(quotes);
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

  const stage =
    order.paymentStatus === "paid"
      ? order.stage
      : "awaiting-payment";

  const updated = await updateSpaceMakeoverRecord(
    orderId,
    {
      quotedAmountFen: quote.amountFen,
      stage,
    },
  );

  if (!updated) {
    throw new Error("SPACE_MAKEOVER_RECORD_NOT_FOUND");
  }

  return {
    order: updated,
    quote,
    paymentRequiredFen: Math.max(
      0,
      quote.amountFen - updated.paidAmountFen,
    ),
    designMayStart: false,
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

  if (order.quotedAmountFen !== quote.amountFen) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_QUOTE_NOT_SYNCED",
    );
  }

  if (
    !Number.isSafeInteger(amountFen) ||
    amountFen < 0 ||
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

  let stage = fullyPaid
    ? "in-progress"
    : "awaiting-payment";

  if (
    order.stage === "delivered" ||
    order.stage === "closed"
  ) {
    if (!fullyPaid) {
      throw new Error(
        "SPACE_MAKEOVER_AGENT_CLOSED_ORDER_PAYMENT_CONFLICT",
      );
    }

    stage = order.stage;
  }

  const updated = await updateSpaceMakeoverRecord(
    orderId,
    {
      quotedAmountFen: quote.amountFen,
      paidAmountFen: amountFen,
      paymentNote: note,
      stage,
    },
  );

  if (!updated) {
    throw new Error("SPACE_MAKEOVER_RECORD_NOT_FOUND");
  }

  return {
    order: updated,
    paymentVerified:
      updated.paymentStatus === "paid" &&
      updated.paidAmountFen >= quote.amountFen,
    canStartDesign:
      updated.paymentStatus === "paid" &&
      updated.paidAmountFen >= quote.amountFen,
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

  if (
    order.quotedAmountFen !== quote.amountFen
  ) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_QUOTE_NOT_SYNCED",
    );
  }

  if (
    quote.amountFen <= 0 ||
    order.paymentStatus !== "paid" ||
    order.paidAmountFen < quote.amountFen
  ) {
    throw new Error(
      "SPACE_MAKEOVER_AGENT_PAYMENT_REQUIRED",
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
    Boolean(quote) &&
    order.paymentStatus === "paid" &&
    order.paidAmountFen >= order.quotedAmountFen &&
    order.quotedAmountFen === quote?.amountFen;

  let action: SpaceMakeoverAgentAction;
  let reason: string;

  if (
    order.stage === "closed" ||
    order.stage === "delivered"
  ) {
    action = "CUSTOMER_ACCEPTANCE";
    reason = "订单已交付或关闭，等待后续验收处理。";
  } else if (!quote) {
    action = "CREATE_QUOTE";
    reason = "尚无正式报价。";
  } else if (quote.decision === "pending") {
    action = "WAIT_CUSTOMER_CONFIRMATION";
    reason = "正式报价已发出，等待客户确认。";
  } else if (
    quote.decision === "revision-requested"
  ) {
    action = "REVISE_QUOTE";
    reason = "客户提出了报价修改意见。";
  } else if (quote.decision !== "accepted") {
    action = "CREATE_QUOTE";
    reason = "当前报价不可继续使用，需要创建新版本。";
  } else if (!paymentVerified) {
    action = "VERIFY_PAYMENT";
    reason = "报价已接受，等待人工核实足额到账。";
  } else if (order.stage === "review") {
    action = "CUSTOMER_ACCEPTANCE";
    reason = "方案已进入客户验收阶段。";
  } else if (
    order.stage === "in-progress"
  ) {
    action = "CONTINUE_DELIVERY";
    reason = "收款已核实，可以继续设计和交付。";
  } else {
    action = "START_DESIGN";
    reason = "报价和收款条件均已满足，可以开始设计。";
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

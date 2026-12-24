import "server-only";

import { storage } from "@/lib/server-storage";
import { listSpaceMakeoverRecords } from "@/lib/commercial/space-makeover-store";

export interface SpaceMakeoverCloseout {
  orderId: string;
  actualCostFen: number;
  productionMinutes: number;
  customerAccepted: boolean;
  customerFeedback: string;
  closeoutNotes: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
}

interface CloseoutState {
  revision: number;
  records: SpaceMakeoverCloseout[];
  updatedAt: number;
}

const STORAGE_KEY = "aios:founder:space-makeover-closeout";
const MAX_CAS_ATTEMPTS = 5;

function normalizeState(value: unknown): CloseoutState {
  if (value === null) {
    return { revision: 0, records: [], updatedAt: Date.now() };
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_STORAGE_CORRUPTED");
  }

  const candidate = value as Partial<CloseoutState>;

  if (
    !Number.isSafeInteger(candidate.revision) ||
    (candidate.revision ?? -1) < 1 ||
    !Array.isArray(candidate.records)
  ) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_STORAGE_CORRUPTED");
  }

  return {
    revision: candidate.revision as number,
    records: candidate.records as SpaceMakeoverCloseout[],
    updatedAt:
      typeof candidate.updatedAt === "number"
        ? candidate.updatedAt
        : Date.now(),
  };
}

async function assertDurableStorage(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_REDIS_REQUIRED");
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_REDIS_UNAVAILABLE");
  }
}

async function readState(): Promise<CloseoutState> {
  await assertDurableStorage();
  const stored = await storage.get<unknown>(STORAGE_KEY);
  return normalizeState(stored);
}

async function mutateState(
  mutate: (current: CloseoutState) => CloseoutState,
): Promise<CloseoutState> {
  await assertDurableStorage();

  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const current = await readState();
    const next = mutate(current);
    const nextState: CloseoutState = {
      ...next,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved = await storage.compareAndSetRevision(
      STORAGE_KEY,
      current.revision,
      nextState,
    );

    if (saved) return nextState;
  }

  throw new Error("SPACE_MAKEOVER_CLOSEOUT_CONCURRENT_UPDATE");
}

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, maxLength)
    : "";
}

function validInteger(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

export async function listSpaceMakeoverCloseouts(): Promise<SpaceMakeoverCloseout[]> {
  const state = await readState();
  return [...state.records].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveSpaceMakeoverCloseout(input: {
  orderId: string;
  actualCostFen: number;
  productionMinutes: number;
  customerAccepted: boolean;
  customerFeedback?: string;
  closeoutNotes?: string;
}): Promise<SpaceMakeoverCloseout> {
  const orderId = cleanText(input.orderId, 120);

  if (!/^sm-[0-9a-f-]{36}$/i.test(orderId)) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_INVALID_ORDER_ID");
  }

  if (!validInteger(input.actualCostFen, 100000000)) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_INVALID_COST");
  }

  if (!validInteger(input.productionMinutes, 1000000)) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_INVALID_TIME");
  }

  if (typeof input.customerAccepted !== "boolean") {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_INVALID_ACCEPTANCE");
  }

  const orders = await listSpaceMakeoverRecords();
  if (!orders.some((order) => order.id === orderId)) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_ORDER_NOT_FOUND");
  }

  const now = Date.now();
  let savedRecord: SpaceMakeoverCloseout | null = null;

  await mutateState((current) => {
    const index = current.records.findIndex((item) => item.orderId === orderId);
    const existing = index >= 0 ? current.records[index] : null;

    savedRecord = {
      orderId,
      actualCostFen: input.actualCostFen,
      productionMinutes: input.productionMinutes,
      customerAccepted: input.customerAccepted,
      customerFeedback: cleanText(input.customerFeedback, 3000),
      closeoutNotes: cleanText(input.closeoutNotes, 3000),
      revision: (existing?.revision ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      completedAt: input.customerAccepted
        ? existing?.completedAt ?? now
        : null,
    };

    const records = [...current.records];
    if (index >= 0) records[index] = savedRecord;
    else records.push(savedRecord);

    return { ...current, records };
  });

  if (!savedRecord) {
    throw new Error("SPACE_MAKEOVER_CLOSEOUT_SAVE_FAILED");
  }

  return savedRecord;
}

export async function getSpaceMakeoverCloseoutStats() {
  const [orders, closeouts] = await Promise.all([
    listSpaceMakeoverRecords(),
    listSpaceMakeoverCloseouts(),
  ]);

  const closeoutByOrder = new Map(
    closeouts.map((item) => [item.orderId, item]),
  );

  const completed = orders
    .map((order) => ({
      order,
      closeout: closeoutByOrder.get(order.id),
    }))
    .filter(
      (item): item is {
        order: (typeof orders)[number];
        closeout: SpaceMakeoverCloseout;
      } => Boolean(item.closeout),
    );

  const collectedFen = completed.reduce(
    (sum, item) => sum + item.order.paidAmountFen,
    0,
  );
  const actualCostFen = completed.reduce(
    (sum, item) => sum + item.closeout.actualCostFen,
    0,
  );
  const productionMinutes = completed.reduce(
    (sum, item) => sum + item.closeout.productionMinutes,
    0,
  );

  return {
    closeoutRecords: closeouts.length,
    acceptedOrders: closeouts.filter((item) => item.customerAccepted).length,
    collectedAmountFen: collectedFen,
    actualCostFen,
    contributionFen: collectedFen - actualCostFen,
    productionMinutes,
    contributionIsBeforeTaxAndOverhead: true,
    revenueUsesManuallyRecordedPayments: true,
  };
}

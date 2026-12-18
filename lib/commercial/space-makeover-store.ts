import "server-only";

import { randomUUID } from "node:crypto";

import {
  storage,
} from "@/lib/server-storage";

export type SpaceMakeoverPackage =
  | "diagnostic"
  | "single-space"
  | "full-plan";

export type SpaceMakeoverStage =
  | "new"
  | "quoted"
  | "awaiting-payment"
  | "in-progress"
  | "review"
  | "delivered"
  | "closed";

export type SpaceMakeoverPaymentStatus =
  | "unpaid"
  | "partial"
  | "paid";

export type SpaceMakeoverChannel =
  | "xiaohongshu"
  | "xianyu"
  | "douyin"
  | "wechat-channels"
  | "youtube"
  | "referral"
  | "other";

export interface SpaceMakeoverRecord {
  id: string;
  customerName: string;
  contact: string;
  city: string;
  sourceChannel: SpaceMakeoverChannel;
  propertyType: string;
  spaceType: string;
  dimensions: string;
  budget: string;
  style: string;
  goals: string;
  customerNotes: string;
  packageType: SpaceMakeoverPackage;
  quotedAmountFen: number;
  paidAmountFen: number;
  paymentStatus: SpaceMakeoverPaymentStatus;
  paymentNote: string;
  stage: SpaceMakeoverStage;
  deliveryNote: string;
  createdAt: number;
  updatedAt: number;
  paymentRecordedAt: number | null;
  deliveredAt: number | null;
}

interface SpaceMakeoverState {
  revision: number;
  records: SpaceMakeoverRecord[];
  updatedAt: number;
}

export interface CreateSpaceMakeoverInput {
  customerName: string;
  contact?: string;
  city: string;
  sourceChannel: SpaceMakeoverChannel;
  propertyType?: string;
  spaceType: string;
  dimensions?: string;
  budget?: string;
  style?: string;
  goals: string;
  customerNotes?: string;
  packageType: SpaceMakeoverPackage;
}

export interface UpdateSpaceMakeoverInput {
  stage?: SpaceMakeoverStage;
  quotedAmountFen?: number;
  paidAmountFen?: number;
  paymentNote?: string;
  deliveryNote?: string;
}

const STORAGE_KEY =
  "aios:founder:space-makeover";

const MAX_RECORDS = 1000;
const MAX_CAS_ATTEMPTS = 5;

const PACKAGE_PRICES: Record<
  SpaceMakeoverPackage,
  number
> = {
  diagnostic: 2900,
  "single-space": 9900,
  "full-plan": 19900,
};

function cleanText(
  value: unknown,
  maxLength = 2000,
): string {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isPackage(
  value: unknown,
): value is SpaceMakeoverPackage {
  return (
    value === "diagnostic" ||
    value === "single-space" ||
    value === "full-plan"
  );
}

function isChannel(
  value: unknown,
): value is SpaceMakeoverChannel {
  return (
    value === "xiaohongshu" ||
    value === "xianyu" ||
    value === "douyin" ||
    value === "wechat-channels" ||
    value === "youtube" ||
    value === "referral" ||
    value === "other"
  );
}

function isStage(
  value: unknown,
): value is SpaceMakeoverStage {
  return (
    value === "new" ||
    value === "quoted" ||
    value === "awaiting-payment" ||
    value === "in-progress" ||
    value === "review" ||
    value === "delivered" ||
    value === "closed"
  );
}

function isValidAmount(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 100000000
  );
}

function paymentStatus(
  paid: number,
  quoted: number,
): SpaceMakeoverPaymentStatus {
  if (paid <= 0) {
    return "unpaid";
  }

  if (paid >= quoted) {
    return "paid";
  }

  return "partial";
}

function normalizeState(
  value: unknown,
): SpaceMakeoverState {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return {
      revision: 0,
      records: [],
      updatedAt: Date.now(),
    };
  }

  const candidate =
    value as Partial<SpaceMakeoverState>;

  if (
    !Number.isSafeInteger(candidate.revision) ||
    (candidate.revision ?? -1) < 1 ||
    !Array.isArray(candidate.records)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_STORAGE_CORRUPTED",
    );
  }

  return {
    revision: candidate.revision as number,
    records: candidate.records as SpaceMakeoverRecord[],
    updatedAt:
      typeof candidate.updatedAt === "number"
        ? candidate.updatedAt
        : Date.now(),
  };
}

async function assertDurableStorage(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_REDIS_UNAVAILABLE",
    );
  }
}

async function readState(): Promise<SpaceMakeoverState> {
  await assertDurableStorage();

  const stored =
    await storage.get<unknown>(STORAGE_KEY);

  if (stored === null) {
    return {
      revision: 0,
      records: [],
      updatedAt: Date.now(),
    };
  }

  return normalizeState(stored);
}

async function mutateState(
  mutate: (
    current: SpaceMakeoverState,
  ) => SpaceMakeoverState,
): Promise<SpaceMakeoverState> {
  await assertDurableStorage();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = await readState();
    const next = mutate(current);

    const nextState: SpaceMakeoverState = {
      ...next,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved =
      await storage.compareAndSetRevision(
        STORAGE_KEY,
        current.revision,
        nextState,
      );

    if (saved) {
      return nextState;
    }
  }

  throw new Error(
    "SPACE_MAKEOVER_CONCURRENT_UPDATE",
  );
}

export async function getSpaceMakeoverHealth() {
  const health = await storage.health();

  return {
    success:
      storage.mode === "redis" &&
      health.success &&
      health.mode === "redis",
    mode: storage.mode,
    durableStorageRequired: true,
    writable:
      storage.mode === "redis" &&
      health.success,
    error: health.error ?? null,
  };
}

export async function listSpaceMakeoverRecords(): Promise<
  SpaceMakeoverRecord[]
> {
  const state = await readState();

  return [...state.records].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
}

export async function createSpaceMakeoverRecord(
  input: CreateSpaceMakeoverInput,
): Promise<SpaceMakeoverRecord> {
  const customerName =
    cleanText(input.customerName, 100);

  const city =
    cleanText(input.city, 100);

  const spaceType =
    cleanText(input.spaceType, 200);

  const goals =
    cleanText(input.goals, 2000);

  if (
    !customerName ||
    !city ||
    !spaceType ||
    !goals ||
    !isPackage(input.packageType) ||
    !isChannel(input.sourceChannel)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_INVALID_INPUT",
    );
  }

  const now = Date.now();

  const record: SpaceMakeoverRecord = {
    id: `sm-${randomUUID()}`,
    customerName,
    contact: cleanText(input.contact, 160),
    city,
    sourceChannel: input.sourceChannel,
    propertyType: cleanText(input.propertyType, 120),
    spaceType,
    dimensions: cleanText(input.dimensions, 300),
    budget: cleanText(input.budget, 200),
    style: cleanText(input.style, 200),
    goals,
    customerNotes: cleanText(input.customerNotes),
    packageType: input.packageType,
    quotedAmountFen: PACKAGE_PRICES[input.packageType],
    paidAmountFen: 0,
    paymentStatus: "unpaid",
    paymentNote: "",
    stage: "new",
    deliveryNote: "",
    createdAt: now,
    updatedAt: now,
    paymentRecordedAt: null,
    deliveredAt: null,
  };

  await mutateState((current) => {
    if (current.records.length >= MAX_RECORDS) {
      throw new Error(
        "SPACE_MAKEOVER_RECORD_LIMIT",
      );
    }

    return {
      ...current,
      records: [...current.records, record],
    };
  });

  return record;
}

export async function updateSpaceMakeoverRecord(
  id: string,
  updates: UpdateSpaceMakeoverInput,
): Promise<SpaceMakeoverRecord | null> {
  const cleanId = cleanText(id, 120);

  if (!cleanId) {
    throw new Error(
      "SPACE_MAKEOVER_INVALID_ID",
    );
  }

  if (
    updates.stage !== undefined &&
    !isStage(updates.stage)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_INVALID_STAGE",
    );
  }

  if (
    updates.quotedAmountFen !== undefined &&
    !isValidAmount(updates.quotedAmountFen)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_INVALID_QUOTE",
    );
  }

  if (
    updates.paidAmountFen !== undefined &&
    !isValidAmount(updates.paidAmountFen)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_INVALID_PAYMENT",
    );
  }

  let updatedRecord: SpaceMakeoverRecord | null = null;

  await mutateState((current) => {
    const index = current.records.findIndex(
      (record) => record.id === cleanId,
    );

    if (index < 0) {
      return current;
    }

    const existing = current.records[index];

    const quoted =
      updates.quotedAmountFen ??
      existing.quotedAmountFen;

    const paid =
      updates.paidAmountFen ??
      existing.paidAmountFen;

    if (paid > quoted) {
      throw new Error(
        "SPACE_MAKEOVER_PAYMENT_EXCEEDS_QUOTE",
      );
    }

    const now = Date.now();

    updatedRecord = {
      ...existing,
      stage: updates.stage ?? existing.stage,
      quotedAmountFen: quoted,
      paidAmountFen: paid,
      paymentStatus: paymentStatus(paid, quoted),
      paymentNote:
        updates.paymentNote !== undefined
          ? cleanText(updates.paymentNote, 1000)
          : existing.paymentNote,
      deliveryNote:
        updates.deliveryNote !== undefined
          ? cleanText(updates.deliveryNote, 4000)
          : existing.deliveryNote,
      paymentRecordedAt:
        updates.paidAmountFen !== undefined
          ? now
          : existing.paymentRecordedAt,
      deliveredAt:
        updates.stage === "delivered"
          ? now
          : existing.deliveredAt,
      updatedAt: now,
    };

    const records = [...current.records];
    records[index] = updatedRecord;

    return {
      ...current,
      records,
    };
  });

  return updatedRecord;
}

export async function getSpaceMakeoverStats() {
  const records = await listSpaceMakeoverRecords();

  return {
    totalRecords: records.length,
    activeRecords: records.filter(
      (record) =>
        record.stage !== "delivered" &&
        record.stage !== "closed",
    ).length,
    deliveredRecords: records.filter(
      (record) => record.stage === "delivered",
    ).length,
    quotedAmountFen: records.reduce(
      (sum, record) => sum + record.quotedAmountFen,
      0,
    ),
    manuallyRecordedPaidAmountFen: records.reduce(
      (sum, record) => sum + record.paidAmountFen,
      0,
    ),
    paymentRecordsAreManuallyEntered: true,
  };
}

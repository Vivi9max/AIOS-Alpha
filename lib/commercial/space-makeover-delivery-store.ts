import "server-only";

import { storage } from "@/lib/server-storage";
import { listSpaceMakeoverRecords } from "@/lib/commercial/space-makeover-store";

import {
  assertSpaceMakeoverDesignAllowed,
} from "@/lib/commercial/space-makeover-agent";

export interface SpaceMakeoverShoppingItem {
  id: string;
  name: string;
  specification: string;
  quantity: number;
  unit: string;
  unitPriceFen: number;
  note: string;
}

export interface SpaceMakeoverDeliveryDocument {
  orderId: string;
  revision: number;
  version: number;
  problemSummary: string;
  layoutPlan: string;
  designNotes: string;
  imageReferences: string[];
  shoppingItems: SpaceMakeoverShoppingItem[];
  budgetNotes: string;
  customerHandover: string;
  updatedAt: number;
}

interface StoredDeliveryState {
  revision: number;
  document: SpaceMakeoverDeliveryDocument;
}

const KEY_PREFIX =
  "aios:founder:space-makeover:delivery:";

const MAX_TEXT = 8000;
const MAX_ITEMS = 100;
const MAX_IMAGES = 20;
const MAX_PRICE_FEN = 100000000;

function cleanText(
  value: unknown,
  max = MAX_TEXT,
): string {
  return typeof value === "string"
    ? value.replace(/\r\n/g, "\n").trim().slice(0, max)
    : "";
}

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function assertValidOrderId(
  orderId: string,
): void {
  if (!/^sm-[0-9a-f-]{36}$/i.test(orderId)) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_INVALID_ORDER_ID",
    );
  }
}

function normalizeDocument(
  orderId: string,
  value: unknown,
  revision: number,
): SpaceMakeoverDeliveryDocument {
  if (!isObject(value)) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_INVALID_DOCUMENT",
    );
  }

  const rawItems = Array.isArray(value.shoppingItems)
    ? value.shoppingItems
    : [];

  if (rawItems.length > MAX_ITEMS) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_TOO_MANY_ITEMS",
    );
  }

  const shoppingItems = rawItems.map(
    (item, index) => {
      if (!isObject(item)) {
        throw new Error(
          "SPACE_MAKEOVER_DELIVERY_INVALID_ITEM",
        );
      }

      const quantity = item.quantity;
      const unitPriceFen = item.unitPriceFen;

      if (
        typeof quantity !== "number" ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        quantity > 10000 ||
        typeof unitPriceFen !== "number" ||
        !Number.isSafeInteger(unitPriceFen) ||
        unitPriceFen < 0 ||
        unitPriceFen > MAX_PRICE_FEN
      ) {
        throw new Error(
          "SPACE_MAKEOVER_DELIVERY_INVALID_ITEM_AMOUNT",
        );
      }

      return {
        id:
          cleanText(item.id, 80) ||
          `item-${index + 1}`,
        name: cleanText(item.name, 160),
        specification: cleanText(
          item.specification,
          240,
        ),
        quantity,
        unit: cleanText(item.unit, 24) || "件",
        unitPriceFen,
        note: cleanText(item.note, 500),
      };
    },
  );

  const imageReferences =
    Array.isArray(value.imageReferences)
      ? value.imageReferences
          .slice(0, MAX_IMAGES)
          .map((item) => cleanText(item, 500))
          .filter(Boolean)
      : [];

  return {
    orderId,
    revision,
    version: revision === 0 ? 1 : revision,
    problemSummary: cleanText(value.problemSummary),
    layoutPlan: cleanText(value.layoutPlan),
    designNotes: cleanText(value.designNotes),
    imageReferences,
    shoppingItems,
    budgetNotes: cleanText(value.budgetNotes),
    customerHandover: cleanText(
      value.customerHandover,
    ),
    updatedAt: revision === 0 ? 0 : Date.now(),
  };
}

function emptyDocument(
  orderId: string,
): SpaceMakeoverDeliveryDocument {
  return {
    orderId,
    revision: 0,
    version: 1,
    problemSummary: "",
    layoutPlan: "",
    designNotes: "",
    imageReferences: [],
    shoppingItems: [],
    budgetNotes: "",
    customerHandover: "",
    updatedAt: 0,
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error("SPACE_MAKEOVER_REDIS_REQUIRED");
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_REDIS_UNAVAILABLE",
    );
  }
}

async function assertOrderExists(
  orderId: string,
): Promise<void> {
  const records = await listSpaceMakeoverRecords();

  if (!records.some((record) => record.id === orderId)) {
    throw new Error(
      "SPACE_MAKEOVER_RECORD_NOT_FOUND",
    );
  }
}

function storageKey(orderId: string): string {
  return `${KEY_PREFIX}${orderId}`;
}

export async function getSpaceMakeoverDelivery(
  orderId: string,
): Promise<SpaceMakeoverDeliveryDocument> {
  assertValidOrderId(orderId);
  await assertReady();
  await assertOrderExists(orderId);

  const stored = await storage.get<unknown>(
    storageKey(orderId),
  );

  if (stored === null) {
    return emptyDocument(orderId);
  }

  if (
    !isObject(stored) ||
    !Number.isSafeInteger(stored.revision) ||
    Number(stored.revision) < 1 ||
    !isObject(stored.document)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_STORAGE_CORRUPTED",
    );
  }

  return normalizeDocument(
    orderId,
    stored.document,
    Number(stored.revision),
  );
}

export async function saveSpaceMakeoverDelivery(
  orderId: string,
  expectedRevision: number,
  input: unknown,
): Promise<SpaceMakeoverDeliveryDocument> {
  assertValidOrderId(orderId);

  await assertReady();
  await assertOrderExists(orderId);

  // Server-side payment and quote gate.
  await assertSpaceMakeoverDesignAllowed(orderId);

  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0
  ) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_INVALID_REVISION",
    );
  }

  const key = storageKey(orderId);
  const current = await storage.get<unknown>(key);

  let currentRevision = 0;

  if (current !== null) {
    if (
      !isObject(current) ||
      !Number.isSafeInteger(current.revision) ||
      Number(current.revision) < 1
    ) {
      throw new Error(
        "SPACE_MAKEOVER_DELIVERY_STORAGE_CORRUPTED",
      );
    }

    currentRevision = Number(current.revision);
  }

  if (currentRevision !== expectedRevision) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_REVISION_CONFLICT",
    );
  }

  const nextRevision = currentRevision + 1;

  const document = normalizeDocument(
    orderId,
    input,
    nextRevision,
  );

  const state: StoredDeliveryState = {
    revision: nextRevision,
    document,
  };

  const saved = await storage.compareAndSetRevision(
    key,
    currentRevision,
    state,
  );

  if (!saved) {
    throw new Error(
      "SPACE_MAKEOVER_DELIVERY_REVISION_CONFLICT",
    );
  }

  return document;
}

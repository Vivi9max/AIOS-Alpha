import "server-only";

import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";

import { storage } from "@/lib/server-storage";
import {
  listSpaceMakeoverRecords,
  type SpaceMakeoverPackage,
} from "@/lib/commercial/space-makeover-store";

export type SpaceMakeoverQuoteDecision =
  | "pending"
  | "accepted"
  | "revision-requested"
  | "revoked";

export interface SpaceMakeoverQuoteInput {
  packageType: SpaceMakeoverPackage;
  title: string;
  scope: string;
  amountFen: number;
  deliveryDays: number;
  revisionCount: number;
  validityDays: number;
  terms?: string;
}

export interface SpaceMakeoverQuote {
  id: string;
  orderId: string;
  version: number;
  packageType: SpaceMakeoverPackage;
  title: string;
  scope: string;
  amountFen: number;
  deliveryDays: number;
  revisionCount: number;
  terms: string;
  createdAt: number;
  expiresAt: number;
  decision: SpaceMakeoverQuoteDecision;
  decisionAt: number | null;
  customerMessage: string;
}

export interface SpaceMakeoverQuoteWithLink {
  quote: SpaceMakeoverQuote;
  token: string;
}

interface StoredQuote extends SpaceMakeoverQuote {
  tokenHash: string;
}

interface QuoteState {
  revision: number;
  quotes: StoredQuote[];
  updatedAt: number;
}

const KEY_PREFIX = "aios:space-makeover:quotes:";
const ORDER_ID_PATTERN = /^sm-[0-9a-f-]{36}$/i;
const MAX_QUOTES_PER_ORDER = 30;
const MAX_CAS_ATTEMPTS = 5;

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isPackage(value: unknown): value is SpaceMakeoverPackage {
  return (
    value === "diagnostic" ||
    value === "single-space" ||
    value === "full-plan"
  );
}

function assertOrderId(orderId: string): void {
  if (!ORDER_ID_PATTERN.test(orderId)) {
    throw new Error("SPACE_MAKEOVER_QUOTE_INVALID_ORDER_ID");
  }
}

async function assertDurableStorage(): Promise<void> {
  const health = await storage.health();

  if (
    storage.mode !== "redis" ||
    !health.success ||
    health.mode !== "redis"
  ) {
    throw new Error("SPACE_MAKEOVER_QUOTE_STORAGE_UNAVAILABLE");
  }
}

function emptyState(): QuoteState {
  return {
    revision: 0,
    quotes: [],
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): QuoteState {
  if (value === null) return emptyState();

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error("SPACE_MAKEOVER_QUOTE_STORAGE_CORRUPTED");
  }

  const candidate = value as Partial<QuoteState>;

  if (
    !Number.isSafeInteger(candidate.revision) ||
    (candidate.revision ?? -1) < 0 ||
    !Array.isArray(candidate.quotes)
  ) {
    throw new Error("SPACE_MAKEOVER_QUOTE_STORAGE_CORRUPTED");
  }

  return {
    revision: candidate.revision as number,
    quotes: candidate.quotes as StoredQuote[],
    updatedAt:
      typeof candidate.updatedAt === "number"
        ? candidate.updatedAt
        : Date.now(),
  };
}

async function readState(orderId: string): Promise<QuoteState> {
  await assertDurableStorage();

  const value = await storage.get<unknown>(
    KEY_PREFIX + orderId,
  );

  return normalizeState(value);
}

async function mutateState(
  orderId: string,
  mutate: (current: QuoteState) => QuoteState,
): Promise<QuoteState> {
  await assertDurableStorage();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = await readState(orderId);
    const changed = mutate(current);

    const next: QuoteState = {
      ...changed,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved = await storage.compareAndSetRevision(
      KEY_PREFIX + orderId,
      current.revision,
      next,
    );

    if (saved) return next;
  }

  throw new Error("SPACE_MAKEOVER_QUOTE_CONCURRENT_UPDATE");
}

function hashToken(token: string): string {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

function tokenMatches(
  candidate: string,
  expectedHash: string,
): boolean {
  const actual = Buffer.from(hashToken(candidate), "hex");
  const expected = Buffer.from(expectedHash, "hex");

  return (
    actual.length === expected.length &&
    timingSafeEqual(actual, expected)
  );
}

function toPublicQuote(
  quote: StoredQuote,
): SpaceMakeoverQuote {
  const { tokenHash: _tokenHash, ...publicQuote } = quote;
  return publicQuote;
}

async function findQuoteByToken(
  orderId: string,
  token: string,
): Promise<StoredQuote | null> {
  assertOrderId(orderId);

  if (!token || token.length > 256) return null;

  const state = await readState(orderId);
  const now = Date.now();

  for (const quote of state.quotes) {
    if (
      quote.decision !== "revoked" &&
      quote.expiresAt > now &&
      tokenMatches(token, quote.tokenHash)
    ) {
      return quote;
    }
  }

  return null;
}

export async function listSpaceMakeoverQuotes(
  orderId: string,
): Promise<SpaceMakeoverQuote[]> {
  assertOrderId(orderId);

  const state = await readState(orderId);

  return [...state.quotes]
    .sort((a, b) => b.version - a.version)
    .map(toPublicQuote);
}

export async function createSpaceMakeoverQuote(
  orderId: string,
  input: SpaceMakeoverQuoteInput,
): Promise<SpaceMakeoverQuoteWithLink> {
  assertOrderId(orderId);

  const title = cleanText(input?.title, 120);
  const scope = cleanText(input?.scope, 4000);
  const terms = cleanText(input?.terms ?? "", 4000);

  const amountFen = input?.amountFen;
  const deliveryDays = input?.deliveryDays;
  const revisionCount = input?.revisionCount;
  const validityDays = input?.validityDays;

  if (
    !isPackage(input?.packageType) ||
    !title ||
    !scope ||
    !Number.isSafeInteger(amountFen) ||
    amountFen < 0 ||
    amountFen > 100000000 ||
    !Number.isSafeInteger(deliveryDays) ||
    deliveryDays < 1 ||
    deliveryDays > 365 ||
    !Number.isSafeInteger(revisionCount) ||
    revisionCount < 0 ||
    revisionCount > 20 ||
    !Number.isSafeInteger(validityDays) ||
    validityDays < 1 ||
    validityDays > 90
  ) {
    throw new Error("SPACE_MAKEOVER_QUOTE_INVALID_INPUT");
  }

  const orders = await listSpaceMakeoverRecords();

  if (!orders.some((order) => order.id === orderId)) {
    throw new Error("SPACE_MAKEOVER_QUOTE_ORDER_NOT_FOUND");
  }

  const now = Date.now();
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashToken(token);

  let created: StoredQuote | null = null;

  await mutateState(orderId, (current) => {
    if (current.quotes.length >= MAX_QUOTES_PER_ORDER) {
      throw new Error("SPACE_MAKEOVER_QUOTE_LIMIT_REACHED");
    }

    const version =
      current.quotes.reduce(
        (max, quote) => Math.max(max, quote.version),
        0,
      ) + 1;

    created = {
      id: randomUUID(),
      orderId,
      version,
      packageType: input.packageType,
      title,
      scope,
      amountFen,
      deliveryDays,
      revisionCount,
      terms,
      createdAt: now,
      expiresAt:
        now + validityDays * 24 * 60 * 60 * 1000,
      decision: "pending",
      decisionAt: null,
      customerMessage: "",
      tokenHash,
    };

    return {
      ...current,
      quotes: [...current.quotes, created],
    };
  });

  if (!created) {
    throw new Error("SPACE_MAKEOVER_QUOTE_CREATE_FAILED");
  }

  return {
    quote: toPublicQuote(created),
    token,
  };
}

export async function getPublicSpaceMakeoverQuote(
  orderId: string,
  token: string,
): Promise<SpaceMakeoverQuote | null> {
  const quote = await findQuoteByToken(orderId, token);

  return quote ? toPublicQuote(quote) : null;
}

export async function decideSpaceMakeoverQuote(
  orderId: string,
  token: string,
  decision: "accepted" | "revision-requested",
  message = "",
): Promise<SpaceMakeoverQuote | null> {
  const matched = await findQuoteByToken(orderId, token);

  if (!matched || matched.decision !== "pending") {
    return null;
  }

  const customerMessage = cleanText(message, 2000);

  if (
    decision === "revision-requested" &&
    !customerMessage
  ) {
    throw new Error(
      "SPACE_MAKEOVER_QUOTE_MESSAGE_REQUIRED",
    );
  }

  let updated: StoredQuote | null = null;

  await mutateState(orderId, (current) => {
    const index = current.quotes.findIndex(
      (quote) =>
        quote.id === matched.id &&
        quote.tokenHash === matched.tokenHash &&
        quote.decision === "pending" &&
        quote.expiresAt > Date.now(),
    );

    if (index < 0) return current;

    const quotes = [...current.quotes];

    updated = {
      ...quotes[index],
      decision,
      decisionAt: Date.now(),
      customerMessage,
    };

    quotes[index] = updated;

    return {
      ...current,
      quotes,
    };
  });

  return updated ? toPublicQuote(updated) : null;
}

export async function revokeSpaceMakeoverQuote(
  orderId: string,
  quoteId: string,
): Promise<boolean> {
  assertOrderId(orderId);

  const cleanQuoteId = cleanText(quoteId, 80);

  if (!cleanQuoteId) return false;

  let revoked = false;

  await mutateState(orderId, (current) => {
    const index = current.quotes.findIndex(
      (quote) =>
        quote.id === cleanQuoteId &&
        quote.decision !== "revoked",
    );

    if (index < 0) return current;

    const quotes = [...current.quotes];

    quotes[index] = {
      ...quotes[index],
      decision: "revoked",
      decisionAt: Date.now(),
    };

    revoked = true;

    return {
      ...current,
      quotes,
    };
  });

  return revoked;
}

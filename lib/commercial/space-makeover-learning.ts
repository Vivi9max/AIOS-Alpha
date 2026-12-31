import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { storage } from "@/lib/server-storage";
import {
  listSpaceMakeoverRecords,
  type SpaceMakeoverRecord,
} from "@/lib/commercial/space-makeover-store";
import {
  listSpaceMakeoverQuotes,
  type SpaceMakeoverQuote,
} from "@/lib/commercial/space-makeover-quotes";
import {
  listSpaceMakeoverDeliveryVersions,
  type SpaceMakeoverDeliveryVersion,
} from "@/lib/commercial/space-makeover-delivery-versions";
import {
  listSpaceMakeoverCloseouts,
  type SpaceMakeoverCloseout,
} from "@/lib/commercial/space-makeover-closeout";

export type SpaceMakeoverLearningStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "revoked";

export type SpaceMakeoverLearningKind =
  | "CUSTOMER_PATTERN"
  | "QUOTE_PATTERN"
  | "DELIVERY_PATTERN"
  | "DELIVERY_OUTCOME"
  | "INPUT_QUALITY";

export interface SpaceMakeoverLearningSource {
  orderId: string;
  quoteIds: string[];
  deliveryVersionIds: string[];
}

export interface SpaceMakeoverLearningMetrics {
  sampleCount: number;
  deliveredCount: number;
  paidOrderCount: number;
  fullyPaidOrderCount: number;
  quoteRevisionRequests: number;
  quoteRevisionRate: number;
  averageDeliveryDays: number | null;
  missingDimensionsCount: number;
  missingBudgetCount: number;
  missingStyleCount: number;
  archivedDeliveryCount: number;

  closeoutCount?: number;
  customerAcceptedCount?: number;
  customerAcceptanceRate?: number;
  averageActualCostFen?: number | null;
  averageProductionMinutes?: number | null;
}

export interface SpaceMakeoverLearningCandidate {
  id: string;
  fingerprint: string;
  kind: SpaceMakeoverLearningKind;
  title: string;
  summary: string;
  recommendation: string;
  metrics: SpaceMakeoverLearningMetrics;
  sources: SpaceMakeoverLearningSource[];
  status: SpaceMakeoverLearningStatus;
  createdAt: number;
  reviewedAt: number | null;
  reviewNote: string;
}

export interface SpaceMakeoverApprovedKnowledge {
  id: string;
  candidateId: string;
  version: number;
  kind: SpaceMakeoverLearningKind;
  title: string;
  rule: string;
  metrics: SpaceMakeoverLearningMetrics;
  sourceCount: number;
  approvedAt: number;
  revokedAt: number | null;
  useCount: number;
  lastUsedAt: number | null;
  activation?: "automatic" | "manual";
  activationReason?: string;
}

interface LearningState {
  revision: number;
  candidates: SpaceMakeoverLearningCandidate[];
  knowledge: SpaceMakeoverApprovedKnowledge[];
  updatedAt: number;
}

export interface SpaceMakeoverLearningOverview {
  revision: number;
  candidateCount: number;
  pendingCount: number;
  approvedCount: number;
  rejectedCount: number;
  revokedCount: number;
  activeKnowledgeCount: number;
  sourceOrderCount: number;
  generatedAt: number;
}

const STORAGE_KEY = "aios:founder:space-makeover:learning";

const MAX_CANDIDATES = 200;
const MAX_KNOWLEDGE = 300;
const MAX_CAS_ATTEMPTS = 5;
const MAX_SOURCE_ORDERS = 1000;
const MAX_SOURCE_IDS_PER_ORDER = 500;

function isObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function cleanText(
  value: unknown,
  maxLength = 500,
): string {
  if (typeof value !== "string") {
    return "";
  }

  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function emptyState(): LearningState {
  return {
    revision: 0,
    candidates: [],
    knowledge: [],
    updatedAt: Date.now(),
  };
}

function normalizeState(value: unknown): LearningState {
  if (value === null) {
    return emptyState();
  }

  if (!isObject(value)) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_STORAGE_CORRUPTED",
    );
  }

  if (
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    !Array.isArray(value.candidates) ||
    !Array.isArray(value.knowledge)
  ) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_STORAGE_CORRUPTED",
    );
  }

  if (
    value.candidates.length > MAX_CANDIDATES ||
    value.knowledge.length > MAX_KNOWLEDGE
  ) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_STORAGE_CORRUPTED",
    );
  }

  return {
    revision: Number(value.revision),
    candidates:
      value.candidates as SpaceMakeoverLearningCandidate[],
    knowledge:
      value.knowledge as SpaceMakeoverApprovedKnowledge[],
    updatedAt:
      typeof value.updatedAt === "number" &&
      Number.isFinite(value.updatedAt)
        ? value.updatedAt
        : Date.now(),
  };
}

async function assertReady(): Promise<void> {
  if (storage.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_REDIS_REQUIRED",
    );
  }

  const health = await storage.health();

  if (!health.success || health.mode !== "redis") {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_REDIS_UNAVAILABLE",
    );
  }
}

async function readState(): Promise<LearningState> {
  await assertReady();

  const stored = await storage.get<unknown>(STORAGE_KEY);

  return normalizeState(stored);
}

async function mutateState(
  mutate: (current: LearningState) => LearningState,
): Promise<LearningState> {
  await assertReady();

  for (
    let attempt = 0;
    attempt < MAX_CAS_ATTEMPTS;
    attempt += 1
  ) {
    const current = await readState();
    const changed = mutate(current);

    const next: LearningState = {
      ...changed,
      revision: current.revision + 1,
      updatedAt: Date.now(),
    };

    const saved = await storage.compareAndSetRevision(
      STORAGE_KEY,
      current.revision,
      next,
    );

    if (saved) {
      return next;
    }
  }

  throw new Error(
    "SPACE_MAKEOVER_LEARNING_CONCURRENT_UPDATE",
  );
}

function fingerprint(
  kind: SpaceMakeoverLearningKind,
  key: string,
): string {
  return createHash("sha256")
    .update(`${kind}:${key}`)
    .digest("hex");
}

function emptyMetrics(): SpaceMakeoverLearningMetrics {
  return {
    sampleCount: 0,
    deliveredCount: 0,
    paidOrderCount: 0,
    fullyPaidOrderCount: 0,
    quoteRevisionRequests: 0,
    quoteRevisionRate: 0,
    averageDeliveryDays: null,
    missingDimensionsCount: 0,
    missingBudgetCount: 0,
    missingStyleCount: 0,
    archivedDeliveryCount: 0,
  };
}

function getDeliveryDays(
  order: SpaceMakeoverRecord,
): number | null {
  if (
    !Number.isFinite(order.createdAt) ||
    !Number.isFinite(order.deliveredAt) ||
    !order.deliveredAt ||
    order.deliveredAt < order.createdAt
  ) {
    return null;
  }

  return (
    order.deliveredAt - order.createdAt
  ) / (24 * 60 * 60 * 1000);
}

interface OrderSnapshot {
  order: SpaceMakeoverRecord;
  quotes: SpaceMakeoverQuote[];
  versions: SpaceMakeoverDeliveryVersion[];
  closeout: SpaceMakeoverCloseout | null;
}

async function loadSnapshots(): Promise<OrderSnapshot[]> {
  const [orders, closeouts] = await Promise.all([
    listSpaceMakeoverRecords(),
    listSpaceMakeoverCloseouts(),
  ]);

  if (orders.length > MAX_SOURCE_ORDERS) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_SOURCE_LIMIT",
    );
  }

  const closeoutByOrder = new Map(
    closeouts.map((item) => [item.orderId, item]),
  );

  return Promise.all(
    orders.map(async (order) => {
      const [quotes, archive] = await Promise.all([
        listSpaceMakeoverQuotes(order.id),
        listSpaceMakeoverDeliveryVersions(order.id),
      ]);

      if (
        quotes.length > MAX_SOURCE_IDS_PER_ORDER ||
        archive.versions.length > MAX_SOURCE_IDS_PER_ORDER
      ) {
        throw new Error(
          "SPACE_MAKEOVER_LEARNING_SOURCE_LIMIT",
        );
      }

      return {
        order,
        quotes,
        versions: archive.versions,
        closeout: closeoutByOrder.get(order.id) ?? null,
      };
    }),
  );
}

function makeSource(
  snapshot: OrderSnapshot,
): SpaceMakeoverLearningSource {
  return {
    orderId: snapshot.order.id,
    quoteIds: snapshot.quotes.map((quote) => quote.id),
    deliveryVersionIds:
      snapshot.versions.map((version) => version.id),
  };
}

function createCandidate(
  input: {
    kind: SpaceMakeoverLearningKind;
    key: string;
    title: string;
    summary: string;
    recommendation: string;
    metrics: SpaceMakeoverLearningMetrics;
    sources: SpaceMakeoverLearningSource[];
  },
): SpaceMakeoverLearningCandidate {
  return {
    id: `sml-${randomUUID()}`,
    fingerprint: fingerprint(input.kind, input.key),
    kind: input.kind,
    title: cleanText(input.title, 120),
    summary: cleanText(input.summary, 1000),
    recommendation: cleanText(
      input.recommendation,
      1500,
    ),
    metrics: { ...input.metrics },
    sources: input.sources,
    status: "pending",
    createdAt: Date.now(),
    reviewedAt: null,
    reviewNote: "",
  };
}

function aggregateInputQuality(
  snapshots: OrderSnapshot[],
): SpaceMakeoverLearningCandidate | null {
  const count = snapshots.length;

  if (count < 2) {
    return null;
  }

  const metrics = emptyMetrics();

  metrics.sampleCount = count;
  metrics.missingDimensionsCount =
    snapshots.filter(
      ({ order }) => !cleanText(order.dimensions),
    ).length;
  metrics.missingBudgetCount =
    snapshots.filter(
      ({ order }) => !cleanText(order.budget),
    ).length;
  metrics.missingStyleCount =
    snapshots.filter(
      ({ order }) => !cleanText(order.style),
    ).length;

  const incomplete =
    metrics.missingDimensionsCount +
    metrics.missingBudgetCount +
    metrics.missingStyleCount;

  if (incomplete === 0) {
    return null;
  }

  return createCandidate({
    kind: "INPUT_QUALITY",
    key: "order-intake-completeness-v1",
    title: "客户需求资料完整性",
    summary:
      `${count} 笔订单中，尺寸资料缺失 ${metrics.missingDimensionsCount} 笔，预算资料缺失 ${metrics.missingBudgetCount} 笔，风格资料缺失 ${metrics.missingStyleCount} 笔。统计不包含客户身份信息或原始沟通内容。`,
    recommendation:
      "在开始方案设计前，优先检查空间尺寸、预算范围和风格偏好。资料不足时先向客户补充确认，不根据缺失信息猜测尺寸或预算。",
    metrics,
    sources: snapshots.map(makeSource),
  });
}

function aggregateQuotePattern(
  snapshots: OrderSnapshot[],
): SpaceMakeoverLearningCandidate | null {
  const count = snapshots.length;

  if (count < 2) {
    return null;
  }

  const revisionSnapshots = snapshots.filter(
    ({ quotes }) =>
      quotes.some(
        (quote) =>
          quote.decision === "revision-requested",
      ),
  );

  if (revisionSnapshots.length === 0) {
    return null;
  }

  const metrics = emptyMetrics();

  metrics.sampleCount = count;
  metrics.quoteRevisionRequests =
    revisionSnapshots.length;
  metrics.quoteRevisionRate =
    revisionSnapshots.length / count;

  return createCandidate({
    kind: "QUOTE_PATTERN",
    key: "quote-revision-frequency-v1",
    title: "客户报价修改情况",
    summary:
      `${revisionSnapshots.length} / ${count} 笔订单出现过报价修改请求，比例约为 ${Math.round(metrics.quoteRevisionRate * 100)}%。未保存客户原始留言，也不推断修改原因。`,
    recommendation:
      "创建报价时明确服务范围、交付内容、交付周期和修改次数。客户提出修改时，先确认变更范围，再创建新报价版本；不得将客户的修改请求自动视为接受报价。",
    metrics,
    sources: revisionSnapshots.map(makeSource),
  });
}

function aggregateDeliveryPattern(
  snapshots: OrderSnapshot[],
): SpaceMakeoverLearningCandidate | null {
  const delivered = snapshots.filter(
    ({ order }) => order.stage === "delivered",
  );

  if (delivered.length < 2) {
    return null;
  }

  const durations = delivered
    .map(({ order }) => getDeliveryDays(order))
    .filter(
      (value): value is number =>
        value !== null && Number.isFinite(value),
    );

  const archivedCount = delivered.reduce(
    (sum, snapshot) =>
      sum + snapshot.versions.length,
    0,
  );

  const metrics = emptyMetrics();

  metrics.sampleCount = snapshots.length;
  metrics.deliveredCount = delivered.length;
  metrics.archivedDeliveryCount = archivedCount;
  metrics.averageDeliveryDays =
    durations.length > 0
      ? Math.round(
          (
            durations.reduce(
              (sum, value) => sum + value,
              0,
            ) / durations.length
          ) * 10,
        ) / 10
      : null;

  return createCandidate({
    kind: "DELIVERY_PATTERN",
    key: "delivery-completion-pattern-v1",
    title: "已完成订单交付模式",
    summary:
      `目前有 ${delivered.length} 笔已完成订单，归档交付版本共 ${archivedCount} 个。${metrics.averageDeliveryDays === null ? "现有时间数据不足以计算平均交付周期。" : `可计算订单的平均交付周期约为 ${metrics.averageDeliveryDays} 天。`}`,
    recommendation:
      "正式交付前检查问题诊断、布局方案、设计说明、图片引用、家具清单、预算说明和客户交接内容。只有客户实际确认的内容才能作为验收结果，不以生成文件或内部归档代替客户验收。",
    metrics,
    sources: delivered.map(makeSource),
  });
}

/**
 * v0.11:
 * 从现有订单复盘记录中提取交付结果统计。
 *
 * 只读取结构化统计字段：
 * - actualCostFen
 * - productionMinutes
 * - customerAccepted
 *
 * 不读取或传播 customerFeedback 和 closeoutNotes。
 * 不将内部复盘数据写回订单或复盘存储。
 */
function aggregateDeliveryOutcome(
  snapshots: OrderSnapshot[],
): SpaceMakeoverLearningCandidate | null {
  const completed = snapshots.filter(
    (snapshot) => snapshot.closeout !== null,
  );

  if (completed.length === 0) {
    return null;
  }

  const acceptedCount = completed.filter(
    (snapshot) =>
      snapshot.closeout?.customerAccepted === true,
  ).length;

  const totalCostFen = completed.reduce(
    (sum, snapshot) =>
      sum + (snapshot.closeout?.actualCostFen ?? 0),
    0,
  );

  const totalProductionMinutes = completed.reduce(
    (sum, snapshot) =>
      sum + (snapshot.closeout?.productionMinutes ?? 0),
    0,
  );

  const acceptanceRate =
    acceptedCount / completed.length;

  const averageActualCostFen = Math.round(
    totalCostFen / completed.length,
  );

  const averageProductionMinutes = Math.round(
    totalProductionMinutes / completed.length,
  );

  const metrics = emptyMetrics();

  metrics.sampleCount = completed.length;
  metrics.closeoutCount = completed.length;
  metrics.customerAcceptedCount = acceptedCount;
  metrics.customerAcceptanceRate = acceptanceRate;
  metrics.averageActualCostFen = averageActualCostFen;
  metrics.averageProductionMinutes =
    averageProductionMinutes;

  metrics.deliveredCount = completed.filter(
    ({ order }) => order.stage === "delivered",
  ).length;

  metrics.paidOrderCount = completed.filter(
    ({ order }) => order.paidAmountFen > 0,
  ).length;

  metrics.fullyPaidOrderCount = completed.filter(
    ({ order }) =>
      order.paymentStatus === "paid" &&
      order.quotedAmountFen > 0 &&
      order.paidAmountFen >= order.quotedAmountFen,
  ).length;

  return createCandidate({
    kind: "DELIVERY_OUTCOME",
    key: "customer-acceptance-and-delivery-economics-v1",
    title: "真实交付结果与客户验收",
    summary:
      `${completed.length} 笔订单已有交付复盘记录，其中 ${acceptedCount} 笔客户确认验收，验收比例约 ${Math.round(acceptanceRate * 100)}%。平均实际直接成本约 ¥${(averageActualCostFen / 100).toFixed(2)}，平均制作耗时约 ${averageProductionMinutes} 分钟。统计不包含客户原始反馈或内部复盘备注。`,
    recommendation:
      "交付前检查方案内容、图片资产、预算说明和客户需求是否一致；交付后单独记录客户是否实际验收。未验收的订单应继续跟进问题，不得将内部归档、文件生成或已收款直接视为客户满意。实际成本和制作耗时仅作为内部经营复盘参考，不自动调整报价或对客户作出承诺。",
    metrics,
    sources: completed.map(makeSource),
  });
}

function aggregateCustomerPattern(
  snapshots: OrderSnapshot[],
): SpaceMakeoverLearningCandidate | null {
  if (snapshots.length < 2) {
    return null;
  }

  const groups = new Map<string, OrderSnapshot[]>();

  for (const snapshot of snapshots) {
    const key = cleanText(
      snapshot.order.spaceType,
      100,
    ) || "未分类空间";

    const current = groups.get(key) ?? [];
    current.push(snapshot);
    groups.set(key, current);
  }

  const recurring = [...groups.entries()]
    .filter(([, items]) => items.length >= 2)
    .sort((a, b) => b[1].length - a[1].length)[0];

  if (!recurring) {
    return null;
  }

  const [spaceType, items] = recurring;
  const metrics = emptyMetrics();

  metrics.sampleCount = items.length;
  metrics.deliveredCount = items.filter(
    ({ order }) => order.stage === "delivered",
  ).length;
  metrics.paidOrderCount = items.filter(
    ({ order }) => order.paidAmountFen > 0,
  ).length;
  metrics.fullyPaidOrderCount = items.filter(
    ({ order }) =>
      order.paymentStatus === "paid" &&
      order.paidAmountFen >= order.quotedAmountFen &&
      order.quotedAmountFen > 0,
  ).length;
  metrics.archivedDeliveryCount =
    items.reduce(
      (sum, item) => sum + item.versions.length,
      0,
    );

  return createCandidate({
    kind: "CUSTOMER_PATTERN",
    key: `space-type:${spaceType.toLowerCase()}`,
    title: `${spaceType}需求重复出现`,
    summary:
      `已有 ${items.length} 笔订单涉及“${spaceType}”，其中 ${metrics.deliveredCount} 笔已完成交付，${metrics.fullyPaidOrderCount} 笔已全额收款。订单分类、交付和收款是不同信号；这些数据仍不足以证明市场规模或客户偏好。`,
    recommendation:
      `建议将“${spaceType}”整理为案例模板方向，而不是通用设计规则。模板应逐单记录房间长宽高、门窗位置、现有家具尺寸、主要收纳需求、预算上限和客户优先目标。资料缺失时先向客户补充确认。模板只用于整理布局备选、收纳分区和家具尺寸核对清单，不得直接复制其他客户的布局、商品或价格。后续结合真实订单的客户采纳情况、交付验收、实际成本和修改记录持续验证，再决定是否形成正式知识。`,
    metrics,
    sources: items.map(makeSource),
  });
}

/**
 * 低风险自动启用门槛。
 *
 * 自动知识只用于内部检查、资料整理和辅助参考。
 * 不得修改报价、付款、退款、合同、客户承诺或专业安全规则。
 */
function getAutomaticActivationReason(
  candidate: SpaceMakeoverLearningCandidate,
): string | null {
  const metrics = candidate.metrics;

  switch (candidate.kind) {
    case "INPUT_QUALITY": {
      const missingCount =
        metrics.missingDimensionsCount +
        metrics.missingBudgetCount +
        metrics.missingStyleCount;

      if (
        metrics.sampleCount >= 5 &&
        missingCount >= 3
      ) {
        return "至少5笔订单形成资料完整性样本，发现重复缺失项；仅用于资料检查和补充提问。";
      }

      return null;
    }

    case "QUOTE_PATTERN":
      if (
        metrics.sampleCount >= 5 &&
        metrics.quoteRevisionRequests >= 2
      ) {
        return "至少5笔订单中出现重复报价修改情况；仅用于报价信息完整性检查，不自动接受或修改报价。";
      }

      return null;

    case "DELIVERY_PATTERN":
      if (
        metrics.deliveredCount >= 3 &&
        metrics.archivedDeliveryCount >= 3
      ) {
        return "至少3笔完成交付并形成归档记录；仅用于交付检查清单，不代表客户已验收。";
      }

      return null;

    case "DELIVERY_OUTCOME":
      if (
        (metrics.closeoutCount ?? 0) >= 5 &&
        (metrics.customerAcceptedCount ?? 0) >= 3
      ) {
        return "至少5笔真实订单形成交付复盘，其中至少3笔得到客户验收；仅启用内部交付质量检查建议，不涉及报价、付款或客户承诺。";
      }

      return null;

    case "CUSTOMER_PATTERN":
      if (
        metrics.sampleCount >= 5 &&
        metrics.deliveredCount >= 3 &&
        metrics.fullyPaidOrderCount >= 3
      ) {
        return "至少5笔同类空间订单，其中3笔已完成交付且全额收款；仅启用案例整理参考，不直接复制设计或价格。";
      }

      return null;

    default:
      return null;
  }
}

function createAutomaticKnowledge(
  candidate: SpaceMakeoverLearningCandidate,
  previousKnowledge: SpaceMakeoverApprovedKnowledge[],
  reason: string,
): SpaceMakeoverApprovedKnowledge {
  const previousVersions = previousKnowledge.filter(
    (item) => item.candidateId === candidate.id,
  );

  const version =
    previousVersions.reduce(
      (max, item) => Math.max(max, item.version),
      0,
    ) + 1;

  const now = Date.now();

  return {
    id: `smk-${randomUUID()}`,
    candidateId: candidate.id,
    version,
    kind: candidate.kind,
    title: candidate.title,
    rule: candidate.recommendation,
    metrics: { ...candidate.metrics },
    sourceCount: candidate.sources.length,
    approvedAt: now,
    revokedAt: null,
    useCount: 0,
    lastUsedAt: null,
    activation: "automatic",
    activationReason: reason,
  };
}

function mergePendingCandidate(
  existing: SpaceMakeoverLearningCandidate,
  incoming: SpaceMakeoverLearningCandidate,
): SpaceMakeoverLearningCandidate {
  return {
    ...existing,
    title: incoming.title,
    summary: incoming.summary,
    recommendation: incoming.recommendation,
    metrics: { ...incoming.metrics },
    sources: incoming.sources,
    status: "pending",
    reviewedAt: null,
    reviewNote: "",
  };
}

export async function generateSpaceMakeoverLearningCandidates() {
  const snapshots = await loadSnapshots();

  const generated = [
    aggregateInputQuality(snapshots),
    aggregateQuotePattern(snapshots),
    aggregateDeliveryPattern(snapshots),
    aggregateDeliveryOutcome(snapshots),
    aggregateCustomerPattern(snapshots),
  ].filter(
    (
      candidate,
    ): candidate is SpaceMakeoverLearningCandidate =>
      candidate !== null,
  );

  let added = 0;
  let refreshed = 0;
  let existing = 0;
  let autoActivated = 0;
  let heldForReview = 0;

  const state = await mutateState((current) => {
    added = 0;
    refreshed = 0;
    existing = 0;
    autoActivated = 0;
    heldForReview = 0;

    const candidates = [...current.candidates];
    const knowledge = [...current.knowledge];

    function prepareCandidate(
      candidate: SpaceMakeoverLearningCandidate,
    ): SpaceMakeoverLearningCandidate {
      const wasRevoked = current.candidates.some(
        (item) =>
          item.fingerprint === candidate.fingerprint &&
          item.status === "revoked",
      );

      if (wasRevoked) {
        heldForReview += 1;

        return {
          ...candidate,
          reviewNote:
            "此前同类知识曾被撤销。本次仅重新观察，不自动启用；需要重新评估后才能改变状态。",
        };
      }

      const reason =
        getAutomaticActivationReason(candidate);

      if (!reason) {
        return candidate;
      }

      if (knowledge.length >= MAX_KNOWLEDGE) {
        heldForReview += 1;

        return {
          ...candidate,
          reviewNote:
            "已达到知识存储安全上限，暂不自动启用。现有知识不会被覆盖。",
        };
      }

      const approved = createAutomaticKnowledge(
        candidate,
        knowledge,
        reason,
      );

      knowledge.push(approved);
      autoActivated += 1;

      return {
        ...candidate,
        status: "approved",
        reviewedAt: approved.approvedAt,
        reviewNote: `自动启用：${reason}`,
      };
    }

    for (const candidate of generated) {
      const matchIndex = candidates.findIndex(
        (item) =>
          item.fingerprint === candidate.fingerprint &&
          item.status !== "revoked",
      );

      if (matchIndex >= 0) {
        const match = candidates[matchIndex];

        if (match.status === "pending") {
          const refreshedCandidate =
            mergePendingCandidate(match, candidate);

          candidates[matchIndex] =
            prepareCandidate(refreshedCandidate);

          refreshed += 1;
        } else {
          // 已批准和已拒绝的候选保持原记录，不反复覆盖。
          existing += 1;
        }

        continue;
      }

      if (candidates.length >= MAX_CANDIDATES) {
        throw new Error(
          "SPACE_MAKEOVER_LEARNING_CANDIDATE_LIMIT",
        );
      }

      candidates.push(prepareCandidate(candidate));
      added += 1;
    }

    return {
      ...current,
      candidates,
      knowledge,
    };
  });

  return {
    state,
    generatedCount: generated.length,
    addedCount: added,
    refreshedCount: refreshed,
    existingCount: existing,
    autoActivatedCount: autoActivated,
    heldForReviewCount: heldForReview,
    observationCount: state.candidates.filter(
      (item) => item.status === "pending",
    ).length,
    sourceOrderCount: snapshots.length,
  };
}

export async function getSpaceMakeoverLearningState() {
  const state = await readState();

  const candidates = [...state.candidates].sort(
    (a, b) => b.createdAt - a.createdAt,
  );

  const knowledge = [...state.knowledge].sort(
    (a, b) => b.approvedAt - a.approvedAt,
  );

  const overview: SpaceMakeoverLearningOverview = {
    revision: state.revision,
    candidateCount: candidates.length,
    pendingCount: candidates.filter(
      (item) => item.status === "pending",
    ).length,
    approvedCount: candidates.filter(
      (item) => item.status === "approved",
    ).length,
    rejectedCount: candidates.filter(
      (item) => item.status === "rejected",
    ).length,
    revokedCount: candidates.filter(
      (item) => item.status === "revoked",
    ).length,
    activeKnowledgeCount: knowledge.filter(
      (item) => item.revokedAt === null,
    ).length,
    sourceOrderCount: new Set(
      candidates.flatMap(
        (item) =>
          item.sources.map((source) => source.orderId),
      ),
    ).size,
    generatedAt: state.updatedAt,
  };

  return {
    overview,
    candidates,
    knowledge,
  };
}

export async function approveSpaceMakeoverLearningCandidate(
  candidateId: string,
  reviewNote = "",
): Promise<SpaceMakeoverApprovedKnowledge> {
  const id = cleanText(candidateId, 100);
  const note = cleanText(reviewNote, 1000);

  if (!id) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_INVALID_ID",
    );
  }

  const state = await mutateState((current) => {
    const index = current.candidates.findIndex(
      (item) => item.id === id,
    );

    if (index < 0) {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_CANDIDATE_NOT_FOUND",
      );
    }

    const candidate = current.candidates[index];

    if (candidate.status !== "pending") {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_CANDIDATE_NOT_PENDING",
      );
    }

    const previousVersions = current.knowledge.filter(
      (item) => item.candidateId === id,
    );

    if (current.knowledge.length >= MAX_KNOWLEDGE) {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_LIMIT",
      );
    }

    const now = Date.now();

    const approvedKnowledge: SpaceMakeoverApprovedKnowledge = {
      id: `smk-${randomUUID()}`,
      candidateId: id,
      version:
        previousVersions.reduce(
          (max, item) => Math.max(max, item.version),
          0,
        ) + 1,
      kind: candidate.kind,
      title: candidate.title,
      rule: candidate.recommendation,
      metrics: { ...candidate.metrics },
      sourceCount: candidate.sources.length,
      approvedAt: now,
      revokedAt: null,
      useCount: 0,
      lastUsedAt: null,
      activation: "manual",
      activationReason: note || "人工审核批准。",
    };

    const candidates = [...current.candidates];

    candidates[index] = {
      ...candidate,
      status: "approved",
      reviewedAt: now,
      reviewNote: note,
    };

    return {
      ...current,
      candidates,
      knowledge: [
        ...current.knowledge,
        approvedKnowledge,
      ],
    };
  });

  const approvedKnowledge = state.knowledge
    .filter(
      (item) =>
        item.candidateId === id &&
        item.revokedAt === null,
    )
    .sort((a, b) => b.approvedAt - a.approvedAt)[0];

  if (!approvedKnowledge) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_APPROVAL_FAILED",
    );
  }

  return approvedKnowledge;
}

export async function rejectSpaceMakeoverLearningCandidate(
  candidateId: string,
  reviewNote = "",
): Promise<boolean> {
  const id = cleanText(candidateId, 100);
  const note = cleanText(reviewNote, 1000);

  if (!id) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_INVALID_ID",
    );
  }

  if (!note) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_REVIEW_NOTE_REQUIRED",
    );
  }

  const state = await mutateState((current) => {
    const index = current.candidates.findIndex(
      (item) => item.id === id,
    );

    if (index < 0) {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_CANDIDATE_NOT_FOUND",
      );
    }

    const candidate = current.candidates[index];

    if (candidate.status !== "pending") {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_CANDIDATE_NOT_PENDING",
      );
    }

    const candidates = [...current.candidates];

    candidates[index] = {
      ...candidate,
      status: "rejected",
      reviewedAt: Date.now(),
      reviewNote: note,
    };

    return {
      ...current,
      candidates,
    };
  });

  return state.candidates.some(
    (item) =>
      item.id === id &&
      item.status === "rejected",
  );
}

export async function revokeSpaceMakeoverApprovedKnowledge(
  knowledgeId: string,
  reviewNote = "",
): Promise<boolean> {
  const id = cleanText(knowledgeId, 100);
  const note = cleanText(reviewNote, 1000);

  if (!id) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_INVALID_ID",
    );
  }

  const state = await mutateState((current) => {
    const index = current.knowledge.findIndex(
      (item) => item.id === id,
    );

    if (index < 0) {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_NOT_FOUND",
      );
    }

    const knowledge = current.knowledge[index];

    if (knowledge.revokedAt !== null) {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_ALREADY_REVOKED",
      );
    }

    const now = Date.now();
    const nextKnowledge = [...current.knowledge];

    nextKnowledge[index] = {
      ...knowledge,
      revokedAt: now,
    };

    const candidates = current.candidates.map(
      (candidate) =>
        candidate.id === knowledge.candidateId
          ? {
              ...candidate,
              status: "revoked" as const,
              reviewedAt: now,
              reviewNote:
                note || "正式知识已撤销。",
            }
          : candidate,
    );

    return {
      ...current,
      candidates,
      knowledge: nextKnowledge,
    };
  });

  return state.knowledge.some(
    (item) =>
      item.id === id &&
      item.revokedAt !== null,
  );
}

export async function listActiveSpaceMakeoverKnowledge() {
  const state = await readState();

  return state.knowledge
    .filter((item) => item.revokedAt === null)
    .sort((a, b) => a.approvedAt - b.approvedAt)
    .map((item) => ({
      id: item.id,
      version: item.version,
      kind: item.kind,
      title: item.title,
      rule: item.rule,
      approvedAt: item.approvedAt,
      useCount: item.useCount,
      activation: item.activation ?? "manual",
      activationReason: item.activationReason ?? "",
    }));
}

export async function recordSpaceMakeoverKnowledgeUse(
  knowledgeId: string,
): Promise<boolean> {
  const id = cleanText(knowledgeId, 100);

  if (!id) {
    throw new Error(
      "SPACE_MAKEOVER_LEARNING_INVALID_ID",
    );
  }

  const state = await mutateState((current) => {
    const index = current.knowledge.findIndex(
      (item) =>
        item.id === id &&
        item.revokedAt === null,
    );

    if (index < 0) {
      throw new Error(
        "SPACE_MAKEOVER_LEARNING_KNOWLEDGE_NOT_ACTIVE",
      );
    }

    const knowledge = [...current.knowledge];

    knowledge[index] = {
      ...knowledge[index],
      useCount: knowledge[index].useCount + 1,
      lastUsedAt: Date.now(),
    };

    return {
      ...current,
      knowledge,
    };
  });

  return state.knowledge.some(
    (item) =>
      item.id === id &&
      item.revokedAt === null &&
      item.useCount > 0,
  );
}

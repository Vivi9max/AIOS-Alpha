"use client";

import { useEffect, useMemo, useState } from "react";

type Props = {
  customerName: string;
  city: string;
  spaceType: string;
  goals: string;
  quotedAmountFen: number;
  stage: string;
};

type Knowledge = {
  id: string;
  version: number;
  revokedAt: number | null;
  kind:
    | "CUSTOMER_PATTERN"
    | "QUOTE_PATTERN"
    | "DELIVERY_PATTERN"
    | "DELIVERY_OUTCOME"
    | "INPUT_QUALITY";
  title: string;
  rule: string;
  approvedAt: number;
  useCount: number;
  activation?: "automatic" | "manual";
  activationReason?: string;
};

type LearningCandidate = {
  id: string;
  kind:
    | "CUSTOMER_PATTERN"
    | "QUOTE_PATTERN"
    | "DELIVERY_PATTERN"
    | "DELIVERY_OUTCOME"
    | "INPUT_QUALITY";
  title: string;
  summary: string;
  recommendation: string;
  status: "pending" | "approved" | "rejected" | "revoked";
  sources: Array<{
    orderId: string;
    quoteIds: string[];
    deliveryVersionIds: string[];
  }>;
  metrics: {
    sampleCount: number;
    deliveredCount: number;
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
  };
  createdAt: number;
  reviewedAt: number | null;
  reviewNote: string;
};

type LearningGenerationResult = {
  generatedCount: number;
  addedCount: number;
  refreshedCount: number;
  existingCount: number;
  autoActivatedCount: number;
  heldForReviewCount: number;
  observationCount: number;
  sourceOrderCount: number;
};

type Result = {
  category: string;
  relatedTopics: string[];
  risk: "normal" | "caution" | "professional";
  reply: string;
  internalNote: string;
  knowledgeUsed: string[];
};

type Intent = {
  storage: boolean;
  furnitureBudget: boolean;
  effect: boolean;
  quote: boolean;
  delivery: boolean;
  intake: boolean;
};

const SESSION_KEY = "aios-founder-access-key";

function getFounderHeaders(): Record<string, string> {
  if (typeof window === "undefined") {
    return {};
  }

  const accessKey =
    window.sessionStorage.getItem(SESSION_KEY)?.trim() ?? "";

  return accessKey
    ? { "x-aios-founder-key": accessKey }
    : {};
}

async function requestLearningGeneration(): Promise<LearningGenerationResult> {
  const headers: Record<string, string> = {
    ...getFounderHeaders(),
    "Content-Type": "application/json",
  };

  if (!headers["x-aios-founder-key"]) {
    throw new Error("FOUNDER_ACCESS_KEY_MISSING");
  }

  const response = await fetch(
    "/api/founder/space-makeover/learning",
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers,
      body: JSON.stringify({
        mode: "generate",
      }),
    },
  );

  const data = await response.json();

  if (!response.ok || data.success !== true) {
    throw new Error(
      typeof data.code === "string"
        ? data.code
        : `LEARNING_GENERATION_FAILED_HTTP_${response.status}`,
    );
  }

  return {
    generatedCount: Number(data.generatedCount) || 0,
    addedCount: Number(data.addedCount) || 0,
    refreshedCount: Number(data.refreshedCount) || 0,
    existingCount: Number(data.existingCount) || 0,
    autoActivatedCount: 0,
    heldForReviewCount:
      Number(data.heldForReviewCount) || 0,
    observationCount:
      Number(data.observationCount) || 0,
    sourceOrderCount:
      Number(data.sourceOrderCount) || 0,
  };
}

async function requestLearningState() {
  const headers = getFounderHeaders();

  if (!headers["x-aios-founder-key"]) {
    throw new Error("FOUNDER_ACCESS_KEY_MISSING");
  }

  const response = await fetch(
    "/api/founder/space-makeover/learning",
    {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers,
    },
  );

  const data = await response.json();

  if (!response.ok || data.success !== true) {
    throw new Error(
      typeof data.code === "string"
        ? data.code
        : `LEARNING_STATE_LOAD_FAILED_HTTP_${response.status}`,
    );
  }

  if (
    !Array.isArray(data.knowledge) ||
    !Array.isArray(data.candidates)
  ) {
    throw new Error("LEARNING_STATE_INVALID");
  }

  return {
    knowledge: data.knowledge.filter(
      (item: Knowledge) =>
        item &&
        typeof item.id === "string" &&
        typeof item.rule === "string" &&
        typeof item.title === "string" &&
        item.revokedAt === null &&
        item.activation !== "automatic",
    ) as Knowledge[],
    candidates: data.candidates.filter(
      (item: LearningCandidate) =>
        item &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        typeof item.summary === "string" &&
        typeof item.recommendation === "string",
    ) as LearningCandidate[],
  };
}

function includesAny(value: string, words: string[]) {
  return words.some((word) => value.includes(word));
}

function money(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`;
}

function relevantKnowledge(
  category: string,
  knowledge: Knowledge[],
): Knowledge[] {
  let allowedKinds: Knowledge["kind"][] = [];

  if (category === "报价与交易") {
    allowedKinds = ["QUOTE_PATTERN"];
  } else if (
    category === "交付周期" ||
    category === "方案效果与实施"
  ) {
    allowedKinds = [
      "DELIVERY_PATTERN",
      "DELIVERY_OUTCOME",
    ];
  } else if (category === "资料与开始流程") {
    allowedKinds = ["INPUT_QUALITY"];
  } else if (
    category === "空间布局与收纳" ||
    category === "家具与预算建议" ||
    category === "需要进一步确认"
  ) {
    allowedKinds = ["CUSTOMER_PATTERN"];
  }

  return knowledge
    .filter((item) => allowedKinds.includes(item.kind))
    .slice(0, 3);
}

function detectIntent(q: string): Intent {
  const quote = includesAny(q, [
    "服务费",
    "设计费",
    "咨询费",
    "你们收费",
    "你们多少钱",
    "你们的价格",
    "你们怎么收费",
    "正式报价",
    "报价单",
    "报价多少",
    "服务报价",
    "套餐价格",
    "套餐多少钱",
    "怎么付款",
    "如何付款",
    "付款方式",
    "微信转账",
    "收款",
    "定金",
    "退款",
    "退费",
    "付费",
    "下单",
    "付款",
    "支付",
  ]);

  const storage = includesAny(q, [
    "收纳",
    "储物",
    "储藏",
    "空间太小",
    "房间太小",
    "卧室太小",
    "小卧室",
    "小空间",
    "增加空间",
    "增加收纳",
    "增加储物",
    "节省空间",
    "利用空间",
    "空间利用",
    "布局",
    "动线",
    "衣柜",
    "储物柜",
    "收纳柜",
    "榻榻米",
    "床底",
    "墙面空间",
  ]);

  const furnitureBudget = includesAny(q, [
    "家具",
    "尺寸",
    "购买",
    "怎么买",
    "材料",
    "清单",
    "预算",
    "元左右",
    "以内",
    "花多少钱",
    "需要多少钱",
    "大概多少钱",
    "购买成本",
    "家具价格",
    "推荐",
    "性价比",
    "桌子",
    "床",
    "沙发",
    "书柜",
  ]);

  const effect = includesAny(q, [
    "效果图",
    "效果",
    "保证",
    "实景",
    "一样吗",
    "能实现吗",
    "施工",
    "落地",
    "装修公司",
    "完工",
    "实际装修",
    "实际效果",
  ]);

  const delivery = includesAny(q, [
    "几天",
    "多久",
    "什么时候",
    "交付",
    "修改几次",
    "能不能快",
    "进度",
  ]);

  const intake = includesAny(q, [
    "需要什么",
    "怎么开始",
    "怎么提供",
    "发照片",
    "户型图",
    "资料",
    "怎么做",
    "怎么测量",
  ]);

  return {
    storage,
    furnitureBudget,
    effect,
    quote,
    delivery,
    intake,
  };
}

function buildReply(
  question: string,
  props: Props,
  knowledge: Knowledge[],
): Result {
  const q = question.toLowerCase().replace(/\s+/g, "");
  const customer = props.customerName || "您好";

  const safetyWords = [
    "承重",
    "承重墙",
    "拆墙",
    "拆掉墙",
    "拆除墙",
    "拆掉",
    "拆除",
    "砸墙",
    "打通墙",
    "开门洞",
    "开洞",
    "墙能不能拆",
    "墙可以拆",
    "这面墙",
    "那面墙",
    "墙体结构",
    "结构安全",
    "梁",
    "柱",
    "燃气",
    "煤气",
    "电路改造",
    "电线",
    "水电",
    "漏水",
    "防水施工",
    "消防",
  ];

  let result: Omit<Result, "knowledgeUsed">;

  if (includesAny(q, safetyWords)) {
    result = {
      category: "专业安全事项",
      relatedTopics: [],
      risk: "professional",
      reply:
        `${customer}，这类问题涉及房屋结构或专业施工安全，` +
        "仅凭照片或线上沟通无法可靠判断。我们目前提供的是远程空间规划与改造建议，" +
        "不能代替现场勘察或专业施工设计。建议先由具备相应资质的专业人员现场核查，" +
        "确认安全和可行性后，我们再协助进行空间布局及软装优化。",
      internalNote:
        "不要给出拆改、水电、燃气、防水或结构安全结论。必要时建议客户先取得专业人员的现场意见。",
    };
  } else {
    const intent = detectIntent(q);

    if (intent.quote) {
      result = {
        category: "报价与交易",
        relatedTopics: [],
        risk: "caution",
        reply:
          `${customer}，我们会先根据您的空间情况和实际需求确认服务范围，` +
          "再提供正式报价。正式报价会写明服务内容、费用、交付时间和修改次数。" +
          "您确认报价后，我们再单独沟通具体付款方式；实际到账核实后才会启动设计工作。" +
          "在正式报价确认前，不需要先行付款。",
        internalNote:
          "不要自行承诺未确认的优惠、退款条件或付款渠道。以正式报价记录为准；收到款项后必须人工核实。",
      };
    } else if (intent.delivery) {
      result = {
        category: "交付周期",
        relatedTopics: [],
        risk: "normal",
        reply:
          `${customer}，交付周期和修改次数会以您确认的正式报价为准。` +
          "我们会先核对资料是否完整，再开始制作方案。如果照片、尺寸或需求信息不足，" +
          "会先向您补充确认，避免因为信息不准确影响最终交付。",
        internalNote:
          "发送前核对已接受报价中的交付周期和修改次数，不要自行承诺更短时间或额外修改。",
      };
    } else if (intent.storage) {
      const relatedTopics: string[] = [];

      if (intent.furnitureBudget) {
        relatedTopics.push("家具与预算建议");
      }

      if (intent.effect) {
        relatedTopics.push("方案效果与实施");
      }

      let reply =
        `${customer}，可以的。针对卧室空间较小、希望增加收纳的情况，` +
        "我们会优先考虑现有空间的利用率、日常使用动线，以及家具尺寸是否适配，" +
        "而不是简单地增加柜子或家具。";

      if (intent.furnitureBudget) {
        reply +=
          "您提到的预算可以先作为方案规划的控制上限。" +
          "我们会优先区分必要收纳、可选家具和其他支出，再根据实际尺寸整理建议。" +
          "目前还不能仅凭预算确认具体购买清单或实际花费，家具售价、配送、安装和尺寸适配需要逐项核对。";
      }

      if (intent.effect) {
        reply +=
          "效果图会作为改造概念参考，帮助您理解布局和搭配方向，" +
          "但不能保证与最终实际装修效果完全一致，实际结果还会受到现场尺寸、采光、材料和施工条件影响。";
      }

      reply +=
        "您可以先发一张卧室全景照片，并补充房间长、宽、大致高度，" +
        "以及床、衣柜等现有家具的大致尺寸。我们收到后再判断哪些位置适合增加收纳。";

      result = {
        category: "空间布局与收纳",
        relatedTopics,
        risk: "caution",
        reply,
        internalNote:
          "先核对房间尺寸、门窗位置、床和衣柜尺寸及通道宽度。预算只是客户的规划上限，不代表已确认的采购成本。不要承诺商品价格、库存、安装条件或效果图与实景完全一致。",
      };
    } else if (intent.furnitureBudget) {
      result = {
        category: "家具与预算建议",
        relatedTopics: intent.effect
          ? ["方案效果与实施"]
          : [],
        risk: "caution",
        reply:
          `${customer}，我们可以根据您提供的空间尺寸、预算和使用需求，` +
          "整理家具尺寸建议、搭配方向和参考清单，并尽量考虑实际空间动线。" +
          "清单中的价格属于参考估算，具体售价、库存、尺寸和安装条件，" +
          "需要以购买平台或供应商的实时信息为准。我们目前不代替商家销售或承诺施工。" +
          (intent.effect
            ? "效果图属于概念参考，不等同于最终施工实景，实际效果还会受到现场条件和施工质量影响。"
            : ""),
        internalNote:
          "家具尺寸应结合客户实际测量数据。没有准确尺寸时，明确标注为初步建议，不保证商品适配。不得将预算估算描述为确定采购报价。",
      };
    } else if (intent.effect) {
      result = {
        category: "方案效果与实施",
        relatedTopics: [],
        risk: "caution",
        reply:
          `${customer}，我们提供的是空间优化方案和概念效果参考，` +
          "会尽量根据您提供的照片、尺寸和预算进行设计。效果图不等同于施工实景，" +
          "最终效果还会受到现场尺寸、采光、材料、产品和施工条件影响。" +
          "涉及现场施工的部分，建议由当地专业人员核查并实施。",
        internalNote:
          "不得承诺效果图与完工实景完全一致，不得将概念图描述为真实施工案例。",
      };
    } else if (intent.intake) {
      result = {
        category: "资料与开始流程",
        relatedTopics: [],
        risk: "normal",
        reply:
          `${customer}，您可以先提供需要改造空间的清晰照片、` +
          "大致尺寸、所在城市、预算范围，以及最希望解决的问题。" +
          "如果有户型图，也可以一并提供。我们会先检查资料是否足够，" +
          "再确认适合的服务范围和正式报价。暂时没有完整尺寸也没关系，可以先提供现有资料。",
        internalNote:
          "优先补齐空间照片、尺寸、预算和改造目标。提醒客户不要发送身份证号、银行卡号或无关隐私资料。",
      };
    } else {
      result = {
        category: "需要进一步确认",
        relatedTopics: [],
        risk: "caution",
        reply:
          `${customer}，谢谢您的说明。为了避免给您不准确的建议，` +
          "我想先确认一下：您目前最希望解决的是空间布局、收纳、家具搭配、预算控制，" +
          "还是涉及现场施工的具体问题？您可以补充一张相关空间照片或简单描述，" +
          "我们确认后再给您更准确的答复。",
        internalNote:
          "未匹配到明确问题类型。不要猜测客户意图，不要编造专业结论；先澄清问题。",
      };
    }
  }

  const applied = relevantKnowledge(result.category, knowledge);

  const knowledgeNote = applied.length > 0
    ? applied
        .map(
          (item) =>
            `已采用人工批准知识 v${item.version}「${item.title}」：${item.rule}`,
        )
        .join("\n")
    : "";

  return {
    ...result,
    internalNote: knowledgeNote
      ? `${result.internalNote}\n\n【已启用知识参考】\n${knowledgeNote}`
      : result.internalNote,
    knowledgeUsed: applied.map((item) => item.id),
  };
}

function formatDate(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return "时间未知";
  }

  return new Date(timestamp).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SpaceMakeoverCommunicationAssistant(
  props: Props,
) {
  const [question, setQuestion] = useState("");
  const [copied, setCopied] = useState(false);

  const [knowledge, setKnowledge] = useState<Knowledge[]>([]);
  const [knowledgeReady, setKnowledgeReady] = useState(false);
  const [knowledgeError, setKnowledgeError] = useState("");

  const [candidates, setCandidates] = useState<
    LearningCandidate[]
  >([]);
  const [generating, setGenerating] = useState(false);
  const [learningMessage, setLearningMessage] = useState("");
  const [learningError, setLearningError] = useState("");
  const [candidateReady, setCandidateReady] = useState(false);
  const [reviewingId, setReviewingId] = useState("");

  async function loadLearningState() {
    const state = await requestLearningState();

    setKnowledge(state.knowledge);
    setCandidates(state.candidates);
    setKnowledgeError("");
    setLearningError("");
    setCandidateReady(true);
  }

  async function reviewLearningItem(
    id: string,
    mode: "approve" | "reject" | "revoke",
  ) {
    if (reviewingId) {
      return;
    }

    const reviewNote =
      mode === "approve"
        ? "Founder 人工审核批准。"
        : mode === "reject"
          ? "Founder 暂不纳入正式知识。"
          : "Founder 人工撤销，停止后续引用。";

    setReviewingId(id);
    setLearningError("");
    setLearningMessage("");

    try {
      const headers: Record<string, string> = {
        ...getFounderHeaders(),
        "Content-Type": "application/json",
      };

      if (!headers["x-aios-founder-key"]) {
        throw new Error("FOUNDER_ACCESS_KEY_MISSING");
      }

      const response = await fetch(
        `/api/founder/space-makeover/learning/${encodeURIComponent(id)}`,
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers,
          body: JSON.stringify({
            mode,
            reviewNote,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(
          typeof data.code === "string"
            ? data.code
            : `LEARNING_REVIEW_FAILED_HTTP_${response.status}`,
        );
      }

      await loadLearningState();

      setLearningMessage(
        mode === "approve"
          ? "已人工批准：该知识现在可以作为内部参考。"
          : mode === "reject"
            ? "已拒绝：该候选不会进入正式知识库。"
            : "已撤销：该知识已停止被助手引用。",
      );
    } catch (error) {
      setLearningError(
        error instanceof Error
          ? error.message
          : "LEARNING_REVIEW_FAILED",
      );
    } finally {
      setReviewingId("");
    }
  }

  async function generateLearning(showMessage = true) {
    if (generating) {
      return;
    }

    setGenerating(true);
    setLearningError("");

    if (showMessage) {
      setLearningMessage("");
    }

    try {
      const result = await requestLearningGeneration();

      if (showMessage) {
        setLearningMessage(
          `分析完成：识别 ${result.generatedCount} 项，新增 ${result.addedCount} 项，更新观察 ${result.refreshedCount} 项；待人工审核 ${result.observationCount} 项，来源订单 ${result.sourceOrderCount} 笔。`,
        );
      }

      await loadLearningState();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "LEARNING_GENERATION_FAILED";

      setLearningError(message);

      if (showMessage) {
        setLearningMessage(
          "自动学习暂未完成，系统保留现有知识，不会使用临时数据代替持久化数据。",
        );
      }

      try {
        await loadLearningState();
      } catch (loadError) {
        setKnowledge([]);
        setCandidates([]);
        setKnowledgeError(
          loadError instanceof Error
            ? loadError.message
            : "LEARNING_STATE_LOAD_FAILED",
        );
      }
    } finally {
      setGenerating(false);
      setKnowledgeReady(true);
      setCandidateReady(true);
    }
  }

  useEffect(() => {
    // 页面打开时自动分析业务记录，但只生成待审核候选。
    void generateLearning(true);
    // 仅在组件首次加载时执行一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const result = useMemo(
    () =>
      question.trim()
        ? buildReply(question, props, knowledge)
        : null,
    [question, props, knowledge],
  );

  async function copyReply() {
    if (!result) {
      return;
    }

    try {
      await navigator.clipboard.writeText(result.reply);
      setCopied(true);

      const headers: Record<string, string> = {
        ...getFounderHeaders(),
        "Content-Type": "application/json",
      };

      if (headers["x-aios-founder-key"]) {
        await Promise.allSettled(
          result.knowledgeUsed.map((knowledgeId) =>
            fetch(
              `/api/founder/space-makeover/learning/${encodeURIComponent(knowledgeId)}`,
              {
                method: "POST",
                credentials: "same-origin",
                headers,
                body: JSON.stringify({
                  mode: "use",
                }),
              },
            ),
          ),
        );
      }

      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const riskLabel = {
    normal: "常规问题",
    caution: "注意核对",
    professional: "必须转专业人员",
  };

  const riskColor = {
    normal: "#166534",
    caution: "#92400e",
    professional: "#b91c1c",
  };

  const pendingCandidates = candidates.filter(
    (item) => item.status === "pending",
  );

  return (
    <section
      style={{
        marginTop: 18,
        padding: 16,
        border: "1px solid #e2e8f0",
        borderRadius: 14,
        background: "#ffffff",
        color: "#0f172a",
      }}
    >
      <div style={{ marginBottom: 14 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 750,
            letterSpacing: "0.1em",
            color: "#64748b",
            marginBottom: 6,
          }}
        >
          SPACE MAKEOVER · AGENT
        </div>

        <h3 style={{ margin: 0, fontSize: 17 }}>
          客户沟通助手
        </h3>

        <p
          style={{
            margin: "6px 0 0",
            fontSize: 13,
            lineHeight: 1.7,
            color: "#64748b",
          }}
        >
          自动整理客户问题、生成回复建议，并从业务记录中持续提取可复用经验。
        </p>
      </div>

      <div
        style={{
          padding: 11,
          borderRadius: 9,
          background: "#f8fafc",
          fontSize: 12,
          lineHeight: 1.7,
          color: "#475569",
          marginBottom: 12,
        }}
      >
        当前客户：{props.customerName} · {props.city}
        <br />
        改造空间：{props.spaceType}
        <br />
        当前报价：{money(props.quotedAmountFen)}
      </div>

      <div
        style={{
          marginBottom: 12,
          fontSize: 11,
          lineHeight: 1.6,
          color: knowledgeError ? "#b45309" : "#64748b",
        }}
      >
        {!knowledgeReady
          ? "Agent 正在自动分析业务记录并读取知识…"
          : knowledgeError
            ? `学习知识未加载，当前使用基础规则：${knowledgeError}`
            : `已加载 ${knowledge.length} 条人工批准的有效知识`}
      </div>

      <div
        style={{
          marginBottom: 14,
          padding: 12,
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          background: "#f8fafc",
        }}
      >
        <div
          style={{
            fontSize: 13,
            fontWeight: 700,
            marginBottom: 5,
          }}
        >
          业务经验自动学习
        </div>

        <p
          style={{
            margin: "0 0 10px",
            fontSize: 11,
            lineHeight: 1.7,
            color: "#64748b",
          }}
        >
          Agent 自动分析订单、报价和交付归档，只生成待审核经验。所有经验必须经过 Founder 人工批准才能进入正式知识库；拒绝或撤销后均不会被助手引用。系统不会自动修改报价、付款、客户承诺或专业安全规则。
        </p>

        <button
          type="button"
          onClick={() => void generateLearning(true)}
          disabled={generating || !knowledgeReady}
          style={{
            width: "100%",
            minHeight: 39,
            border: "1px solid #cbd5e1",
            borderRadius: 8,
            background: "#ffffff",
            color: "#334155",
            fontSize: 12,
            fontWeight: 650,
            cursor:
              generating || !knowledgeReady
                ? "wait"
                : "pointer",
            opacity:
              generating || !knowledgeReady
                ? 0.6
                : 1,
          }}
        >
          {generating
            ? "Agent 正在分析业务记录…"
            : "重新分析业务记录"}
        </button>

        {learningMessage ? (
          <p
            role="status"
            style={{
              margin: "9px 0 0",
              fontSize: 12,
              lineHeight: 1.7,
              color: "#334155",
            }}
          >
            {learningMessage}
          </p>
        ) : null}

        {learningError ? (
          <p
            role="alert"
            style={{
              margin: "7px 0 0",
              fontSize: 11,
              lineHeight: 1.7,
              color: "#b91c1c",
              overflowWrap: "anywhere",
            }}
          >
            自动学习暂不可用：{learningError}
          </p>
        ) : null}

        <div
          style={{
            marginTop: 12,
            display: "flex",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
            fontSize: 11,
            color: "#64748b",
          }}
        >
          <span>
            {candidateReady
              ? `待人工审核：${pendingCandidates.length} 项`
              : "正在读取学习记录…"}
          </span>

          <span>
            已启用知识：{knowledge.length} 项
          </span>
        </div>

        {pendingCandidates.length > 0 ? (
          <div style={{ marginTop: 10 }}>
            {pendingCandidates.map((item) => (
              <div
                key={item.id}
                style={{
                  marginTop: 9,
                  padding: 11,
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  background: "#ffffff",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <strong style={{ fontSize: 13 }}>
                    {item.title}
                  </strong>

                  <span
                    style={{
                      padding: "3px 7px",
                      borderRadius: 6,
                      background: "#eff6ff",
                      color: "#1d4ed8",
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  >
                    待人工审核
                  </span>
                </div>

                <p
                  style={{
                    margin: "8px 0",
                    fontSize: 12,
                    lineHeight: 1.75,
                    color: "#334155",
                  }}
                >
                  {item.summary}
                </p>

                <p
                  style={{
                    margin: "0 0 7px",
                    fontSize: 12,
                    lineHeight: 1.75,
                    color: "#475569",
                  }}
                >
                  学习方向：{item.recommendation}
                </p>

                {item.reviewNote ? (
                  <p
                    style={{
                      margin: "0 0 7px",
                      fontSize: 11,
                      lineHeight: 1.6,
                      color: "#92400e",
                    }}
                  >
                    系统提示：{item.reviewNote}
                  </p>
                ) : null}

                <div
                  style={{
                    fontSize: 10,
                    lineHeight: 1.7,
                    color: "#64748b",
                  }}
                >
                  样本订单：{item.sources?.length ?? 0} 笔
                  {" · "}
                  创建时间：{formatDate(item.createdAt)}
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    marginTop: 11,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    disabled={reviewingId !== ""}
                    onClick={() =>
                      void reviewLearningItem(item.id, "approve")
                    }
                    style={{
                      flex: "1 1 120px",
                      minHeight: 38,
                      border: 0,
                      borderRadius: 7,
                      background: "#166534",
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                      opacity: reviewingId ? 0.6 : 1,
                    }}
                  >
                    {reviewingId === item.id
                      ? "正在处理…"
                      : "人工批准并启用"}
                  </button>

                  <button
                    type="button"
                    disabled={reviewingId !== ""}
                    onClick={() =>
                      void reviewLearningItem(item.id, "reject")
                    }
                    style={{
                      flex: "1 1 100px",
                      minHeight: 38,
                      border: "1px solid #cbd5e1",
                      borderRadius: 7,
                      background: "#ffffff",
                      color: "#475569",
                      fontSize: 12,
                      fontWeight: 650,
                      cursor: "pointer",
                      opacity: reviewingId ? 0.6 : 1,
                    }}
                  >
                    暂不纳入
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : candidateReady ? (
          <p
            style={{
              margin: "10px 0 0",
              fontSize: 11,
              lineHeight: 1.7,
              color: "#64748b",
            }}
          >
            当前没有待审核候选。系统只自动分析和观察，不会自行批准任何经验。
          </p>
        ) : null}

        {knowledge.length > 0 ? (
          <div
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: "1px solid #e2e8f0",
            }}
          >
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                marginBottom: 8,
              }}
            >
              已批准的正式知识
            </div>

            {knowledge.map((item) => (
              <div
                key={item.id}
                style={{
                  marginTop: 8,
                  padding: 10,
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  background: "#ffffff",
                }}
              >
                <strong style={{ fontSize: 12 }}>
                  {item.title}
                </strong>

                <p
                  style={{
                    margin: "6px 0",
                    fontSize: 11,
                    lineHeight: 1.7,
                    color: "#475569",
                  }}
                >
                  {item.rule}
                </p>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    style={{
                      fontSize: 10,
                      color: "#64748b",
                    }}
                  >
                    v{item.version} · 已引用 {item.useCount} 次
                  </span>

                  <button
                    type="button"
                    disabled={reviewingId !== ""}
                    onClick={() =>
                      void reviewLearningItem(item.id, "revoke")
                    }
                    style={{
                      minHeight: 34,
                      padding: "0 11px",
                      border: "1px solid #fecaca",
                      borderRadius: 7,
                      background: "#fff7f7",
                      color: "#b91c1c",
                      fontSize: 11,
                      fontWeight: 650,
                      cursor: "pointer",
                      opacity: reviewingId ? 0.6 : 1,
                    }}
                  >
                    {reviewingId === item.id
                      ? "正在处理…"
                      : "撤销知识"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <label
        style={{
          display: "block",
          fontSize: 13,
          fontWeight: 650,
          marginBottom: 7,
        }}
      >
        客户刚刚问了什么？
      </label>

      <textarea
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        rows={4}
        maxLength={2000}
        placeholder="粘贴客户在微信中发来的问题……"
        style={{
          width: "100%",
          minHeight: 105,
          boxSizing: "border-box",
          border: "1px solid #cbd5e1",
          borderRadius: 10,
          padding: 12,
          fontSize: 14,
          lineHeight: 1.7,
          resize: "vertical",
          color: "#0f172a",
          background: "#ffffff",
        }}
      />

      {result ? (
        <div style={{ marginTop: 14 }}>
          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              alignItems: "center",
              marginBottom: 10,
            }}
          >
            <strong style={{ fontSize: 14 }}>
              {result.category}
            </strong>

            <span
              style={{
                padding: "4px 8px",
                borderRadius: 7,
                background: "#f8fafc",
                color: riskColor[result.risk],
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              {riskLabel[result.risk]}
            </span>
          </div>

          {result.relatedTopics.length > 0 ? (
            <div
              style={{
                display: "flex",
                gap: 6,
                flexWrap: "wrap",
                marginBottom: 10,
              }}
            >
              {result.relatedTopics.map((topic) => (
                <span
                  key={topic}
                  style={{
                    padding: "4px 8px",
                    borderRadius: 7,
                    background: "#eff6ff",
                    color: "#1d4ed8",
                    fontSize: 11,
                  }}
                >
                  同时涉及：{topic}
                </span>
              ))}
            </div>
          ) : null}

          <div
            style={{
              padding: 13,
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              background: "#f8fafc",
              fontSize: 14,
              lineHeight: 1.85,
              whiteSpace: "pre-wrap",
            }}
          >
            {result.reply}
          </div>

          <div
            style={{
              marginTop: 10,
              padding: 11,
              borderLeft: "3px solid #94a3b8",
              background: "#f8fafc",
              color: "#475569",
              fontSize: 12,
              lineHeight: 1.7,
            }}
          >
            <strong>给你的内部提示：</strong>
            <br />
            {result.internalNote}
          </div>

          {result.knowledgeUsed.length > 0 ? (
            <p
              style={{
                margin: "8px 0 0",
                color: "#166534",
                fontSize: 11,
              }}
            >
              已参考 {result.knowledgeUsed.length} 条有效知识。
              复制回复后自动记录知识使用次数。
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => void copyReply()}
            style={{
              width: "100%",
              minHeight: 44,
              marginTop: 12,
              border: 0,
              borderRadius: 9,
              background: "#0f172a",
              color: "#ffffff",
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {copied ? "已复制回复" : "复制微信回复"}
          </button>
        </div>
      ) : (
        <p
          style={{
            margin: "10px 0 0",
            color: "#94a3b8",
            fontSize: 12,
          }}
        >
          输入客户问题后，系统会自动整理回复建议。
        </p>
      )}

      <p
        style={{
          margin: "13px 0 0",
          color: "#64748b",
          fontSize: 11,
          lineHeight: 1.7,
        }}
      >
        回复为辅助草稿，发送前请核对客户实际情况和已确认报价。
        涉及结构、燃气、水电、防水及施工安全的问题，不作远程专业判断。
        系统不会自动发送客户消息。自动学习只生成观察候选；所有正式知识必须经过人工批准，撤销后立即停止引用。不会自动修改交易或专业安全规则。
      </p>
    </section>
  );
}

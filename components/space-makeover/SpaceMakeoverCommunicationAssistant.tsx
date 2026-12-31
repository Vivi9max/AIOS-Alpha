"use client";

import { useMemo, useState } from "react";

type Props = {
  customerName: string;
  city: string;
  spaceType: string;
  goals: string;
  quotedAmountFen: number;
  stage: string;
};

type Result = {
  category: string;
  risk: "normal" | "caution" | "professional";
  reply: string;
  internalNote: string;
};

function includesAny(value: string, words: string[]) {
  return words.some((word) => value.includes(word));
}

function money(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`;
}

function buildReply(
  question: string,
  props: Props,
): Result {
  const q = question.toLowerCase().replace(/\s+/g, "");
  const customer = props.customerName || "您好";

  const safetyWords = [
    "承重墙",
    "拆墙",
    "砸墙",
    "墙体结构",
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
    "结构安全",
  ];

  if (includesAny(q, safetyWords)) {
    return {
      category: "专业安全事项",
      risk: "professional",
      reply:
        `${customer}，这类问题涉及房屋结构或专业施工安全，` +
        "仅凭照片或线上沟通无法可靠判断。我们目前提供的是远程空间规划与改造建议，" +
        "不能代替现场勘察或专业施工设计。建议先由具备相应资质的专业人员现场核查，" +
        "确认安全和可行性后，我们再协助进行空间布局及软装优化。",
      internalNote:
        "不要给出拆改、水电、燃气、防水或结构安全结论。必要时建议客户先取得专业人员的现场意见。",
    };
  }

  if (
    includesAny(q, [
      "多少钱",
      "价格",
      "报价",
      "收费",
      "怎么付款",
      "付款",
      "收款",
      "微信转账",
      "定金",
      "退款",
    ])
  ) {
    return {
      category: "报价与交易",
      risk: "caution",
      reply:
        `${customer}，我们会先根据您的空间情况和实际需求确认服务范围，` +
        "再提供正式报价。正式报价会写明服务内容、费用、交付时间和修改次数。" +
        "您确认报价后，我们再单独沟通具体付款方式；实际到账核实后才会启动设计工作。" +
        "在正式报价确认前，不需要先行付款。",
      internalNote:
        "不要自行承诺未确认的优惠、退款条件或付款渠道。以正式报价记录为准；收到款项后必须人工核实。",
    };
  }

  if (
    includesAny(q, [
      "几天",
      "多久",
      "什么时候",
      "交付",
      "修改几次",
      "能不能快",
      "进度",
    ])
  ) {
    return {
      category: "交付周期",
      risk: "normal",
      reply:
        `${customer}，交付周期和修改次数会以您确认的正式报价为准。` +
        "我们会先核对资料是否完整，再开始制作方案。如果照片、尺寸或需求信息不足，" +
        "会先向您补充确认，避免因为信息不准确影响最终交付。",
      internalNote:
        "发送前核对已接受报价中的 deliveryDays 和 revisionCount，不要自行承诺更短时间或额外修改。",
    };
  }

  if (
    includesAny(q, [
      "家具",
      "尺寸",
      "购买",
      "怎么买",
      "材料",
      "清单",
      "预算",
      "多少钱能装",
      "推荐",
    ])
  ) {
    return {
      category: "家具与预算建议",
      risk: "caution",
      reply:
        `${customer}，我们可以根据您提供的空间尺寸、预算和使用需求，` +
        "整理家具尺寸建议、搭配方向和参考清单，并尽量考虑实际空间动线。" +
        "清单中的价格属于参考估算，具体售价、库存、尺寸和安装条件，" +
        "需要以购买平台或供应商的实时信息为准。我们目前不代替商家销售或承诺施工。",
      internalNote:
        "家具尺寸应结合客户实际测量数据。没有准确尺寸时，明确标注为初步建议，不保证商品适配。",
    };
  }

  if (
    includesAny(q, [
      "效果",
      "保证",
      "实景",
      "一样吗",
      "能实现吗",
      "施工",
      "落地",
      "装修公司",
    ])
  ) {
    return {
      category: "方案效果与实施",
      risk: "caution",
      reply:
        `${customer}，我们提供的是空间优化方案和概念效果参考，` +
        "会尽量根据您提供的照片、尺寸和预算进行设计。效果图不等同于施工实景，" +
        "最终效果还会受到现场尺寸、采光、材料、产品和施工条件影响。" +
        "涉及现场施工的部分，建议由当地专业人员核查并实施。",
      internalNote:
        "不得承诺效果图与完工实景完全一致，不得将概念图描述为真实施工案例。",
    };
  }

  if (
    includesAny(q, [
      "需要什么",
      "怎么开始",
      "怎么提供",
      "发照片",
      "户型图",
      "资料",
      "怎么做",
    ])
  ) {
    return {
      category: "资料与开始流程",
      risk: "normal",
      reply:
        `${customer}，您可以先提供需要改造空间的清晰照片、` +
        "大致尺寸、所在城市、预算范围，以及最希望解决的问题。" +
        "如果有户型图，也可以一并提供。我们会先检查资料是否足够，" +
        "再确认适合的服务范围和正式报价。暂时没有完整尺寸也没关系，可以先提供现有资料。",
      internalNote:
        "优先补齐空间照片、尺寸、预算和改造目标。提醒客户不要发送身份证号、银行卡号或无关隐私资料。",
    };
  }

  return {
    category: "需要进一步确认",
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

export default function SpaceMakeoverCommunicationAssistant(
  props: Props,
) {
  const [question, setQuestion] = useState("");
  const [copied, setCopied] = useState(false);

  const result = useMemo(
    () => question.trim()
      ? buildReply(question, props)
      : null,
    [question, props],
  );

  async function copyReply() {
    if (!result) return;

    try {
      await navigator.clipboard.writeText(result.reply);
      setCopied(true);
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
          粘贴客户的问题，生成可复制的回复，并提示需要注意的专业边界。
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
      </p>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";

type QuoteDecision =
  | "pending"
  | "accepted"
  | "revision-requested"
  | "revoked";

type CustomerQuote = {
  id: string;
  orderId: string;
  version: number;
  packageType: "diagnostic" | "single-space" | "full-plan";
  title: string;
  scope: string;
  amountFen: number;
  deliveryDays: number;
  revisionCount: number;
  terms: string;
  createdAt: number;
  expiresAt: number;
  decision: QuoteDecision;
  decisionAt: number | null;
  customerMessage: string;
};

type Props = {
  orderId: string;
  token: string;
};

function formatDate(value: number): string {
  return new Date(value).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatMoney(amountFen: number): string {
  return (amountFen / 100).toLocaleString("zh-CN", {
    style: "currency",
    currency: "CNY",
  });
}

const cardStyle = {
  border: "1px solid #e2e8f0",
  borderRadius: 14,
  background: "#ffffff",
  padding: 16,
  boxSizing: "border-box" as const,
};

const mutedStyle = {
  margin: 0,
  color: "#64748b",
  fontSize: 13,
  lineHeight: 1.6,
};

export function SpaceMakeoverCustomerQuote({ orderId, token }: Props) {
  const [quote, setQuote] = useState<CustomerQuote | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadQuote = useCallback(async () => {
    if (!token) {
      setError("报价链接缺少访问凭证，请联系服务方重新发送报价链接。");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/space-makeover/quote/${encodeURIComponent(orderId)}?token=${encodeURIComponent(token)}`,
        {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success || !data.quote) {
        throw new Error(
          data.code === "SPACE_MAKEOVER_QUOTE_INVALID_OR_EXPIRED"
            ? "报价链接无效或已过期，请联系服务方。"
            : "暂时无法读取报价，请稍后重试。",
        );
      }

      setQuote(data.quote as CustomerQuote);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "报价读取失败。",
      );
    } finally {
      setLoading(false);
    }
  }, [orderId, token]);

  useEffect(() => {
    void loadQuote();
  }, [loadQuote]);

  async function submitDecision(
    decision: "accepted" | "revision-requested",
  ) {
    if (!token || submitting) return;

    if (decision === "revision-requested" && !message.trim()) {
      setError("请先填写需要调整的内容。");
      return;
    }

    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `/api/space-makeover/quote/${encodeURIComponent(orderId)}`,
        {
          method: "POST",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            token,
            decision,
            message: message.trim(),
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success || !data.quote) {
        throw new Error(
          data.code ===
          "SPACE_MAKEOVER_QUOTE_INVALID_EXPIRED_OR_ALREADY_DECIDED"
            ? "报价可能已过期或已经处理，请联系服务方确认。"
            : "提交失败，请稍后重试。",
        );
      }

      setQuote(data.quote as CustomerQuote);
      setSuccess(
        decision === "accepted"
          ? "报价确认已提交。服务方核实实际收款后，才会启动设计工作。"
          : "修改意见已提交，服务方确认后会向你发送更新报价。",
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "提交失败。",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const pageStyle = {
    width: "100%",
    maxWidth: 680,
    margin: "0 auto",
    color: "#0f172a",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    fontSize: 15,
    lineHeight: 1.6,
    overflowWrap: "anywhere" as const,
  };

  if (loading) {
    return (
      <section style={{ ...cardStyle, ...pageStyle }}>
        <p style={mutedStyle}>正在安全读取报价...</p>
      </section>
    );
  }

  if (!quote) {
    return (
      <section style={{ ...cardStyle, ...pageStyle }}>
        <h1 style={{ margin: 0, fontSize: 22, lineHeight: 1.35 }}>
          空间改造服务报价
        </h1>
        <p role="alert" style={{ marginTop: 14, color: "#b91c1c" }}>
          {error || "报价暂不可用。"}
        </p>
      </section>
    );
  }

  const expired = quote.expiresAt <= Date.now();
  const actionable = quote.decision === "pending" && !expired;

  const decisionLabel: Record<QuoteDecision, string> = {
    pending: "等待客户确认",
    accepted: "客户已确认",
    "revision-requested": "客户要求修改",
    revoked: "报价已撤销",
  };

  const buttonBase = {
    width: "100%",
    minHeight: 46,
    borderRadius: 10,
    padding: "11px 14px",
    fontSize: 15,
    fontWeight: 650,
    cursor: "pointer",
    boxSizing: "border-box" as const,
  };

  return (
    <section style={pageStyle}>
      <header
        style={{
          background: "#0f172a",
          color: "#ffffff",
          borderRadius: 16,
          padding: "22px 20px",
          marginBottom: 14,
        }}
      >
        <p
          style={{
            margin: 0,
            color: "#cbd5e1",
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.16em",
          }}
        >
          AIOS SPACE MAKEOVER
        </p>
        <h1
          style={{
            margin: "8px 0 4px",
            fontSize: 25,
            lineHeight: 1.25,
            fontWeight: 750,
          }}
        >
          空间改造服务报价
        </h1>
        <p style={{ margin: 0, color: "#cbd5e1", fontSize: 13 }}>
          报价版本 V{quote.version}
        </p>
      </header>

      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <p style={mutedStyle}>服务方案</p>
        <h2
          style={{
            margin: "5px 0 8px",
            fontSize: 19,
            lineHeight: 1.4,
            fontWeight: 700,
          }}
        >
          {quote.title}
        </h2>
        <p style={{ ...mutedStyle, overflowWrap: "anywhere" }}>
          订单编号：{quote.orderId}
        </p>
      </div>

      <div
        style={{
          borderRadius: 14,
          background: "#f1f5f9",
          border: "1px solid #e2e8f0",
          padding: "18px 16px",
          marginBottom: 12,
        }}
      >
        <p style={mutedStyle}>本次报价金额</p>
        <p
          style={{
            margin: "4px 0 0",
            fontSize: 30,
            lineHeight: 1.25,
            fontWeight: 800,
            letterSpacing: "-0.03em",
          }}
        >
          {formatMoney(quote.amountFen)}
        </p>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div style={cardStyle}>
          <p style={mutedStyle}>预计交付周期</p>
          <p style={{ margin: "5px 0 0", fontSize: 17, fontWeight: 700 }}>
            {quote.deliveryDays} 天
          </p>
        </div>
        <div style={cardStyle}>
          <p style={mutedStyle}>包含修改次数</p>
          <p style={{ margin: "5px 0 0", fontSize: 17, fontWeight: 700 }}>
            {quote.revisionCount} 次
          </p>
        </div>
      </div>

      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>服务范围</h3>
        <p
          style={{
            margin: 0,
            whiteSpace: "pre-wrap",
            color: "#334155",
            fontSize: 14,
            lineHeight: 1.8,
          }}
        >
          {quote.scope}
        </p>
      </div>

      {quote.terms ? (
        <div style={{ ...cardStyle, marginBottom: 12 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>补充条款</h3>
          <p
            style={{
              margin: 0,
              whiteSpace: "pre-wrap",
              color: "#334155",
              fontSize: 14,
              lineHeight: 1.8,
            }}
          >
            {quote.terms}
          </p>
        </div>
      ) : null}

      <div style={{ ...cardStyle, marginBottom: 12 }}>
        <div style={{ display: "grid", gap: 9, fontSize: 13 }}>
          <div>
            <span style={{ color: "#64748b" }}>报价创建时间</span>
            <div style={{ marginTop: 2, fontWeight: 600 }}>
              {formatDate(quote.createdAt)}
            </div>
          </div>
          <div>
            <span style={{ color: "#64748b" }}>报价有效期至</span>
            <div style={{ marginTop: 2, fontWeight: 600 }}>
              {formatDate(quote.expiresAt)}
            </div>
          </div>
          <div>
            <span style={{ color: "#64748b" }}>当前状态</span>
            <div style={{ marginTop: 2, fontWeight: 700 }}>
              {decisionLabel[quote.decision]}
            </div>
          </div>
        </div>
      </div>

      {quote.decision === "accepted" ? (
        <div
          style={{
            ...cardStyle,
            marginBottom: 12,
            borderColor: "#a7f3d0",
            background: "#ecfdf5",
            color: "#065f46",
            fontSize: 14,
          }}
        >
          你已确认该报价。请按照服务方提供的方式完成付款。服务方人工核实收款后才会启动设计工作。
        </div>
      ) : null}

      {quote.decision === "revision-requested" ? (
        <div
          style={{
            ...cardStyle,
            marginBottom: 12,
            borderColor: "#fcd34d",
            background: "#fffbeb",
            color: "#92400e",
            fontSize: 14,
          }}
        >
          <strong>已提交修改意见</strong>
          <p style={{ margin: "8px 0", whiteSpace: "pre-wrap" }}>
            {quote.customerMessage}
          </p>
          <p style={{ margin: 0 }}>请等待服务方提供新版本报价。</p>
        </div>
      ) : null}

      {quote.decision === "revoked" ? (
        <p style={{ ...cardStyle, marginBottom: 12, color: "#475569" }}>
          该报价已撤销，不能继续确认。
        </p>
      ) : null}

      {expired && quote.decision === "pending" ? (
        <p
          style={{
            ...cardStyle,
            marginBottom: 12,
            color: "#92400e",
            background: "#fffbeb",
          }}
        >
          该报价已超过有效期，不能继续确认。请联系服务方重新报价。
        </p>
      ) : null}

      {actionable ? (
        <div style={{ ...cardStyle, marginBottom: 12 }}>
          <label
            htmlFor="quote-message"
            style={{ display: "block", fontSize: 14, fontWeight: 700 }}
          >
            修改意见（如需调整）
          </label>
          <textarea
            id="quote-message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="如需调整服务范围、交付周期或其他内容，请在这里说明。"
            style={{
              display: "block",
              width: "100%",
              boxSizing: "border-box",
              marginTop: 8,
              minHeight: 112,
              resize: "vertical",
              border: "1px solid #cbd5e1",
              borderRadius: 10,
              padding: 12,
              background: "#ffffff",
              color: "#0f172a",
              fontSize: 14,
              lineHeight: 1.6,
            }}
          />
          <div style={{ display: "grid", gap: 9, marginTop: 12 }}>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitDecision("accepted")}
              style={{
                ...buttonBase,
                border: "1px solid #0f172a",
                background: "#0f172a",
                color: "#ffffff",
                opacity: submitting ? 0.55 : 1,
              }}
            >
              {submitting ? "提交中..." : "确认报价"}
            </button>
            <button
              type="button"
              disabled={submitting || !message.trim()}
              onClick={() => void submitDecision("revision-requested")}
              style={{
                ...buttonBase,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#0f172a",
                opacity: submitting || !message.trim() ? 0.5 : 1,
              }}
            >
              提交修改意见
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          style={{
            ...cardStyle,
            marginBottom: 12,
            borderColor: "#fecaca",
            color: "#b91c1c",
          }}
        >
          {error}
        </p>
      ) : null}

      {success ? (
        <p
          role="status"
          style={{
            ...cardStyle,
            marginBottom: 12,
            borderColor: "#a7f3d0",
            background: "#ecfdf5",
            color: "#065f46",
          }}
        >
          {success}
        </p>
      ) : null}

      <p
        style={{
          margin: "16px 2px 4px",
          paddingTop: 14,
          borderTop: "1px solid #e2e8f0",
          color: "#64748b",
          fontSize: 12,
          lineHeight: 1.7,
        }}
      >
        本页面仅用于报价展示与客户确认，不构成在线支付凭证。付款需由服务方人工核实。实际施工、结构安全、燃气、电气、防水等事项应由具备相应资质的专业人员现场核查。
      </p>
    </section>
  );
}

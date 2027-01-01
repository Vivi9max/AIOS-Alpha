"use client";

import { useEffect, useState } from "react";

type Props = {
  orderId: string;
};

type Followup = {
  orderId: string;
  customerName: string;
  status:
    | "NOT_READY"
    | "NEEDS_ARCHIVE"
    | "NEEDS_CUSTOMER_LINK"
    | "WAITING_FOR_CUSTOMER"
    | "NEEDS_ISSUE_CONFIRMATION"
    | "CUSTOMER_ACCEPTED";
  title: string;
  reason: string;
  draft: string;
  canContactCustomer: boolean;
  archiveCount: number;
  hasActiveCustomerLink: boolean;
  customerAccepted: boolean | null;
  externalMessageSent: false;
};

const SESSION_KEY = "aios-founder-access-key";

function founderHeaders(): Record<string, string> {
  if (typeof window === "undefined") {
    return {};
  }

  const key =
    window.sessionStorage.getItem(SESSION_KEY)?.trim() ?? "";

  return key
    ? { "x-aios-founder-key": key }
    : {};
}

export default function SpaceMakeoverDeliveryFollowupAgent({
  orderId,
}: Props) {
  const [followup, setFollowup] = useState<Followup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function loadFollowup() {
    setLoading(true);
    setError("");
    setCopied(false);

    try {
      const headers = founderHeaders();

      if (!headers["x-aios-founder-key"]) {
        throw new Error("FOUNDER_ACCESS_KEY_MISSING");
      }

      const response = await fetch(
        `/api/founder/space-makeover/${encodeURIComponent(orderId)}/followup`,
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
            : `FOLLOWUP_LOAD_FAILED_HTTP_${response.status}`,
        );
      }

      setFollowup(data.followup as Followup);
    } catch (loadError) {
      setFollowup(null);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "FOLLOWUP_LOAD_FAILED",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFollowup();
    // Reload only when the selected order changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  async function copyDraft() {
    if (!followup?.canContactCustomer || !followup.draft) {
      return;
    }

    try {
      await navigator.clipboard.writeText(followup.draft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("COPY_FAILED");
    }
  }

  return (
    <section
      style={{
        marginTop: 14,
        padding: 15,
        border: "1px solid #e2e8f0",
        borderRadius: 12,
        background: "#ffffff",
        color: "#0f172a",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 750,
          letterSpacing: "0.08em",
          color: "#64748b",
          marginBottom: 5,
        }}
      >
        SPACE MAKEOVER · AGENT
      </div>

      <h3 style={{ margin: 0, fontSize: 15 }}>
        客户交付跟进
      </h3>

      <p
        style={{
          margin: "6px 0 12px",
          fontSize: 12,
          lineHeight: 1.7,
          color: "#64748b",
        }}
      >
        自动核对交付状态和客户验收记录，生成必要的跟进建议。不会自动联系客户。
      </p>

      {loading ? (
        <p style={{ fontSize: 12, color: "#64748b" }}>
          Agent 正在核对订单、交付归档和客户验收记录…
        </p>
      ) : error ? (
        <div>
          <p
            role="alert"
            style={{
              fontSize: 12,
              lineHeight: 1.7,
              color: "#b91c1c",
              overflowWrap: "anywhere",
            }}
          >
            跟进分析暂不可用：{error}
          </p>

          <button
            type="button"
            onClick={() => void loadFollowup()}
            style={{
              minHeight: 36,
              padding: "0 12px",
              border: "1px solid #cbd5e1",
              borderRadius: 8,
              background: "#ffffff",
              color: "#334155",
              fontSize: 12,
              fontWeight: 650,
            }}
          >
            重新检查
          </button>
        </div>
      ) : followup ? (
        <div>
          <div
            style={{
              padding: 11,
              borderRadius: 9,
              background: "#f8fafc",
              marginBottom: 10,
            }}
          >
            <strong style={{ fontSize: 13 }}>
              {followup.title}
            </strong>

            <p
              style={{
                margin: "6px 0 0",
                fontSize: 12,
                lineHeight: 1.7,
                color: "#475569",
              }}
            >
              {followup.reason}
            </p>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 7,
              marginBottom: 10,
              fontSize: 11,
              color: "#64748b",
            }}
          >
            <span>归档版本：{followup.archiveCount}</span>
            <span>
              客户链接：
              {followup.hasActiveCustomerLink ? "有效" : "无有效链接"}
            </span>
            <span>
              客户验收：
              {followup.customerAccepted === true
                ? "已确认"
                : followup.customerAccepted === false
                  ? "尚未确认"
                  : "未记录"}
            </span>
          </div>

          {followup.canContactCustomer && followup.draft ? (
            <>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  marginBottom: 7,
                }}
              >
                客户跟进话术（发送前请核对）
              </div>

              <div
                style={{
                  padding: 12,
                  border: "1px solid #e2e8f0",
                  borderRadius: 9,
                  background: "#ffffff",
                  fontSize: 13,
                  lineHeight: 1.85,
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                }}
              >
                {followup.draft}
              </div>

              <button
                type="button"
                onClick={() => void copyDraft()}
                style={{
                  width: "100%",
                  minHeight: 40,
                  marginTop: 10,
                  border: "1px solid #cbd5e1",
                  borderRadius: 8,
                  background: "#f8fafc",
                  color: "#0f172a",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {copied ? "已复制" : "复制跟进话术"}
              </button>

              <p
                style={{
                  margin: "8px 0 0",
                  fontSize: 11,
                  lineHeight: 1.65,
                  color: "#64748b",
                }}
              >
                复制后由你决定是否发送。客户回复后，请在现有订单交付复盘中记录真实反馈和验收结果。
              </p>
            </>
          ) : (
            <p
              style={{
                margin: 0,
                fontSize: 12,
                lineHeight: 1.7,
                color: "#64748b",
              }}
            >
              当前无需发送客户跟进消息。
            </p>
          )}

          <button
            type="button"
            onClick={() => void loadFollowup()}
            style={{
              width: "100%",
              minHeight: 36,
              marginTop: 10,
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              background: "#ffffff",
              color: "#475569",
              fontSize: 11,
              fontWeight: 650,
            }}
          >
            重新核对订单状态
          </button>
        </div>
      ) : null}
    </section>
  );
}

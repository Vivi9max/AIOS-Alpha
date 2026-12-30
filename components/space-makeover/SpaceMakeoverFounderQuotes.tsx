"use client";

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties, FormEvent } from "react";

type PackageType = "diagnostic" | "single-space" | "full-plan";

type Quote = {
  id: string;
  version: number;
  packageType: PackageType;
  title: string;
  scope: string;
  amountFen: number;
  deliveryDays: number;
  revisionCount: number;
  terms: string;
  createdAt: number;
  expiresAt: number;
  decision: "pending" | "accepted" | "revision-requested" | "revoked";
  decisionAt: number | null;
  customerMessage: string;
};

type Props = {
  orderId: string;
  initialPackage: PackageType;
  initialAmountFen: number;
};

const PACKAGE_LABELS: Record<PackageType, string> = {
  diagnostic: "空间诊断",
  "single-space": "单空间改造",
  "full-plan": "完整空间方案",
};

const DECISION_LABELS = {
  pending: "等待客户确认",
  accepted: "客户已接受",
  "revision-requested": "客户要求修改",
  revoked: "已撤销",
};

function money(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`;
}

function date(value: number) {
  return new Date(value).toLocaleString("zh-CN");
}

function accessKey() {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem("aios-founder-access-key") || "";
}

export function SpaceMakeoverFounderQuotes({
  orderId,
  initialPackage,
  initialAmountFen,
}: Props) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [customerUrl, setCustomerUrl] = useState("");

  const [packageType, setPackageType] =
    useState<PackageType>(initialPackage);
  const [title, setTitle] = useState(PACKAGE_LABELS[initialPackage]);
  const [scope, setScope] = useState("");
  const [amount, setAmount] = useState(
    (initialAmountFen / 100).toFixed(2),
  );
  const [deliveryDays, setDeliveryDays] = useState("3");
  const [revisionCount, setRevisionCount] = useState("1");
  const [validityDays, setValidityDays] = useState("7");
  const [terms, setTerms] = useState(
    "客户确认报价后，请人工核实实际到账。确认收款后再启动设计工作。",
  );

  const endpoint =
    `/api/founder/space-makeover/${encodeURIComponent(orderId)}/quotes`;

  const requestHeaders = useCallback(() => ({
    Authorization: `Bearer ${accessKey()}`,
    "Content-Type": "application/json",
  }), []);

  const loadQuotes = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(endpoint, {
        method: "GET",
        headers: requestHeaders(),
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.code || "读取报价记录失败");
      }

      setQuotes(Array.isArray(data.quotes) ? data.quotes : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "读取报价记录失败",
      );
    } finally {
      setLoading(false);
    }
  }, [endpoint, requestHeaders]);

  useEffect(() => {
    void loadQuotes();
  }, [loadQuotes]);

  async function createQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setCustomerUrl("");

    const amountNumber = Number(amount);

    if (!title.trim() || !scope.trim()) {
      setError("请填写报价名称和服务范围。");
      return;
    }

    if (!Number.isFinite(amountNumber) || amountNumber < 0) {
      setError("报价金额无效。");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          mode: "create",
          input: {
            packageType,
            title,
            scope,
            amountFen: Math.round(amountNumber * 100),
            deliveryDays: Number(deliveryDays),
            revisionCount: Number(revisionCount),
            validityDays: Number(validityDays),
            terms,
          },
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.code || "创建报价失败");
      }

      setCustomerUrl(data.customerUrl || "");
      setNotice(
        "报价版本已创建。请立即复制客户专属链接并发送给客户。",
      );

      await loadQuotes();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "创建报价失败",
      );
    } finally {
      setSaving(false);
    }
  }

  async function revokeQuote(quoteId: string) {
    if (!window.confirm("确定撤销这份报价吗？撤销后客户链接将失效。")) {
      return;
    }

    setError("");
    setNotice("");

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify({
          mode: "revoke",
          quoteId,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.code || "撤销报价失败");
      }

      setNotice("报价已撤销。");
      await loadQuotes();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "撤销报价失败",
      );
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("已复制到剪贴板。");
    } catch {
      setError("复制失败，请长按链接手动复制。");
    }
  }

  const inputStyle: CSSProperties = {
    display: "block",
    width: "100%",
    minWidth: 0,
    minHeight: 44,
    boxSizing: "border-box",
    padding: "10px 12px",
    border: "1px solid #cbd5e1",
    borderRadius: 10,
    background: "#ffffff",
    color: "#0f172a",
    fontSize: 16,
    lineHeight: 1.5,
  };

  const labelStyle: CSSProperties = {
    display: "block",
    fontSize: 13,
    fontWeight: 650,
    marginBottom: 7,
    color: "#334155",
  };

  const buttonStyle: CSSProperties = {
    minHeight: 44,
    border: "1px solid #cbd5e1",
    borderRadius: 10,
    padding: "10px 14px",
    background: "#ffffff",
    color: "#0f172a",
    cursor: "pointer",
    fontSize: 14,
    fontWeight: 650,
    boxSizing: "border-box",
  };

  const cardStyle: CSSProperties = {
    minWidth: 0,
    padding: 14,
    border: "1px solid #e2e8f0",
    borderRadius: 13,
    background: "#ffffff",
    boxSizing: "border-box",
  };

  return (
    <section
      style={{
        width: "100%",
        minWidth: 0,
        marginTop: 22,
        paddingTop: 20,
        borderTop: "1px solid #e2e8f0",
        boxSizing: "border-box",
        color: "#0f172a",
      }}
    >
      <div style={{ marginBottom: 18 }}>
        <div
          style={{
            fontSize: 11,
            fontWeight: 750,
            letterSpacing: "0.12em",
            color: "#64748b",
            marginBottom: 7,
          }}
        >
          SPACE MAKEOVER · FOUNDER
        </div>

        <h3
          style={{
            fontSize: 19,
            lineHeight: 1.4,
            fontWeight: 750,
            margin: "0 0 8px",
            color: "#0f172a",
          }}
        >
          正式报价与客户确认
        </h3>

        <p
          style={{
            margin: 0,
            color: "#64748b",
            fontSize: 13,
            lineHeight: 1.75,
          }}
        >
          创建独立报价版本，生成客户专属链接。
          客户可以查看报价、接受报价或提出修改意见。
          客户确认不代表已经付款，必须人工核实到账。
        </p>
      </div>

      {error ? (
        <div
          role="alert"
          style={{
            ...cardStyle,
            marginBottom: 14,
            borderColor: "#fecaca",
            background: "#fef2f2",
            color: "#b91c1c",
            fontSize: 13,
            lineHeight: 1.6,
          }}
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          style={{
            ...cardStyle,
            marginBottom: 14,
            borderColor: "#bbf7d0",
            background: "#f0fdf4",
            color: "#166534",
            fontSize: 13,
            lineHeight: 1.6,
          }}
        >
          {notice}
        </div>
      ) : null}

      {customerUrl ? (
        <div
          style={{
            ...cardStyle,
            marginBottom: 18,
            borderColor: "#bfdbfe",
            background: "#eff6ff",
          }}
        >
          <div
            style={{
              fontSize: 14,
              fontWeight: 750,
              marginBottom: 9,
              color: "#1e40af",
            }}
          >
            客户专属报价链接
          </div>

          <div
            style={{
              padding: 11,
              borderRadius: 9,
              background: "#ffffff",
              border: "1px solid #dbeafe",
              fontSize: 12,
              lineHeight: 1.6,
              overflowWrap: "anywhere",
              wordBreak: "break-all",
              color: "#1e293b",
            }}
          >
            {customerUrl}
          </div>

          <button
            type="button"
            style={{
              ...buttonStyle,
              width: "100%",
              marginTop: 11,
              background: "#1d4ed8",
              borderColor: "#1d4ed8",
              color: "#ffffff",
            }}
            onClick={() => void copyText(customerUrl)}
          >
            复制客户专属链接
          </button>

          <p
            style={{
              margin: "9px 0 0",
              color: "#475569",
              fontSize: 11,
              lineHeight: 1.6,
            }}
          >
            链接包含客户访问凭证，请仅发送给对应客户并妥善保存。
          </p>
        </div>
      ) : null}

      <div style={{ ...cardStyle, marginBottom: 22 }}>
        <div style={{ marginBottom: 15 }}>
          <h4
            style={{
              margin: "0 0 5px",
              fontSize: 15,
              fontWeight: 750,
            }}
          >
            创建正式报价
          </h4>
          <p
            style={{
              margin: 0,
              fontSize: 12,
              color: "#64748b",
              lineHeight: 1.6,
            }}
          >
            每次提交都会创建新的报价版本，不覆盖历史报价。
          </p>
        </div>

        <form
          onSubmit={(event) => void createQuote(event)}
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
            gap: 15,
            minWidth: 0,
          }}
        >
          <label style={{ display: "block", minWidth: 0 }}>
            <span style={labelStyle}>服务套餐</span>
            <select
              value={packageType}
              onChange={(event) => {
                const value = event.target.value as PackageType;
                setPackageType(value);
                setTitle(PACKAGE_LABELS[value]);
              }}
              style={inputStyle}
            >
              <option value="diagnostic">空间诊断</option>
              <option value="single-space">单空间改造</option>
              <option value="full-plan">完整空间方案</option>
            </select>
          </label>

          <label style={{ display: "block", minWidth: 0 }}>
            <span style={labelStyle}>报价名称</span>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              style={inputStyle}
              maxLength={120}
              required
              placeholder="例如：测试客户A｜单空间改造｜¥99体验报价"
            />
          </label>

          <label style={{ display: "block", minWidth: 0 }}>
            <span style={labelStyle}>服务范围</span>
            <textarea
              value={scope}
              onChange={(event) => setScope(event.target.value)}
              style={{
                ...inputStyle,
                minHeight: 116,
                resize: "vertical",
              }}
              maxLength={4000}
              placeholder="填写诊断内容、布局方案、效果图数量、家具建议及交付内容"
              required
            />
          </label>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr)",
              gap: 13,
              padding: 13,
              borderRadius: 11,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              minWidth: 0,
            }}
          >
            <label style={{ display: "block", minWidth: 0 }}>
              <span style={labelStyle}>报价金额（元）</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                style={inputStyle}
                required
              />
            </label>

            <label style={{ display: "block", minWidth: 0 }}>
              <span style={labelStyle}>交付周期（天）</span>
              <input
                type="number"
                min="1"
                max="365"
                value={deliveryDays}
                onChange={(event) => setDeliveryDays(event.target.value)}
                style={inputStyle}
                required
              />
            </label>

            <label style={{ display: "block", minWidth: 0 }}>
              <span style={labelStyle}>修改次数</span>
              <input
                type="number"
                min="0"
                max="20"
                value={revisionCount}
                onChange={(event) => setRevisionCount(event.target.value)}
                style={inputStyle}
                required
              />
            </label>

            <label style={{ display: "block", minWidth: 0 }}>
              <span style={labelStyle}>有效期（天）</span>
              <input
                type="number"
                min="1"
                max="90"
                value={validityDays}
                onChange={(event) => setValidityDays(event.target.value)}
                style={inputStyle}
                required
              />
            </label>
          </div>

          <label style={{ display: "block", minWidth: 0 }}>
            <span style={labelStyle}>报价条款与备注</span>
            <textarea
              value={terms}
              onChange={(event) => setTerms(event.target.value)}
              style={{
                ...inputStyle,
                minHeight: 95,
                resize: "vertical",
              }}
              maxLength={4000}
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            style={{
              ...buttonStyle,
              width: "100%",
              minHeight: 48,
              background: "#0f172a",
              color: "#ffffff",
              borderColor: "#0f172a",
              fontSize: 14,
              opacity: saving ? 0.6 : 1,
              cursor: saving ? "wait" : "pointer",
            }}
          >
            {saving ? "正在创建报价..." : "创建正式报价版本"}
          </button>
        </form>
      </div>

      <div style={{ minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            marginBottom: 12,
          }}
        >
          <div>
            <h4
              style={{
                fontSize: 16,
                fontWeight: 750,
                margin: 0,
              }}
            >
              报价历史
            </h4>
            <p
              style={{
                margin: "4px 0 0",
                color: "#64748b",
                fontSize: 12,
              }}
            >
              共 {quotes.length} 个报价版本
            </p>
          </div>

          <button
            type="button"
            style={buttonStyle}
            onClick={() => void loadQuotes()}
            disabled={loading}
          >
            {loading ? "刷新中..." : "刷新报价"}
          </button>
        </div>

        {quotes.length === 0 ? (
          <div
            style={{
              ...cardStyle,
              textAlign: "center",
              padding: "26px 14px",
              color: "#64748b",
              fontSize: 13,
              lineHeight: 1.7,
            }}
          >
            {loading ? "正在读取报价记录..." : "暂无报价版本。"}
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0, 1fr)",
              gap: 11,
            }}
          >
            {quotes.map((quote) => (
              <article
                key={quote.id}
                style={{
                  ...cardStyle,
                  padding: 14,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 9,
                  }}
                >
                  <div
                    style={{
                      minWidth: 0,
                      flex: "1 1 180px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        color: "#64748b",
                        fontWeight: 700,
                        marginBottom: 5,
                      }}
                    >
                      报价版本 V{quote.version}
                    </div>

                    <strong
                      style={{
                        display: "block",
                        fontSize: 14,
                        lineHeight: 1.6,
                        overflowWrap: "anywhere",
                      }}
                    >
                      {quote.title}
                    </strong>
                  </div>

                  <span
                    style={{
                      flexShrink: 0,
                      padding: "5px 9px",
                      borderRadius: 20,
                      background:
                        quote.decision === "accepted"
                          ? "#dcfce7"
                          : quote.decision === "revoked"
                            ? "#f1f5f9"
                            : quote.decision === "revision-requested"
                              ? "#fef3c7"
                              : "#eff6ff",
                      color:
                        quote.decision === "accepted"
                          ? "#166534"
                          : quote.decision === "revoked"
                            ? "#475569"
                            : quote.decision === "revision-requested"
                              ? "#92400e"
                              : "#1d4ed8",
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {DECISION_LABELS[quote.decision]}
                  </span>
                </div>

                <div
                  style={{
                    marginTop: 14,
                    padding: 12,
                    borderRadius: 10,
                    background: "#f8fafc",
                  }}
                >
                  <div
                    style={{
                      color: "#64748b",
                      fontSize: 11,
                      marginBottom: 4,
                    }}
                  >
                    报价金额
                  </div>

                  <strong
                    style={{
                      display: "block",
                      fontSize: 23,
                      lineHeight: 1.35,
                      color: "#0f172a",
                      fontWeight: 800,
                    }}
                  >
                    {money(quote.amountFen)}
                  </strong>

                  <div
                    style={{
                      marginTop: 8,
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "6px 14px",
                      color: "#475569",
                      fontSize: 12,
                    }}
                  >
                    <span>{quote.deliveryDays} 天交付</span>
                    <span>修改 {quote.revisionCount} 次</span>
                  </div>
                </div>

                <div
                  style={{
                    marginTop: 12,
                    color: "#64748b",
                    fontSize: 12,
                    lineHeight: 1.8,
                  }}
                >
                  <div>创建：{date(quote.createdAt)}</div>
                  <div>到期：{date(quote.expiresAt)}</div>
                </div>

                {quote.customerMessage ? (
                  <div
                    style={{
                      marginTop: 12,
                      padding: 11,
                      borderRadius: 9,
                      background: "#fffbeb",
                      border: "1px solid #fde68a",
                      fontSize: 12,
                      lineHeight: 1.7,
                      overflowWrap: "anywhere",
                    }}
                  >
                    <strong style={{ color: "#92400e" }}>
                      客户反馈
                    </strong>
                    <p style={{ margin: "5px 0 0", color: "#78350f" }}>
                      {quote.customerMessage}
                    </p>
                  </div>
                ) : null}

                {quote.decision === "pending" ? (
                  <button
                    type="button"
                    style={{
                      ...buttonStyle,
                      width: "100%",
                      marginTop: 13,
                      color: "#b91c1c",
                      borderColor: "#fecaca",
                      background: "#fffafa",
                    }}
                    onClick={() => void revokeQuote(quote.id)}
                  >
                    撤销此报价
                  </button>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

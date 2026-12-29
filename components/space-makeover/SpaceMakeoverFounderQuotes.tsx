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
  const [title, setTitle] = useState(
    PACKAGE_LABELS[initialPackage],
  );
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
    width: "100%",
    boxSizing: "border-box",
    padding: "10px 12px",
    border: "1px solid var(--border, #d1d5db)",
    borderRadius: 8,
    background: "var(--background, #fff)",
    color: "inherit",
    fontSize: 14,
  };

  const labelStyle: CSSProperties = {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    marginBottom: 6,
  };

  const buttonStyle: CSSProperties = {
    border: "1px solid var(--border, #d1d5db)",
    borderRadius: 8,
    padding: "9px 13px",
    background: "var(--surface, #f8fafc)",
    color: "inherit",
    cursor: "pointer",
    fontSize: 13,
  };

  return (
    <section
      style={{
        marginTop: 20,
        paddingTop: 18,
        borderTop: "1px solid var(--border, #e5e7eb)",
      }}
    >
      <h3 style={{ fontSize: 17, margin: "0 0 8px" }}>
        正式报价与客户确认
      </h3>

      <p style={{ color: "#64748b", fontSize: 12, lineHeight: 1.7 }}>
        每次创建都会生成独立报价版本。客户通过专属链接查看并接受或提出修改意见。
        客户确认不代表已付款，必须人工核实到账。
      </p>

      {error ? (
        <p style={{ color: "#dc2626", fontSize: 13 }}>{error}</p>
      ) : null}

      {notice ? (
        <p style={{ color: "#15803d", fontSize: 13 }}>{notice}</p>
      ) : null}

      {customerUrl ? (
        <div
          style={{
            padding: 12,
            borderRadius: 8,
            background: "var(--surface, #f1f5f9)",
            marginBottom: 16,
          }}
        >
          <strong style={{ fontSize: 13 }}>客户专属报价链接</strong>
          <p style={{ fontSize: 12, wordBreak: "break-all" }}>
            {customerUrl}
          </p>
          <button
            type="button"
            style={buttonStyle}
            onClick={() => void copyText(customerUrl)}
          >
            复制客户链接
          </button>
          <p style={{ fontSize: 11, color: "#64748b" }}>
            此链接包含一次性签发的访问凭证。请妥善保存并发送给对应客户。
          </p>
        </div>
      ) : null}

      <form
        onSubmit={(event) => void createQuote(event)}
        style={{ display: "grid", gap: 12 }}
      >
        <label>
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

        <label>
          <span style={labelStyle}>报价名称</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            style={inputStyle}
            maxLength={120}
            required
          />
        </label>

        <label>
          <span style={labelStyle}>服务范围</span>
          <textarea
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            style={{ ...inputStyle, minHeight: 100 }}
            maxLength={4000}
            placeholder="填写诊断内容、布局方案、效果图数量、家具建议及交付内容"
            required
          />
        </label>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
            gap: 10,
          }}
        >
          <label>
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

          <label>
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

          <label>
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

          <label>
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

        <label>
          <span style={labelStyle}>报价条款与备注</span>
          <textarea
            value={terms}
            onChange={(event) => setTerms(event.target.value)}
            style={{ ...inputStyle, minHeight: 75 }}
            maxLength={4000}
          />
        </label>

        <button
          type="submit"
          disabled={saving}
          style={{
            ...buttonStyle,
            background: "#0f172a",
            color: "#fff",
            borderColor: "#0f172a",
            opacity: saving ? 0.6 : 1,
          }}
        >
          {saving ? "正在创建报价..." : "创建正式报价版本"}
        </button>
      </form>

      <div style={{ marginTop: 22 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
          }}
        >
          <h4 style={{ fontSize: 14, margin: 0 }}>报价历史</h4>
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
          <p style={{ color: "#64748b", fontSize: 13 }}>
            暂无报价版本。
          </p>
        ) : (
          <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
            {quotes.map((quote) => (
              <article
                key={quote.id}
                style={{
                  padding: 12,
                  border: "1px solid var(--border, #e5e7eb)",
                  borderRadius: 9,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <strong>
                    V{quote.version} · {quote.title}
                  </strong>
                  <span style={{ fontSize: 12, color: "#64748b" }}>
                    {DECISION_LABELS[quote.decision]}
                  </span>
                </div>

                <p style={{ fontSize: 13, margin: "8px 0" }}>
                  {money(quote.amountFen)} · {quote.deliveryDays}天交付 ·
                  修改{quote.revisionCount}次
                </p>

                <p style={{ fontSize: 12, color: "#64748b" }}>
                  创建：{date(quote.createdAt)}
                  <br />
                  到期：{date(quote.expiresAt)}
                </p>

                {quote.customerMessage ? (
                  <p style={{ fontSize: 13 }}>
                    客户反馈：{quote.customerMessage}
                  </p>
                ) : null}

                {quote.decision === "pending" ? (
                  <button
                    type="button"
                    style={buttonStyle}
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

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

export function SpaceMakeoverCustomerQuote({
  orderId,
  token,
}: Props) {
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
          headers: {
            Accept: "application/json",
          },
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

    if (
      decision === "revision-requested" &&
      !message.trim()
    ) {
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

  if (loading) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-slate-600">
          正在安全读取报价...
        </p>
      </section>
    );
  }

  if (!quote) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          空间改造服务报价
        </h1>
        <p className="mt-4 text-sm text-red-600">
          {error || "报价暂不可用。"}
        </p>
      </section>
    );
  }

  const expired = quote.expiresAt <= Date.now();
  const actionable =
    quote.decision === "pending" && !expired;

  const decisionLabel: Record<QuoteDecision, string> = {
    pending: "等待客户确认",
    accepted: "客户已确认",
    "revision-requested": "客户要求修改",
    revoked: "报价已撤销",
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="bg-slate-900 px-6 py-7 text-white">
        <p className="text-xs font-medium tracking-[0.18em] text-slate-300">
          AIOS SPACE MAKEOVER
        </p>
        <h1 className="mt-3 text-2xl font-semibold">
          空间改造服务报价
        </h1>
        <p className="mt-2 text-sm text-slate-300">
          报价版本 V{quote.version}
        </p>
      </header>

      <div className="space-y-6 p-6">
        <div>
          <p className="text-sm text-slate-500">
            服务方案
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900">
            {quote.title}
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            订单编号：{quote.orderId}
          </p>
        </div>

        <div className="rounded-xl bg-slate-50 p-5">
          <p className="text-sm text-slate-500">
            本次报价金额
          </p>
          <p className="mt-2 text-3xl font-bold text-slate-900">
            {formatMoney(quote.amountFen)}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">
              预计交付周期
            </p>
            <p className="mt-2 text-lg font-semibold text-slate-900">
              {quote.deliveryDays} 天
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-500">
              包含修改次数
            </p>
            <p className="mt-2 text-lg font-semibold text-slate-900">
              {quote.revisionCount} 次
            </p>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            服务范围
          </h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-700">
            {quote.scope}
          </p>
        </div>

        {quote.terms ? (
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              补充条款
            </h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-700">
              {quote.terms}
            </p>
          </div>
        ) : null}

        <div className="rounded-xl border border-slate-200 p-4 text-sm text-slate-600">
          <p>
            报价创建时间：{formatDate(quote.createdAt)}
          </p>
          <p className="mt-2">
            报价有效期至：{formatDate(quote.expiresAt)}
          </p>
          <p className="mt-2">
            当前状态：{decisionLabel[quote.decision]}
          </p>
        </div>

        {quote.decision === "accepted" ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            你已确认该报价。请按照服务方提供的方式完成付款。服务方人工核实收款后才会启动设计工作。
          </div>
        ) : null}

        {quote.decision === "revision-requested" ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">
              已提交修改意见
            </p>
            <p className="mt-2 whitespace-pre-wrap">
              {quote.customerMessage}
            </p>
            <p className="mt-2">
              请等待服务方提供新版本报价。
            </p>
          </div>
        ) : null}

        {quote.decision === "revoked" ? (
          <p className="rounded-xl bg-slate-100 p-4 text-sm text-slate-600">
            该报价已撤销，不能继续确认。
          </p>
        ) : null}

        {expired && quote.decision === "pending" ? (
          <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">
            该报价已超过有效期，不能继续确认。请联系服务方重新报价。
          </p>
        ) : null}

        {actionable ? (
          <div className="space-y-4 border-t border-slate-200 pt-5">
            <div>
              <label
                htmlFor="quote-message"
                className="block text-sm font-semibold text-slate-900"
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
                className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 text-sm text-slate-900 outline-none focus:border-slate-500"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitDecision("accepted")}
                className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "提交中..." : "确认报价"}
              </button>

              <button
                type="button"
                disabled={submitting || !message.trim()}
                onClick={() => void submitDecision("revision-requested")}
                className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                提交修改意见
              </button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}

        {success ? (
          <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
            {success}
          </p>
        ) : null}

        <p className="border-t border-slate-100 pt-4 text-xs leading-6 text-slate-500">
          本页面仅用于报价展示与客户确认，不构成在线支付凭证。付款需由服务方人工核实。实际施工、结构安全、燃气、电气、防水等事项应由具备相应资质的专业人员现场核查。
        </p>
      </div>
    </section>
  );
}

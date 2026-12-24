"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface Order {
  id: string;
  customerName: string;
  city: string;
  spaceType: string;
  sourceChannel: string;
  quotedAmountFen: number;
  paidAmountFen: number;
  stage: string;
  updatedAt: number;
}

interface Closeout {
  orderId: string;
  actualCostFen: number;
  productionMinutes: number;
  customerAccepted: boolean;
  customerFeedback: string;
  closeoutNotes: string;
  revision: number;
  updatedAt: number;
  completedAt: number | null;
}

interface BaseResponse {
  success: boolean;
  message?: string;
  code?: string;
}

interface ApiResponse extends BaseResponse {
  records?: Closeout[];
  record?: Closeout;
  stats?: {
    closeoutRecords: number;
    acceptedOrders: number;
    collectedAmountFen: number;
    actualCostFen: number;
    contributionFen: number;
    productionMinutes: number;
    contributionIsBeforeTaxAndOverhead: boolean;
    revenueUsesManuallyRecordedPayments: boolean;
  };
}

const API = "/api/founder/space-makeover/closeout";
const ORDER_API = "/api/founder/space-makeover";
const SESSION_KEY = "aios-founder-access-key";

function money(fen: number) {
  return `¥${(fen / 100).toFixed(2)}`;
}

function accessKey() {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(SESSION_KEY) || "";
}

async function request<T extends BaseResponse>(
  url: string,
  method: "GET" | "POST",
  body?: Record<string, unknown>,
): Promise<T> {
  const key = accessKey();
  if (!key) throw new Error("未找到 Founder Access Key，请先登录 Founder 控制台。");

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = (await response.json()) as T;
  if (!response.ok || !data.success) {
    throw new Error(data.message || data.code || `HTTP ${response.status}`);
  }
  return data;
}

export default function SpaceMakeoverOperationsPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [closeouts, setCloseouts] = useState<Closeout[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [cost, setCost] = useState("0.00");
  const [minutes, setMinutes] = useState("0");
  const [accepted, setAccepted] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [notes, setNotes] = useState("");
  const [stats, setStats] = useState<ApiResponse["stats"]>(undefined);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedOrder = useMemo(
    () => orders.find((order) => order.id === selectedId) || null,
    [orders, selectedId],
  );
  const selectedCloseout = useMemo(
    () => closeouts.find((item) => item.orderId === selectedId) || null,
    [closeouts, selectedId],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [orderData, closeoutData] = await Promise.all([
        request<ApiResponse & { records?: Order[] }>(ORDER_API, "GET"),
        request<ApiResponse>(API, "GET"),
      ]);
      setOrders(orderData.records || []);
      setCloseouts(closeoutData.records || []);
      setStats(closeoutData.stats);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取经营数据失败。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function selectOrder(order: Order) {
    const item = closeouts.find((entry) => entry.orderId === order.id);
    setSelectedId(order.id);
    setCost(((item?.actualCostFen ?? 0) / 100).toFixed(2));
    setMinutes(String(item?.productionMinutes ?? 0));
    setAccepted(item?.customerAccepted ?? false);
    setFeedback(item?.customerFeedback ?? "");
    setNotes(item?.closeoutNotes ?? "");
    setNotice("");
    setError("");
  }

  async function save() {
    if (!selectedOrder) return;

    const costNumber = Number(cost);
    const minutesNumber = Number(minutes);
    if (!Number.isFinite(costNumber) || costNumber < 0) {
      setError("实际直接成本必须是有效的非负金额。");
      return;
    }
    if (!Number.isSafeInteger(minutesNumber) || minutesNumber < 0) {
      setError("制作耗时必须是非负整数分钟。");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request<ApiResponse>(API, "POST", {
        orderId: selectedOrder.id,
        actualCostFen: Math.round(costNumber * 100),
        productionMinutes: minutesNumber,
        customerAccepted: accepted,
        customerFeedback: feedback,
        closeoutNotes: notes,
      });
      setNotice("订单经营复盘已保存。");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存经营复盘失败。");
    } finally {
      setSaving(false);
    }
  }

  const card: React.CSSProperties = {
    border: "1px solid var(--border, #e5e7eb)",
    borderRadius: 12,
    padding: 14,
    background: "var(--background, #fff)",
  };
  const input: React.CSSProperties = {
    width: "100%",
    minHeight: 42,
    padding: "9px 11px",
    border: "1px solid var(--border, #d1d5db)",
    borderRadius: 8,
    background: "var(--background, #fff)",
    color: "var(--foreground, #111827)",
    boxSizing: "border-box",
  };
  const label: React.CSSProperties = {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    marginBottom: 6,
  };

  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: "24px 16px 56px", color: "var(--foreground, #111827)" }}>
      <header style={{ marginBottom: 20 }}>
        <p style={{ margin: "0 0 7px", fontSize: 12, fontWeight: 700, letterSpacing: 1, color: "#64748b" }}>
          AIOS FOUNDER · BUSINESS OPERATIONS
        </p>
        <h1 style={{ margin: "0 0 8px", fontSize: 25 }}>订单经营与交付复盘</h1>
        <p style={{ margin: 0, color: "#64748b", fontSize: 14, lineHeight: 1.7 }}>
          记录真实订单的直接成本、制作耗时、客户验收和反馈，计算订单贡献额。
        </p>
        <p style={{ margin: "10px 0 0" }}>
          <a href="/founder/space-makeover" style={{ color: "inherit" }}>← 返回客户与订单管理</a>
        </p>
      </header>

      {error ? <div role="alert" style={{ ...card, borderColor: "#ef4444", color: "#b91c1c", marginBottom: 12 }}>{error}</div> : null}
      {notice ? <div role="status" style={{ ...card, borderColor: "#86b89a", marginBottom: 12 }}>{notice}</div> : null}

      <section style={{ marginBottom: 18 }}>
        <h2 style={{ fontSize: 17 }}>经营汇总</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 10 }}>
          {[
            ["已建复盘", stats?.closeoutRecords ?? 0],
            ["客户已验收", stats?.acceptedOrders ?? 0],
            ["已复盘订单收款", money(stats?.collectedAmountFen ?? 0)],
            ["实际直接成本", money(stats?.actualCostFen ?? 0)],
            ["订单贡献额", money(stats?.contributionFen ?? 0)],
            ["制作总耗时", `${Math.round((stats?.productionMinutes ?? 0) / 60 * 10) / 10} 小时`],
          ].map(([name, value]) => (
            <div key={String(name)} style={card}>
              <p style={{ margin: "0 0 7px", color: "#64748b", fontSize: 12 }}>{name}</p>
              <strong style={{ fontSize: 20 }}>{value}</strong>
            </div>
          ))}
        </div>
        <p style={{ margin: "9px 0 0", color: "#64748b", fontSize: 12, lineHeight: 1.6 }}>
          订单贡献额 = 已登记收款 − 已登记直接成本；未扣税费、平台费用、固定开支和你的时间机会成本。收款仍是人工登记，不是支付平台核验。
        </p>
      </section>

      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: 14 }}>
        <div style={card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>选择订单</h2>
            <button type="button" onClick={() => void load()} disabled={loading} style={{ minHeight: 36 }}>刷新</button>
          </div>
          {loading ? <p>正在读取订单...</p> : orders.length === 0 ? <p style={{ color: "#64748b" }}>暂无订单。</p> : (
            <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
              {orders.map((order) => {
                const item = closeouts.find((entry) => entry.orderId === order.id);
                return (
                  <button key={order.id} type="button" onClick={() => selectOrder(order)} style={{
                    ...card, textAlign: "left", cursor: "pointer", color: "inherit",
                    borderColor: selectedId === order.id ? "#64748b" : "var(--border, #e5e7eb)",
                  }}>
                    <strong>{order.customerName} · {order.city}</strong>
                    <p style={{ margin: "6px 0", fontSize: 13, color: "#64748b" }}>{order.spaceType} · {order.stage}</p>
                    <p style={{ margin: 0, fontSize: 12 }}>
                      收款 {money(order.paidAmountFen)} · {item ? (item.customerAccepted ? "已验收" : "已记录复盘") : "未复盘"}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div style={card}>
          <h2 style={{ margin: "0 0 12px", fontSize: 17 }}>订单复盘记录</h2>
          {!selectedOrder ? <p style={{ color: "#64748b" }}>请先选择一笔订单。</p> : (
            <>
              <div style={{ padding: 10, borderRadius: 8, background: "var(--surface, #f8fafc)", marginBottom: 12, fontSize: 13, lineHeight: 1.7 }}>
                <strong>{selectedOrder.customerName} · {selectedOrder.spaceType}</strong>
                <div>订单编号：{selectedOrder.id}</div>
                <div>报价：{money(selectedOrder.quotedAmountFen)} · 已登记收款：{money(selectedOrder.paidAmountFen)}</div>
                {selectedCloseout ? <div>复盘修订：{selectedCloseout.revision}</div> : null}
              </div>

              <label style={{ display: "block", marginBottom: 12 }}>
                <span style={label}>实际直接成本（元）</span>
                <input inputMode="decimal" type="number" min="0" step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} style={input} />
              </label>
              <label style={{ display: "block", marginBottom: 12 }}>
                <span style={label}>实际制作耗时（分钟）</span>
                <input inputMode="numeric" type="number" min="0" step="1" value={minutes} onChange={(event) => setMinutes(event.target.value)} style={input} />
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 12, fontSize: 14 }}>
                <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                客户已确认验收（人工记录）
              </label>
              <label style={{ display: "block", marginBottom: 12 }}>
                <span style={label}>客户反馈</span>
                <textarea rows={3} value={feedback} onChange={(event) => setFeedback(event.target.value)} style={{ ...input, resize: "vertical" }} placeholder="记录客户满意点、问题或修改要求" />
              </label>
              <label style={{ display: "block", marginBottom: 12 }}>
                <span style={label}>本单复盘与经验</span>
                <textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} style={{ ...input, resize: "vertical" }} placeholder="记录实际工作步骤、返工原因、可复用流程" />
              </label>
              <button type="button" disabled={saving} onClick={() => void save()} style={{
                minHeight: 42, borderRadius: 8, padding: "9px 15px", border: "1px solid #111827",
                background: "#111827", color: "#fff", fontWeight: 700,
              }}>{saving ? "保存中..." : "保存订单复盘"}</button>
            </>
          )}
        </div>
      </section>

      <footer style={{ marginTop: 22, borderTop: "1px solid var(--border, #e5e7eb)", paddingTop: 14, fontSize: 12, color: "#64748b", lineHeight: 1.7 }}>
        本模块只记录人工提供的经营数据，不会自动核验付款、客户身份或验收。贡献额不是会计净利润，不包含税费、固定费用及时间成本。客户反馈和资料应仅在获得授权后用于公开案例。
      </footer>
    </main>
  );
}

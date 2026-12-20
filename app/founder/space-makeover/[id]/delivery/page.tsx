"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";

import type { CSSProperties } from "react";
import SpaceMakeoverImageAssets from "@/components/space-makeover/SpaceMakeoverImageAssets";
import SpaceMakeoverDeliveryVersions from "@/components/space-makeover/SpaceMakeoverDeliveryVersions";

interface OrderRecord {
  id: string;
  customerName: string;
  city: string;
  spaceType: string;
  dimensions: string;
  budget: string;
  style: string;
  goals: string;
  quotedAmountFen: number;
}

interface ShoppingItem {
  id: string;
  name: string;
  specification: string;
  quantity: number;
  unit: string;
  unitPriceFen: number;
  note: string;
}

interface DeliveryDocument {
  orderId: string;
  revision: number;
  version: number;
  problemSummary: string;
  layoutPlan: string;
  designNotes: string;
  imageReferences: string[];
  shoppingItems: ShoppingItem[];
  budgetNotes: string;
  customerHandover: string;
  updatedAt: number;
}

interface ApiResult {
  success: boolean;
  code?: string;
  message?: string;
  records?: OrderRecord[];
  document?: DeliveryDocument;
}

const SESSION_KEY = "aios-founder-access-key";
const ORDER_API = "/api/founder/space-makeover";

function emptyDocument(orderId: string): DeliveryDocument {
  return {
    orderId,
    revision: 0,
    version: 1,
    problemSummary: "",
    layoutPlan: "",
    designNotes: "",
    imageReferences: [],
    shoppingItems: [],
    budgetNotes: "",
    customerHandover: "",
    updatedAt: 0,
  };
}

function money(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`;
}

function getAccessKey(): string {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(SESSION_KEY) || "";
}

async function apiRequest(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const key = getAccessKey();

  if (!key) {
    throw new Error("未找到 Founder Access Key，请先登录 Founder 控制台。");
  }

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = (await response.json()) as ApiResult;

  if (!response.ok || !data.success) {
    throw new Error(
      data.message || data.code || `请求失败：HTTP ${response.status}`,
    );
  }

  return data;
}

function createItem(): ShoppingItem {
  return {
    id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    name: "",
    specification: "",
    quantity: 1,
    unit: "件",
    unitPriceFen: 0,
    note: "",
  };
}

export default function SpaceMakeoverDeliveryPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orderId = params.id;

  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [document, setDocument] = useState<DeliveryDocument>(
    () => emptyDocument(orderId),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showReport, setShowReport] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [orders, delivery] = await Promise.all([
        apiRequest(ORDER_API),
        apiRequest(
          `${ORDER_API}/${encodeURIComponent(orderId)}/delivery`,
        ),
      ]);

      const found = (orders.records || []).find(
        (item) => item.id === orderId,
      );

      if (!found || !delivery.document) {
        throw new Error("订单不存在或交付文档无法读取。");
      }

      setOrder(found);
      setDocument(delivery.document);
      setHasUnsavedChanges(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "读取交付工作台失败。",
      );
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const budgetTotalFen = useMemo(
    () =>
      document.shoppingItems.reduce(
        (sum, item) =>
          sum + Math.round(item.quantity * item.unitPriceFen),
        0,
      ),
    [document.shoppingItems],
  );

  function update<K extends keyof DeliveryDocument>(
    key: K,
    value: DeliveryDocument[K],
  ) {
    setHasUnsavedChanges(true);

    setDocument((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function updateItem(index: number, patch: Partial<ShoppingItem>) {
    setHasUnsavedChanges(true);

    setDocument((current) => ({
      ...current,
      shoppingItems: current.shoppingItems.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...patch } : item,
      ),
    }));
  }

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");

    try {
      const result = await apiRequest(
        `${ORDER_API}/${encodeURIComponent(orderId)}/delivery`,
        "PUT",
        {
          expectedRevision: document.revision,
          document,
        },
      );

      if (!result.document) {
        throw new Error("保存响应缺少交付文档。");
      }

      setDocument(result.document);
      setHasUnsavedChanges(false);

      setNotice(
        `保存成功。文档版本 ${result.document.version}，修订号 ${result.document.revision}。`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "保存失败。";

      setError(message);

      if (
        message.includes("Reload it before saving") ||
        message.includes("REVISION_CONFLICT")
      ) {
        setNotice("检测到其他编辑操作，请重新加载最新版本后再继续。");
      }
    } finally {
      setSaving(false);
    }
  }

  const report = useMemo(() => {
    const lines = [
      "# 空间改造交付报告",
      "",
      `客户：${order?.customerName || ""}`,
      `城市：${order?.city || ""}`,
      `改造空间：${order?.spaceType || ""}`,
      `尺寸：${order?.dimensions || "未提供"}`,
      `客户预算：${order?.budget || "未提供"}`,
      `方案版本：${document.version}`,
      `文档修订号：${document.revision}`,
      "",
      "## 一、原空间问题诊断",
      document.problemSummary || "待填写",
      "",
      "## 二、空间布局方案",
      document.layoutPlan || "待填写",
      "",
      "## 三、设计说明",
      document.designNotes || "待填写",
      "",
      "## 四、家具采购清单",
      "| 项目 | 规格 | 数量 | 单价 | 小计 | 备注 |",
      "|---|---|---:|---:|---:|---|",
      ...document.shoppingItems.map(
        (item) =>
          `| ${item.name || "-"} | ${item.specification || "-"} | ${item.quantity} ${item.unit} | ${money(item.unitPriceFen)} | ${money(Math.round(item.quantity * item.unitPriceFen))} | ${item.note || "-"} |`,
      ),
      "",
      `采购清单合计：${money(budgetTotalFen)}`,
      "",
      "## 五、预算说明",
      document.budgetNotes || "待填写",
      "",
      "## 六、客户交付说明",
      document.customerHandover || "待填写",
      "",
      "## 七、效果图与参考资料",
      ...(document.imageReferences.length
        ? document.imageReferences.map(
            (item, index) => `${index + 1}. ${item}`,
          )
        : ["暂无效果图引用"]),
      "",
      "安全说明：本报告为非施工图性质的空间优化建议。涉及承重结构、燃气、电气、防水等专业安全事项，须由具备相应资质的专业人员现场核查。",
    ];

    return lines.join("\n");
  }, [order, document, budgetTotalFen]);

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report);
      setNotice("交付报告已复制。");
    } catch {
      setError("复制失败，请检查浏览器剪贴板权限。");
    }
  }

  const card: CSSProperties = {
    border: "1px solid var(--border, #e5e7eb)",
    borderRadius: 14,
    padding: 16,
    background: "var(--background, #fff)",
    marginBottom: 14,
  };

  const input: CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    border: "1px solid var(--border, #d1d5db)",
    borderRadius: 8,
    padding: "10px 11px",
    minHeight: 42,
    color: "var(--foreground, #111827)",
    background: "var(--background, #fff)",
    fontSize: 14,
  };

  const label: CSSProperties = {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    marginBottom: 6,
  };

  const button: CSSProperties = {
    minHeight: 40,
    borderRadius: 9,
    border: "1px solid var(--border, #d1d5db)",
    padding: "8px 14px",
    fontWeight: 600,
    background: "var(--background, #fff)",
    color: "var(--foreground, #111827)",
  };

  const primary: CSSProperties = {
    ...button,
    background: "#111827",
    color: "#fff",
    borderColor: "#111827",
  };

  function textField(
    title: string,
    value: string,
    onChange: (value: string) => void,
  ) {
    return (
      <label style={{ display: "block", marginBottom: 12 }}>
        <span style={label}>{title}</span>
        <textarea
          rows={4}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          style={{ ...input, minHeight: 100, resize: "vertical" }}
        />
      </label>
    );
  }

  if (loading) {
    return (
      <main style={{ maxWidth: 980, margin: "0 auto", padding: 20 }}>
        正在读取交付工作台...
      </main>
    );
  }

  if (!order) {
    return (
      <main style={{ maxWidth: 980, margin: "0 auto", padding: 20 }}>
        <p style={{ color: "#b91c1c" }}>{error || "订单不存在。"}</p>
        <button
          type="button"
          onClick={() => router.push("/founder/space-makeover")}
        >
          返回订单管理
        </button>
      </main>
    );
  }

  return (
    <main
      style={{
        maxWidth: 980,
        margin: "0 auto",
        padding: "22px 14px 48px",
      }}
    >
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <div>
          <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 5px" }}>
            AIOS SPACE MAKEOVER / DELIVERY WORKBENCH
          </p>
          <h1 style={{ fontSize: 23, margin: 0 }}>交付工作台</h1>
          <p style={{ color: "#64748b", fontSize: 13 }}>
            {order.customerName} · {order.city} · {order.spaceType} · 报价{" "}
            {money(order.quotedAmountFen)}
          </p>
        </div>

        <button
          type="button"
          style={button}
          onClick={() => router.push("/founder/space-makeover")}
        >
          返回订单
        </button>
      </header>

      {error ? (
        <div role="alert" style={{ ...card, color: "#b91c1c" }}>
          {error}
        </div>
      ) : null}

      {notice ? (
        <div role="status" style={{ ...card, color: "#166534" }}>
          {notice}
        </div>
      ) : null}

      <section style={card}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>客户需求快照</h2>
        <p>改造目标：{order.goals || "未填写"}</p>
        <p>空间尺寸：{order.dimensions || "未填写"}</p>
        <p>预算范围：{order.budget || "未填写"}</p>
        <p>风格偏好：{order.style || "未填写"}</p>
      </section>

      <section style={card}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>
          01 · 空间问题诊断
        </h2>
        {textField(
          "现状问题、现场限制与优先级",
          document.problemSummary,
          (value) => update("problemSummary", value),
        )}
      </section>

      <section style={card}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>
          02 · 空间设计方案
        </h2>
        {textField(
          "布局规划与家具摆放",
          document.layoutPlan,
          (value) => update("layoutPlan", value),
        )}
        {textField(
          "动线、收纳、照明、色彩与材料说明",
          document.designNotes,
          (value) => update("designNotes", value),
        )}
        {textField(
          "效果图或参考资料说明（每行一条；当前只保存文字引用）",
          document.imageReferences.join("\n"),
          (value) =>
            update(
              "imageReferences",
              value.split("\n").map((line) => line.trim()).filter(Boolean),
            ),
        )}
      </section>

      <SpaceMakeoverImageAssets
        orderId={orderId}
        onDocumentChange={(saved) => {
          setDocument((current) => ({
            ...current,
            imageReferences: saved.imageReferences,
            revision: saved.revision,
            version: saved.version,
          }));
          setHasUnsavedChanges(false);
        }}
      />

      <SpaceMakeoverDeliveryVersions
        orderId={orderId}
        document={document}
        canArchive={!hasUnsavedChanges && !saving}
      />

      <section style={card}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 10,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <h2 style={{ fontSize: 17, margin: 0 }}>
            03 · 家具采购清单与预算
          </h2>
          <button
            type="button"
            style={button}
            onClick={() =>
              update("shoppingItems", [
                ...document.shoppingItems,
                createItem(),
              ])
            }
          >
            添加项目
          </button>
        </div>

        {document.shoppingItems.map((item, index) => (
          <div
            key={item.id}
            style={{
              border: "1px solid var(--border, #e5e7eb)",
              borderRadius: 10,
              padding: 12,
              marginTop: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <strong>项目 {index + 1}</strong>
              <button
                type="button"
                style={button}
                onClick={() =>
                  update(
                    "shoppingItems",
                    document.shoppingItems.filter(
                      (_, itemIndex) => itemIndex !== index,
                    ),
                  )
                }
              >
                删除
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                gap: 10,
                marginTop: 10,
              }}
            >
              <label>
                <span style={label}>名称</span>
                <input
                  style={input}
                  value={item.name}
                  onChange={(event) =>
                    updateItem(index, { name: event.target.value })
                  }
                />
              </label>

              <label>
                <span style={label}>规格/尺寸</span>
                <input
                  style={input}
                  value={item.specification}
                  onChange={(event) =>
                    updateItem(index, {
                      specification: event.target.value,
                    })
                  }
                />
              </label>

              <label>
                <span style={label}>数量</span>
                <input
                  type="number"
                  min="0.01"
                  max="10000"
                  step="0.01"
                  style={input}
                  value={item.quantity}
                  onChange={(event) =>
                    updateItem(index, {
                      quantity: Number(event.target.value),
                    })
                  }
                />
              </label>

              <label>
                <span style={label}>单位</span>
                <input
                  style={input}
                  value={item.unit}
                  onChange={(event) =>
                    updateItem(index, { unit: event.target.value })
                  }
                />
              </label>

              <label>
                <span style={label}>单价（元）</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  style={input}
                  value={(item.unitPriceFen / 100).toFixed(2)}
                  onChange={(event) =>
                    updateItem(index, {
                      unitPriceFen: Math.max(
                        0,
                        Math.round(Number(event.target.value) * 100),
                      ),
                    })
                  }
                />
              </label>

              <div>
                <span style={label}>小计</span>
                <p style={{ fontWeight: 700 }}>
                  {money(Math.round(item.quantity * item.unitPriceFen))}
                </p>
              </div>
            </div>

            <label style={{ display: "block", marginTop: 10 }}>
              <span style={label}>备注</span>
              <input
                style={input}
                value={item.note}
                onChange={(event) =>
                  updateItem(index, { note: event.target.value })
                }
              />
            </label>
          </div>
        ))}

        <div
          style={{
            marginTop: 14,
            padding: 14,
            borderRadius: 10,
            background: "var(--surface, #f8fafc)",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <strong>采购清单合计</strong>
          <strong>{money(budgetTotalFen)}</strong>
        </div>

        {textField(
          "预算依据、人工/运输/其他费用与预留说明",
          document.budgetNotes,
          (value) => update("budgetNotes", value),
        )}
      </section>

      <section style={card}>
        <h2 style={{ fontSize: 17, marginTop: 0 }}>
          04 · 客户交付说明
        </h2>
        {textField(
          "交付内容、使用建议、执行顺序、待客户确认事项",
          document.customerHandover,
          (value) => update("customerHandover", value),
        )}
        <p style={{ color: "#64748b", fontSize: 12, lineHeight: 1.7 }}>
          不提供承重结构、燃气、电气、防水等专业设计或安全鉴定。涉及相关事项须由具备资质的专业人员现场核查。
        </p>
      </section>

      <section
        style={{
          ...card,
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <div>
          <strong>当前文档版本 {document.version}</strong>
          <p style={{ margin: "5px 0 0", fontSize: 12, color: "#64748b" }}>
            修订号 {document.revision} · 保存后刷新可恢复
            {hasUnsavedChanges ? " · 有未保存修改" : ""}
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            style={button}
            onClick={() => setShowReport((value) => !value)}
          >
            {showReport ? "收起报告预览" : "预览交付报告"}
          </button>
          <button
            type="button"
            style={primary}
            disabled={saving}
            onClick={() => void save()}
          >
            {saving ? "保存中..." : "保存交付方案"}
          </button>
        </div>
      </section>

      {showReport ? (
        <section style={card}>
          <h2 style={{ fontSize: 17, marginTop: 0 }}>
            交付报告预览
          </h2>
          <pre
            style={{
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              fontSize: 12,
              lineHeight: 1.7,
              fontFamily: "inherit",
            }}
          >
            {report}
          </pre>
          <button
            type="button"
            style={primary}
            onClick={() => void copyReport()}
          >
            复制完整交付报告
          </button>
          <p style={{ color: "#64748b", fontSize: 12 }}>
            报告根据当前内容即时生成。请先保存方案，再复制报告。正式历史报告请在上方的版本归档区域查看。
          </p>
        </section>
      ) : null}
    </main>
  );
}

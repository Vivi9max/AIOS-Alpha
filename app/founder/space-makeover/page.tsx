"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import type {
  CSSProperties,
  FormEvent,
} from "react";

import { SpaceMakeoverFounderQuotes } from "@/components/space-makeover/SpaceMakeoverFounderQuotes";
import SpaceMakeoverCommunicationAssistant from "@/components/space-makeover/SpaceMakeoverCommunicationAssistant";
import SpaceMakeoverDeliveryFollowupAgent from "@/components/space-makeover/SpaceMakeoverDeliveryFollowupAgent";

type SpaceMakeoverPackage =
  | "diagnostic"
  | "single-space"
  | "full-plan";

type SpaceMakeoverStage =
  | "new"
  | "quoted"
  | "awaiting-payment"
  | "in-progress"
  | "review"
  | "delivered"
  | "closed";

type SpaceMakeoverChannel =
  | "xiaohongshu"
  | "xianyu"
  | "douyin"
  | "wechat-channels"
  | "youtube"
  | "referral"
  | "other";

interface SpaceMakeoverRecord {
  id: string;
  customerName: string;
  contact: string;
  city: string;
  sourceChannel: SpaceMakeoverChannel;
  propertyType: string;
  spaceType: string;
  dimensions: string;
  budget: string;
  style: string;
  goals: string;
  customerNotes: string;
  packageType: SpaceMakeoverPackage;
  quotedAmountFen: number;
  paidAmountFen: number;
  paymentStatus: "unpaid" | "partial" | "paid";
  paymentNote: string;
  stage: SpaceMakeoverStage;
  deliveryNote: string;
  createdAt: number;
  updatedAt: number;
  paymentRecordedAt: number | null;
  deliveredAt: number | null;
}

interface SpaceMakeoverStats {
  totalRecords: number;
  activeRecords: number;
  deliveredRecords: number;
  quotedAmountFen: number;
  manuallyRecordedPaidAmountFen: number;
  paymentRecordsAreManuallyEntered: boolean;
}

interface StorageHealth {
  success: boolean;
  mode: string;
  durableStorageRequired: boolean;
  writable: boolean;
  error: string | null;
}

interface ApiResponse {
  success: boolean;
  code?: string;
  message?: string;
  health?: StorageHealth;
  records?: SpaceMakeoverRecord[];
  stats?: SpaceMakeoverStats | null;
  record?: SpaceMakeoverRecord;
}

interface CreateForm {
  customerName: string;
  contact: string;
  city: string;
  sourceChannel: SpaceMakeoverChannel;
  propertyType: string;
  spaceType: string;
  dimensions: string;
  budget: string;
  style: string;
  goals: string;
  customerNotes: string;
  packageType: SpaceMakeoverPackage;
}

interface EditForm {
  stage: SpaceMakeoverStage;
  quotedAmount: string;
  paidAmount: string;
  paymentNote: string;
  deliveryNote: string;
}

const API_PATH = "/api/founder/space-makeover";
const SESSION_KEY = "aios-founder-access-key";

const PACKAGE_LABELS: Record<SpaceMakeoverPackage, string> = {
  diagnostic: "空间诊断 · ¥29",
  "single-space": "单空间改造 · ¥99",
  "full-plan": "完整空间方案 · ¥199",
};

const STAGE_LABELS: Record<SpaceMakeoverStage, string> = {
  new: "新咨询",
  quoted: "已报价",
  "awaiting-payment": "待付款",
  "in-progress": "设计中",
  review: "待确认",
  delivered: "已交付",
  closed: "已关闭",
};

const CHANNEL_LABELS: Record<SpaceMakeoverChannel, string> = {
  xiaohongshu: "小红书",
  xianyu: "闲鱼",
  douyin: "抖音",
  "wechat-channels": "微信视频号",
  youtube: "YouTube",
  referral: "转介绍",
  other: "其他",
};

const INITIAL_FORM: CreateForm = {
  customerName: "",
  contact: "",
  city: "",
  sourceChannel: "xiaohongshu",
  propertyType: "住宅",
  spaceType: "",
  dimensions: "",
  budget: "",
  style: "",
  goals: "",
  customerNotes: "",
  packageType: "diagnostic",
};

function formatMoney(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getErrorMessage(
  data: ApiResponse,
  fallback: string,
): string {
  return data.message || data.code || fallback;
}

function getSessionKey(): string {
  if (typeof window === "undefined") {
    return "";
  }

  return window.sessionStorage.getItem(SESSION_KEY) || "";
}

async function apiRequest(
  method: "GET" | "POST",
  body?: Record<string, unknown>,
): Promise<ApiResponse> {
  const accessKey = getSessionKey();

  if (!accessKey) {
    throw new Error(
      "未找到 Founder Access Key。请先登录 Founder 控制台。",
    );
  }

  const response = await fetch(API_PATH, {
    method,
    headers: {
      Authorization: `Bearer ${accessKey}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = (await response.json()) as ApiResponse;

  if (!response.ok || !data.success) {
    throw new Error(
      getErrorMessage(data, `请求失败：HTTP ${response.status}`),
    );
  }

  return data;
}

export default function SpaceMakeoverPage() {
  const [records, setRecords] = useState<SpaceMakeoverRecord[]>([]);
  const [stats, setStats] = useState<SpaceMakeoverStats | null>(null);
  const [health, setHealth] = useState<StorageHealth | null>(null);

  const [form, setForm] = useState<CreateForm>(INITIAL_FORM);
  const [filter, setFilter] = useState<"all" | SpaceMakeoverStage>("all");
  const [selectedId, setSelectedId] = useState("");
  const [editForm, setEditForm] = useState<EditForm | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const data = await apiRequest("GET");

      setRecords(data.records || []);
      setStats(data.stats || null);
      setHealth(data.health || null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "读取客户数据失败。",
      );
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const filteredRecords = useMemo(() => {
    if (filter === "all") {
      return records;
    }

    return records.filter((record) => record.stage === filter);
  }, [records, filter]);

  const selectedRecord = useMemo(
    () => records.find((record) => record.id === selectedId) || null,
    [records, selectedId],
  );

  function updateForm<K extends keyof CreateForm>(
    key: K,
    value: CreateForm[K],
  ) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function updateEditForm<K extends keyof EditForm>(
    key: K,
    value: EditForm[K],
  ) {
    setEditForm((current) =>
      current
        ? {
            ...current,
            [key]: value,
          }
        : current,
    );
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!form.customerName.trim()) {
      setError("请填写客户称呼。");
      return;
    }

    if (!form.city.trim()) {
      setError("请填写客户所在城市。");
      return;
    }

    if (!form.spaceType.trim()) {
      setError("请填写需要改造的空间。");
      return;
    }

    if (!form.goals.trim()) {
      setError("请填写客户的改造目标。");
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const data = await apiRequest("POST", {
        mode: "create",
        input: form,
      });

      if (data.record) {
        setRecords((current) => [
          data.record!,
          ...current,
        ]);
      }

      setForm(INITIAL_FORM);
      setNotice("客户记录已保存到持久化存储。");

      await loadRecords();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "创建客户记录失败。",
      );
    } finally {
      setSaving(false);
    }
  }

  function openRecord(record: SpaceMakeoverRecord) {
    setSelectedId(record.id);
    setEditForm({
      stage: record.stage,
      quotedAmount: (record.quotedAmountFen / 100).toFixed(2),
      paidAmount: (record.paidAmountFen / 100).toFixed(2),
      paymentNote: record.paymentNote || "",
      deliveryNote: record.deliveryNote || "",
    });
  }

  async function handleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedRecord || !editForm) {
      return;
    }

    const quoted = Number(editForm.quotedAmount);
    const paid = Number(editForm.paidAmount);

    if (
      !Number.isFinite(quoted) ||
      !Number.isFinite(paid) ||
      quoted < 0 ||
      paid < 0
    ) {
      setError("报价和收款金额必须是有效的非负数字。");
      return;
    }

    if (paid > quoted) {
      setError("已登记收款金额不能超过当前报价。");
      return;
    }

    const previousPaid = selectedRecord.paidAmountFen;
    const nextPaid = Math.round(paid * 100);
    const paymentChanged = nextPaid !== previousPaid;

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const updates: Record<string, unknown> = {
        stage: editForm.stage,
        quotedAmountFen: Math.round(quoted * 100),
        paymentNote: editForm.paymentNote,
        deliveryNote: editForm.deliveryNote,
      };

      if (paymentChanged) {
        updates.paidAmountFen = nextPaid;
      }

      await apiRequest("POST", {
        mode: "update",
        id: selectedRecord.id,
        updates,
      });

      setNotice(
        paymentChanged
          ? "收款信息已提交核实，订单数据已更新。"
          : "订单信息已更新。",
      );

      await loadRecords();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "更新订单失败。",
      );
    } finally {
      setSaving(false);
    }
  }

  async function copyRecordSummary() {
    if (!selectedRecord) {
      return;
    }

    const summary = [
      `客户：${selectedRecord.customerName}`,
      `城市：${selectedRecord.city}`,
      `联系方式：${selectedRecord.contact || "未填写"}`,
      `来源：${CHANNEL_LABELS[selectedRecord.sourceChannel]}`,
      `房屋类型：${selectedRecord.propertyType || "未填写"}`,
      `改造空间：${selectedRecord.spaceType}`,
      `尺寸：${selectedRecord.dimensions || "未填写"}`,
      `预算：${selectedRecord.budget || "未填写"}`,
      `风格：${selectedRecord.style || "未填写"}`,
      `改造目标：${selectedRecord.goals}`,
      `套餐：${PACKAGE_LABELS[selectedRecord.packageType]}`,
      `当前报价：${formatMoney(selectedRecord.quotedAmountFen)}`,
      `已登记收款：${formatMoney(selectedRecord.paidAmountFen)}`,
      `项目阶段：${STAGE_LABELS[selectedRecord.stage]}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(summary);
      setNotice("客户摘要已复制。");
    } catch {
      setError("复制失败，请检查浏览器剪贴板权限。");
    }
  }

  const cardStyle: CSSProperties = {
    background: "var(--background, #ffffff)",
    border: "1px solid var(--border, #e5e7eb)",
    borderRadius: 14,
    padding: 16,
  };

  const inputStyle: CSSProperties = {
    width: "100%",
    minHeight: 42,
    border: "1px solid var(--border, #d1d5db)",
    borderRadius: 9,
    padding: "9px 11px",
    fontSize: 14,
    background: "var(--background, #ffffff)",
    color: "var(--foreground, #111827)",
    boxSizing: "border-box",
  };

  const labelStyle: CSSProperties = {
    display: "block",
    fontSize: 13,
    fontWeight: 600,
    marginBottom: 6,
  };

  const buttonStyle: CSSProperties = {
    minHeight: 40,
    borderRadius: 9,
    border: "1px solid var(--border, #d1d5db)",
    padding: "8px 14px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    background: "var(--background, #ffffff)",
    color: "var(--foreground, #111827)",
  };

  const primaryButtonStyle: CSSProperties = {
    ...buttonStyle,
    background: "#111827",
    color: "#ffffff",
    borderColor: "#111827",
  };

  function field(
    label: string,
    value: string,
    onChange: (value: string) => void,
    placeholder = "",
    required = false,
    multiline = false,
  ) {
    return (
      <label style={{ display: "block" }}>
        <span style={labelStyle}>
          {label}
          {required ? " *" : ""}
        </span>

        {multiline ? (
          <textarea
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            required={required}
            rows={3}
            style={{
              ...inputStyle,
              minHeight: 82,
              resize: "vertical",
            }}
          />
        ) : (
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            required={required}
            style={inputStyle}
          />
        )}
      </label>
    );
  }

  return (
    <main
      style={{
        width: "100%",
        maxWidth: 1120,
        margin: "0 auto",
        padding: "24px 16px 56px",
        boxSizing: "border-box",
        color: "var(--foreground, #111827)",
      }}
    >
      <header style={{ marginBottom: 22 }}>
        <p
          style={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: 1,
            color: "#64748b",
            margin: "0 0 8px",
          }}
        >
          AIOS FOUNDER · COMMERCIAL OPERATIONS
        </p>

        <h1 style={{ fontSize: 26, margin: "0 0 8px" }}>
          Space Makeover
        </h1>

        <p
          style={{
            fontSize: 14,
            lineHeight: 1.7,
            color: "#64748b",
            margin: 0,
          }}
        >
          全国旧房局部改造与空间优化 · 客户、报价、订单与交付管理
        </p>

        <p style={{ margin: "12px 0 0" }}>
          <a
            href="/founder/space-makeover/operations"
            style={{ color: "inherit", fontWeight: 600 }}
          >
            进入订单经营与交付复盘 →
          </a>
        </p>
      </header>

      <section style={{ ...cardStyle, marginBottom: 18 }}>
        <h2 style={{ fontSize: 17, margin: "0 0 6px" }}>
          空间改造服务报价
        </h2>

        <p style={{ fontSize: 13, color: "#64748b", margin: "0 0 12px" }}>
          选择客户，即可创建报价、查看客户确认和报价历史。
        </p>

        <label>
          <span style={labelStyle}>选择报价客户</span>

          <select
            value={selectedId}
            onChange={(event) => {
              const record = records.find(
                (item) => item.id === event.target.value,
              );

              if (record) {
                openRecord(record);
              } else {
                setSelectedId("");
                setEditForm(null);
              }
            }}
            style={inputStyle}
            disabled={loading || records.length === 0}
          >
            <option value="">请选择一笔客户订单</option>

            {records.map((record) => (
              <option key={record.id} value={record.id}>
                {record.customerName} · {record.city} · {record.spaceType}
              </option>
            ))}
          </select>
        </label>

        {selectedRecord ? (
          <a
            href="#space-makeover-quote-workspace"
            style={{
              ...primaryButtonStyle,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textDecoration: "none",
              marginTop: 12,
              boxSizing: "border-box",
            }}
          >
            管理 {selectedRecord.customerName} 的报价 ↓
          </a>
        ) : (
          <p style={{ fontSize: 12, color: "#64748b", margin: "10px 0 0" }}>
            {records.length === 0
              ? "先创建客户记录，报价将自动关联订单。"
              : "选择客户订单后即可进入报价工作区。"}
          </p>
        )}
      </section>

      {error ? (
        <div
          role="alert"
          style={{
            ...cardStyle,
            marginBottom: 14,
            borderColor: "#ef4444",
            color: "#b91c1c",
            background: "#fef2f2",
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
            borderColor: "#86b89a",
            color: "#166534",
          }}
        >
          {notice}
        </div>
      ) : null}

      <section style={{ ...cardStyle, marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>
              数据存储状态
            </h2>

            <p style={{ fontSize: 13, color: "#64748b", margin: 0 }}>
              客户和订单数据必须写入 Redis 持久化存储。
            </p>
          </div>

          <button
            type="button"
            style={buttonStyle}
            onClick={() => void loadRecords()}
            disabled={loading}
          >
            {loading ? "刷新中..." : "刷新数据"}
          </button>
        </div>

        <div style={{ marginTop: 12, fontSize: 13 }}>
          {health ? (
            <>
              <p style={{ margin: "5px 0" }}>
                存储模式：<strong>{health.mode}</strong>
              </p>

              <p style={{ margin: "5px 0" }}>
                持久化状态：
                <strong>{health.success ? "可用" : "不可用"}</strong>
              </p>

              <p style={{ margin: "5px 0" }}>
                写入权限：
                <strong>{health.writable ? "允许" : "已停止"}</strong>
              </p>

              {health.error ? (
                <p style={{ color: "#b91c1c", margin: "5px 0" }}>
                  {health.error}
                </p>
              ) : null}
            </>
          ) : (
            <p style={{ color: "#64748b", margin: 0 }}>
              {loading ? "正在检查存储..." : "尚未取得存储状态。"}
            </p>
          )}
        </div>

        {!health?.writable ? (
          <p
            style={{
              fontSize: 12,
              color: "#b45309",
              lineHeight: 1.6,
              margin: "12px 0 0",
            }}
          >
            Redis 未通过检查时，系统不会接受正式客户和订单数据。
            不会将内存模式当作可靠持久化存储。
          </p>
        ) : null}
      </section>

      <section style={{ marginBottom: 18 }}>
        <h2 style={{ fontSize: 18, margin: "0 0 12px" }}>
          经营概览
        </h2>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
            gap: 10,
          }}
        >
          {[
            {
              label: "客户记录",
              value: stats?.totalRecords ?? 0,
            },
            {
              label: "进行中",
              value: stats?.activeRecords ?? 0,
            },
            {
              label: "已交付",
              value: stats?.deliveredRecords ?? 0,
            },
            {
              label: "报价总额",
              value: formatMoney(stats?.quotedAmountFen ?? 0),
            },
            {
              label: "人工登记收款",
              value: formatMoney(
                stats?.manuallyRecordedPaidAmountFen ?? 0,
              ),
            },
          ].map((item) => (
            <div key={item.label} style={cardStyle}>
              <p
                style={{
                  fontSize: 12,
                  color: "#64748b",
                  margin: "0 0 8px",
                }}
              >
                {item.label}
              </p>

              <strong style={{ fontSize: 21 }}>
                {item.value}
              </strong>
            </div>
          ))}
        </div>

        <p
          style={{
            fontSize: 12,
            color: "#64748b",
            margin: "10px 0 0",
          }}
        >
          收款统计为人工登记金额，不代表支付平台已验证到账。
        </p>
      </section>

      <section style={{ ...cardStyle, marginBottom: 18 }}>
        <h2 style={{ fontSize: 18, margin: "0 0 14px" }}>
          新建客户记录
        </h2>

        <form onSubmit={handleCreate}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 12,
            }}
          >
            {field(
              "客户称呼",
              form.customerName,
              (value) => updateForm("customerName", value),
              "例如：张女士",
              true,
            )}

            {field(
              "联系方式",
              form.contact,
              (value) => updateForm("contact", value),
              "微信 / 手机号（可选）",
            )}

            {field(
              "所在城市",
              form.city,
              (value) => updateForm("city", value),
              "例如：深圳、杭州、成都",
              true,
            )}

            <label>
              <span style={labelStyle}>获客渠道</span>

              <select
                value={form.sourceChannel}
                onChange={(event) =>
                  updateForm(
                    "sourceChannel",
                    event.target.value as SpaceMakeoverChannel,
                  )
                }
                style={inputStyle}
              >
                {Object.entries(CHANNEL_LABELS).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>

            {field(
              "房屋类型",
              form.propertyType,
              (value) => updateForm("propertyType", value),
              "住宅 / 出租房 / 公寓",
            )}

            {field(
              "改造空间",
              form.spaceType,
              (value) => updateForm("spaceType", value),
              "例如：卧室、厨房、客餐厅",
              true,
            )}

            {field(
              "空间尺寸",
              form.dimensions,
              (value) => updateForm("dimensions", value),
              "例如：卧室约 8㎡",
            )}

            {field(
              "预算范围",
              form.budget,
              (value) => updateForm("budget", value),
              "例如：2000-5000 元",
            )}

            {field(
              "偏好风格",
              form.style,
              (value) => updateForm("style", value),
              "例如：原木、简约、现代",
            )}

            <label>
              <span style={labelStyle}>服务套餐</span>

              <select
                value={form.packageType}
                onChange={(event) =>
                  updateForm(
                    "packageType",
                    event.target.value as SpaceMakeoverPackage,
                  )
                }
                style={inputStyle}
              >
                {Object.entries(PACKAGE_LABELS).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>

          <div style={{ marginTop: 12 }}>
            {field(
              "改造目标",
              form.goals,
              (value) => updateForm("goals", value),
              "描述客户希望解决的问题和改造目标",
              true,
              true,
            )}
          </div>

          <div style={{ marginTop: 12 }}>
            {field(
              "客户补充说明",
              form.customerNotes,
              (value) => updateForm("customerNotes", value),
              "其他需求、现场限制或沟通记录",
              false,
              true,
            )}
          </div>

          <div style={{ marginTop: 14 }}>
            <button
              type="submit"
              style={primaryButtonStyle}
              disabled={saving || !health?.writable}
            >
              {saving ? "保存中..." : "创建客户记录"}
            </button>
          </div>

          {!health?.writable ? (
            <p style={{ fontSize: 12, color: "#b45309" }}>
              存储尚未就绪，暂时不能创建正式客户记录。
            </p>
          ) : null}
        </form>
      </section>

      <section style={{ marginBottom: 18 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 12,
          }}
        >
          <h2 style={{ fontSize: 18, margin: 0 }}>
            客户与订单
          </h2>

          <select
            value={filter}
            onChange={(event) =>
              setFilter(
                event.target.value as "all" | SpaceMakeoverStage,
              )
            }
            style={{
              ...inputStyle,
              width: "auto",
              minWidth: 130,
            }}
          >
            <option value="all">全部阶段</option>

            {Object.entries(STAGE_LABELS).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </select>
        </div>

        {loading ? (
          <div style={cardStyle}>正在读取客户记录...</div>
        ) : filteredRecords.length === 0 ? (
          <div
            style={{
              ...cardStyle,
              color: "#64748b",
              fontSize: 14,
            }}
          >
            暂无符合条件的客户记录。
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {filteredRecords.map((record) => (
              <button
                key={record.id}
                type="button"
                onClick={() => openRecord(record)}
                style={{
                  ...cardStyle,
                  width: "100%",
                  textAlign: "left",
                  cursor: "pointer",
                  color: "inherit",
                  borderColor:
                    selectedId === record.id
                      ? "#64748b"
                      : "var(--border, #e5e7eb)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <strong style={{ fontSize: 15 }}>
                    {record.customerName}
                  </strong>

                  <span style={{ fontSize: 12, color: "#64748b" }}>
                    {STAGE_LABELS[record.stage]}
                  </span>
                </div>

                <p
                  style={{
                    fontSize: 13,
                    color: "#64748b",
                    margin: "8px 0",
                  }}
                >
                  {record.city} · {record.spaceType} ·{" "}
                  {PACKAGE_LABELS[record.packageType]}
                </p>

                <div
                  style={{
                    display: "flex",
                    gap: 16,
                    flexWrap: "wrap",
                    fontSize: 13,
                  }}
                >
                  <span>
                    报价：{formatMoney(record.quotedAmountFen)}
                  </span>

                  <span>
                    已登记：{formatMoney(record.paidAmountFen)}
                  </span>

                  <span>
                    {CHANNEL_LABELS[record.sourceChannel]}
                  </span>
                </div>

                <p
                  style={{
                    fontSize: 11,
                    color: "#94a3b8",
                    margin: "8px 0 0",
                  }}
                >
                  更新于：{formatDate(record.updatedAt)}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>

      {selectedRecord && editForm ? (
        <section style={cardStyle}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              alignItems: "center",
              marginBottom: 14,
              flexWrap: "wrap",
            }}
          >
            <h2 style={{ fontSize: 18, margin: 0 }}>
              订单管理 · {selectedRecord.customerName}
            </h2>

            <a
              href={`/founder/space-makeover/${encodeURIComponent(selectedRecord.id)}/delivery`}
              style={{
                ...buttonStyle,
                display: "inline-flex",
                alignItems: "center",
                textDecoration: "none",
              }}
            >
              打开交付工作台
            </a>

            <button
              type="button"
              style={buttonStyle}
              onClick={() => {
                setSelectedId("");
                setEditForm(null);
              }}
            >
              关闭
            </button>
          </div>

          <div
            style={{
              background: "var(--surface, #f8fafc)",
              borderRadius: 10,
              padding: 12,
              marginBottom: 14,
              fontSize: 13,
              lineHeight: 1.8,
            }}
          >
            <p style={{ margin: 0 }}>
              <strong>空间需求：</strong>
              {selectedRecord.spaceType}
            </p>

            <p style={{ margin: 0 }}>
              <strong>改造目标：</strong>
              {selectedRecord.goals}
            </p>

            <p style={{ margin: 0 }}>
              <strong>客户备注：</strong>
              {selectedRecord.customerNotes || "无"}
            </p>

            <p style={{ margin: 0 }}>
              <strong>创建时间：</strong>
              {formatDate(selectedRecord.createdAt)}
            </p>
          </div>

          <form onSubmit={handleUpdate}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: 12,
              }}
            >
              <label>
                <span style={labelStyle}>项目阶段</span>

                <select
                  value={editForm.stage}
                  onChange={(event) =>
                    updateEditForm(
                      "stage",
                      event.target.value as SpaceMakeoverStage,
                    )
                  }
                  style={inputStyle}
                >
                  {Object.entries(STAGE_LABELS).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </label>

              {field(
                "当前报价（元）",
                editForm.quotedAmount,
                (value) => updateEditForm("quotedAmount", value),
                "例如：99.00",
              )}

              {field(
                "已登记收款（元）",
                editForm.paidAmount,
                (value) => updateEditForm("paidAmount", value),
                "例如：99.00",
              )}
            </div>

            <div style={{ marginTop: 12 }}>
              {field(
                "收款备注",
                editForm.paymentNote,
                (value) => updateEditForm("paymentNote", value),
                "人工核对记录、收款方式等",
                false,
                true,
              )}
            </div>

            <div style={{ marginTop: 12 }}>
              {field(
                "交付备注",
                editForm.deliveryNote,
                (value) => updateEditForm("deliveryNote", value),
                "方案版本、效果图、采购清单、客户反馈等",
                false,
                true,
              )}
            </div>

            <div
              style={{
                display: "flex",
                gap: 10,
                flexWrap: "wrap",
                marginTop: 14,
              }}
            >
              <button
                type="submit"
                style={primaryButtonStyle}
                disabled={saving || !health?.writable}
              >
                {saving ? "保存中..." : "保存订单更新"}
              </button>

              <button
                type="button"
                style={buttonStyle}
                onClick={() => void copyRecordSummary()}
              >
                复制客户摘要
              </button>
            </div>
          </form>

          <section
            id="space-makeover-quote-workspace"
            style={{ marginTop: 18, scrollMarginTop: 20 }}
          >
            <SpaceMakeoverFounderQuotes
              orderId={selectedRecord.id}
              initialPackage={selectedRecord.packageType}
              initialAmountFen={selectedRecord.quotedAmountFen}
            />
          </section>

          <SpaceMakeoverCommunicationAssistant
            customerName={selectedRecord.customerName}
            city={selectedRecord.city}
            spaceType={selectedRecord.spaceType}
            goals={selectedRecord.goals}
            quotedAmountFen={selectedRecord.quotedAmountFen}
            stage={selectedRecord.stage}
          />

          <SpaceMakeoverDeliveryFollowupAgent
            orderId={selectedRecord.id}
          />

          <p
            style={{
              fontSize: 12,
              lineHeight: 1.7,
              color: "#64748b",
              margin: "14px 0 0",
            }}
          >
            收款金额仅为人工登记，不代表支付平台验证。
            请在实际核对到账后再更新收款记录。
          </p>
        </section>
      ) : null}

      <footer
        style={{
          marginTop: 24,
          paddingTop: 16,
          borderTop: "1px solid var(--border, #e5e7eb)",
          fontSize: 12,
          lineHeight: 1.8,
          color: "#64748b",
        }}
      >
        <p style={{ margin: "0 0 6px" }}>
          AIOS Space Makeover · Founder Operations
        </p>

        <p style={{ margin: 0 }}>
          本系统用于空间优化咨询、方案报价和交付记录管理。
          不提供建筑结构、承重墙、燃气、电气、防水等专业安全鉴定。
          涉及相关事项必须由具备相应资质的专业人员现场核查。
        </p>

        <p style={{ margin: "6px 0 0" }}>
          当前版本不包含自动联系客户或在线支付功能。
          客户跟进建议由 Agent 生成，发送前必须由 Founder 确认。
        </p>
      </footer>
    </main>
  );
}

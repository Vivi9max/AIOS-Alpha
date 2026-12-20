"use client";

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import SpaceMakeoverDeliveryAccess from "@/components/space-makeover/SpaceMakeoverDeliveryAccess";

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
  revision: number;
  problemSummary: string;
  layoutPlan: string;
  designNotes: string;
  imageReferences: string[];
  shoppingItems: ShoppingItem[];
  budgetNotes: string;
  customerHandover: string;
}

interface ArchivedVersion {
  id: string;
  versionNumber: number;
  sourceDocumentRevision: number;
  createdAt: number;
  order: {
    customerName: string;
    city: string;
    spaceType: string;
    dimensions: string;
    budget: string;
    style: string;
    goals: string;
    quotedAmountFen: number;
  };
  document: DeliveryDocument;
  images: {
    id: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: number;
  }[];
}

interface Props {
  orderId: string;
  document: DeliveryDocument;
  canArchive: boolean;
}

interface ApiResult {
  success: boolean;
  code?: string;
  revision?: number;
  versions?: ArchivedVersion[];
  version?: ArchivedVersion;
}

const SESSION_KEY = "aios-founder-access-key";

function money(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`;
}

function dateTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return "时间未知";
  }

  return new Date(timestamp).toLocaleString("zh-CN", {
    hour12: false,
  });
}

async function request(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const key =
    typeof window === "undefined"
      ? ""
      : window.sessionStorage.getItem(SESSION_KEY) || "";

  if (!key) {
    throw new Error("未找到 Founder Access Key，请重新登录。");
  }

  let response: Response;

  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("版本归档接口网络请求失败。");
  }

  const data = (await response.json().catch(() => null)) as
    | ApiResult
    | null;

  if (!response.ok || !data?.success) {
    throw new Error(
      data?.code || `版本归档请求失败：HTTP ${response.status}`,
    );
  }

  return data;
}

export default function SpaceMakeoverDeliveryVersions({
  orderId,
  document,
  canArchive,
}: Props) {
  const endpoint =
    `/api/founder/space-makeover/${encodeURIComponent(orderId)}/versions`;

  const [versions, setVersions] = useState<ArchivedVersion[]>([]);
  const [archiveRevision, setArchiveRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await request(endpoint);
      setVersions(result.versions || []);
      setArchiveRevision(result.revision || 0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "读取历史版本失败。",
      );
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  async function archive() {
    if (!canArchive || document.revision < 1 || archiving) return;

    if (
      !window.confirm(
        "确认将当前已保存的交付方案归档为正式版本？归档后不可修改或删除。",
      )
    ) {
      return;
    }

    setArchiving(true);
    setError("");
    setNotice("");

    try {
      const result = await request(endpoint, "POST", {
        expectedArchiveRevision: archiveRevision,
        expectedDocumentRevision: document.revision,
      });

      if (!result.version) {
        throw new Error("归档响应缺少版本快照。");
      }

      setVersions((current) => [
        ...current,
        result.version as ArchivedVersion,
      ]);

      setArchiveRevision(result.version.versionNumber);
      setSelected(result.version.id);
      setNotice(
        `正式交付版本 V${result.version.versionNumber} 已归档。`,
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "正式归档失败。";

      setError(message);

      if (
        message.includes("ALREADY_ARCHIVED") ||
        message.includes("REVISION_CONFLICT")
      ) {
        void load();
      }
    } finally {
      setArchiving(false);
    }
  }

  function reportFor(version: ArchivedVersion): string {
    const doc = version.document;

    return [
      "# 空间改造正式交付报告",
      "",
      `交付版本：V${version.versionNumber}`,
      `归档时间：${dateTime(version.createdAt)}`,
      `客户：${version.order.customerName}`,
      `城市：${version.order.city}`,
      `改造空间：${version.order.spaceType}`,
      `空间尺寸：${version.order.dimensions || "未提供"}`,
      `客户预算：${version.order.budget || "未提供"}`,
      `报价：${money(version.order.quotedAmountFen)}`,
      `来源文档修订号：${version.sourceDocumentRevision}`,
      "",
      "## 一、空间问题诊断",
      doc.problemSummary || "未填写",
      "",
      "## 二、空间布局方案",
      doc.layoutPlan || "未填写",
      "",
      "## 三、设计说明",
      doc.designNotes || "未填写",
      "",
      "## 四、家具采购清单",
      "| 项目 | 规格 | 数量 | 单价 | 小计 | 备注 |",
      "|---|---|---:|---:|---:|---|",
      ...doc.shoppingItems.map(
        (item) =>
          `| ${item.name || "-"} | ${item.specification || "-"} | ${item.quantity} ${item.unit} | ${money(item.unitPriceFen)} | ${money(Math.round(item.quantity * item.unitPriceFen))} | ${item.note || "-"} |`,
      ),
      "",
      "## 五、预算说明",
      doc.budgetNotes || "未填写",
      "",
      "## 六、客户交付说明",
      doc.customerHandover || "未填写",
      "",
      "## 七、已归档图片资产",
      ...(version.images.length
        ? version.images.map(
            (image, index) =>
              `${index + 1}. ${image.id} · ${image.mimeType} · ${(image.sizeBytes / 1024).toFixed(1)} KB`,
          )
        : ["本版本未包含图片资产"]),
      "",
      "安全说明：本报告为非施工图性质的空间优化建议。涉及承重结构、燃气、电气、防水等专业安全事项，须由具备相应资质的专业人员现场核查。",
    ].join("\n");
  }

  async function copyReport(version: ArchivedVersion) {
    try {
      await navigator.clipboard.writeText(reportFor(version));
      setNotice(`正式交付版本 V${version.versionNumber} 的报告已复制。`);
    } catch {
      setError("复制失败，请检查浏览器剪贴板权限。");
    }
  }

  const card: CSSProperties = {
    border: "1px solid var(--border, #e5e7eb)",
    borderRadius: 12,
    padding: 14,
    marginTop: 12,
  };

  return (
    <section
      style={{
        border: "1px solid var(--border, #e5e7eb)",
        borderRadius: 14,
        padding: 16,
        marginBottom: 14,
      }}
    >
      <h2 style={{ fontSize: 17, marginTop: 0 }}>
        05 · 正式交付版本归档
      </h2>

      <p style={{ color: "#64748b", fontSize: 12 }}>
        独立保存交付快照；历史版本只读，不随当前草稿修改。
      </p>

      <button
        type="button"
        onClick={() => void load()}
        disabled={loading}
      >
        {loading ? "读取中..." : "刷新历史版本"}
      </button>

      {error ? (
        <p role="alert" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      ) : null}

      {notice ? (
        <p role="status" style={{ color: "#166534" }}>
          {notice}
        </p>
      ) : null}

      <div style={card}>
        <strong>已归档 {versions.length} 个正式版本</strong>

        <p style={{ color: "#64748b", fontSize: 12 }}>
          当前文档修订号：{document.revision}
          {" · "}
          归档序号：{archiveRevision}
        </p>

        <button
          type="button"
          onClick={() => void archive()}
          disabled={
            !canArchive ||
            document.revision < 1 ||
            archiving
          }
        >
          {archiving ? "归档中..." : "归档正式交付版本"}
        </button>
      </div>

      {!canArchive ? (
        <p style={{ color: "#b45309", fontSize: 12 }}>
          当前有未保存修改。请先保存交付方案，再归档。
        </p>
      ) : null}

      {document.revision < 1 ? (
        <p style={{ color: "#b45309", fontSize: 12 }}>
          请先保存交付方案，产生有效修订号后再归档。
        </p>
      ) : null}

      {loading ? <p>正在读取历史版本...</p> : null}

      {!loading && versions.length === 0 ? (
        <p style={{ color: "#64748b", fontSize: 13 }}>
          暂无正式归档版本。
        </p>
      ) : null}

      {versions.map((version) => (
        <div key={version.id} style={card}>
          <strong>正式交付 V{version.versionNumber}</strong>

          <p style={{ color: "#64748b", fontSize: 12 }}>
            {dateTime(version.createdAt)}
            {" · "}
            文档修订号 {version.sourceDocumentRevision}
            {" · "}
            图片 {version.images.length} 张
          </p>

          <button
            type="button"
            onClick={() =>
              setSelected(
                selected === version.id ? null : version.id,
              )
            }
          >
            {selected === version.id ? "收起快照" : "查看历史快照"}
          </button>

          {selected === version.id ? (
            <div style={{ marginTop: 12 }}>
              <p>
                <strong>客户：</strong>
                {version.order.customerName} · {version.order.city}
              </p>

              <p>
                <strong>空间：</strong>
                {version.order.spaceType}
              </p>

              <p>
                <strong>问题诊断：</strong>
                {version.document.problemSummary || "未填写"}
              </p>

              <p>
                <strong>布局方案：</strong>
                {version.document.layoutPlan || "未填写"}
              </p>

              <p>
                <strong>设计说明：</strong>
                {version.document.designNotes || "未填写"}
              </p>

              <p>
                <strong>家具项目：</strong>
                {version.document.shoppingItems.length} 项
              </p>

              <p>
                <strong>图片资产：</strong>
                {version.images.length} 张
              </p>

              <p>
                <strong>客户交付说明：</strong>
                {version.document.customerHandover || "未填写"}
              </p>

              <button
                type="button"
                onClick={() => void copyReport(version)}
              >
                复制此历史版本报告
              </button>

              <div
                style={{
                  marginTop: 16,
                  paddingTop: 12,
                  borderTop: "1px solid var(--border, #e5e7eb)",
                }}
              >
                <SpaceMakeoverDeliveryAccess
                  orderId={orderId}
                  versionId={version.id}
                />
              </div>
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}

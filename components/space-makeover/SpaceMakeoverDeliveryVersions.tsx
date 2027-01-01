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

interface ArchivedImage {
  id: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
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
  images: ArchivedImage[];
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

interface ImagePreview {
  status: "loading" | "ready" | "error";
  url?: string;
  error?: string;
}

const SESSION_KEY = "aios-founder-access-key";
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const IMAGE_CONCURRENCY = 3;

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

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

function imageSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "大小未知";
  }

  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

function getFounderKey(): string {
  if (typeof window === "undefined") return "";

  return window.sessionStorage.getItem(SESSION_KEY) || "";
}

async function request(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const key = getFounderKey();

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

async function loadArchivedImage(
  orderId: string,
  image: ArchivedImage,
  signal: AbortSignal,
): Promise<string> {
  const key = getFounderKey();

  if (!key) {
    throw new Error("Founder 登录状态已失效。");
  }

  if (!/^[a-f0-9]{32}$/.test(image.id)) {
    throw new Error("图片资产 ID 无效。");
  }

  if (
    !Number.isSafeInteger(image.sizeBytes) ||
    image.sizeBytes <= 0 ||
    image.sizeBytes > MAX_IMAGE_BYTES
  ) {
    throw new Error("图片资产大小不符合安全限制。");
  }

  if (!ALLOWED_IMAGE_TYPES.has(image.mimeType)) {
    throw new Error("图片格式不受支持。");
  }

  const url =
    `/api/founder/space-makeover/` +
    `${encodeURIComponent(orderId)}/assets/` +
    encodeURIComponent(image.id);

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${key}`,
    },
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "Founder 身份验证失败，请重新登录。"
        : response.status === 404
          ? "历史图片资产不存在或无法读取。"
          : `图片读取失败：HTTP ${response.status}`,
    );
  }

  const blob = await response.blob();

  if (
    blob.size <= 0 ||
    blob.size > MAX_IMAGE_BYTES ||
    !ALLOWED_IMAGE_TYPES.has(blob.type)
  ) {
    throw new Error("图片内容校验失败。");
  }

  return URL.createObjectURL(blob);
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

  const [imagePreviews, setImagePreviews] = useState<
    Record<string, ImagePreview>
  >({});

  const [lightboxImageId, setLightboxImageId] = useState<string | null>(
    null,
  );

  const [imageReloadKey, setImageReloadKey] = useState(0);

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

  const selectedVersion =
    versions.find((version) => version.id === selected) || null;

  // Historical images must be loaded from the archived version's
  // own asset references, never from the current working document.
  useEffect(() => {
    if (!selectedVersion) {
      setImagePreviews({});
      setLightboxImageId(null);
      return;
    }

    const images = selectedVersion.images || [];
    const controller = new AbortController();
    const objectUrls: string[] = [];
    let disposed = false;
    let cursor = 0;

    setImagePreviews(
      Object.fromEntries(
        images.map((image) => [
          image.id,
          { status: "loading" as const },
        ]),
      ),
    );

    setLightboxImageId(null);

    async function worker() {
      while (!disposed) {
        const index = cursor++;

        if (index >= images.length) return;

        const image = images[index];

        try {
          const url = await loadArchivedImage(
            orderId,
            image,
            controller.signal,
          );

          if (disposed) {
            URL.revokeObjectURL(url);
            return;
          }

          objectUrls.push(url);

          setImagePreviews((current) => ({
            ...current,
            [image.id]: {
              status: "ready",
              url,
            },
          }));
        } catch (err) {
          if (disposed || controller.signal.aborted) return;

          setImagePreviews((current) => ({
            ...current,
            [image.id]: {
              status: "error",
              error:
                err instanceof Error
                  ? err.message
                  : "图片加载失败。",
            },
          }));
        }
      }
    }

    void Promise.all(
      Array.from(
        { length: Math.min(IMAGE_CONCURRENCY, images.length) },
        () => worker(),
      ),
    );

    return () => {
      disposed = true;
      controller.abort();

      objectUrls.forEach((url) => {
        URL.revokeObjectURL(url);
      });
    };
  }, [
    orderId,
    selectedVersion?.id,
    selectedVersion?.images,
    imageReloadKey,
  ]);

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
              `${index + 1}. ${image.id} · ${image.mimeType} · ${imageSize(image.sizeBytes)}`,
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

  const imageCard: CSSProperties = {
    border: "1px solid var(--border, #e5e7eb)",
    borderRadius: 10,
    overflow: "hidden",
    background: "var(--surface, #f8fafc)",
  };

  const activeImage = selectedVersion?.images.find(
    (image) => image.id === lightboxImageId,
  );

  const activePreview = activeImage
    ? imagePreviews[activeImage.id]
    : undefined;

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
            onClick={() => {
              setSelected(
                selected === version.id ? null : version.id,
              );
              setLightboxImageId(null);
            }}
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
                <strong>客户交付说明：</strong>
                {version.document.customerHandover || "未填写"}
              </p>

              <div
                style={{
                  marginTop: 16,
                  paddingTop: 14,
                  borderTop: "1px solid var(--border, #e5e7eb)",
                }}
              >
                <h3 style={{ fontSize: 15, marginTop: 0 }}>
                  历史交付图片
                </h3>

                <p style={{ color: "#64748b", fontSize: 12 }}>
                  以下图片来自本次正式归档时保存的资产快照，
                  不受当前订单图片增删影响。
                </p>

                {version.images.length === 0 ? (
                  <p style={{ color: "#64748b", fontSize: 13 }}>
                    此历史版本没有归档图片。
                  </p>
                ) : (
                  <>
                    <p style={{ fontSize: 12 }}>
                      已归档 {version.images.length} 张图片
                    </p>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fill, minmax(125px, 1fr))",
                        gap: 10,
                        marginTop: 12,
                      }}
                    >
                      {version.images.map((image, index) => {
                        const preview = imagePreviews[image.id];

                        return (
                          <div key={image.id} style={imageCard}>
                            <button
                              type="button"
                              onClick={() => {
                                if (preview?.status === "ready") {
                                  setLightboxImageId(image.id);
                                }
                              }}
                              disabled={preview?.status !== "ready"}
                              aria-label={`查看历史图片 ${index + 1}`}
                              style={{
                                display: "block",
                                width: "100%",
                                minHeight: 115,
                                padding: 0,
                                border: 0,
                                background: "#f1f5f9",
                                cursor:
                                  preview?.status === "ready"
                                    ? "zoom-in"
                                    : "default",
                              }}
                            >
                              {preview?.status === "ready" &&
                              preview.url ? (
                                <img
                                  src={preview.url}
                                  alt={`历史交付图片 ${index + 1}`}
                                  loading="lazy"
                                  style={{
                                    display: "block",
                                    width: "100%",
                                    height: 125,
                                    objectFit: "cover",
                                  }}
                                />
                              ) : preview?.status === "error" ? (
                                <span
                                  style={{
                                    display: "flex",
                                    minHeight: 115,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    padding: 8,
                                    color: "#b91c1c",
                                    fontSize: 12,
                                    textAlign: "center",
                                  }}
                                >
                                  图片加载失败
                                </span>
                              ) : (
                                <span
                                  style={{
                                    display: "flex",
                                    minHeight: 115,
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: "#64748b",
                                    fontSize: 12,
                                  }}
                                >
                                  正在加载图片...
                                </span>
                              )}
                            </button>

                            <div style={{ padding: 8 }}>
                              <p
                                style={{
                                  margin: 0,
                                  fontSize: 12,
                                  fontWeight: 600,
                                }}
                              >
                                图片 {index + 1}
                              </p>

                              <p
                                style={{
                                  margin: "4px 0",
                                  fontSize: 11,
                                  color: "#64748b",
                                }}
                              >
                                {image.mimeType}
                              </p>

                              <p
                                style={{
                                  margin: "4px 0",
                                  fontSize: 11,
                                  color: "#64748b",
                                }}
                              >
                                {imageSize(image.sizeBytes)}
                              </p>

                              {preview?.status === "error" ? (
                                <p
                                  role="status"
                                  style={{
                                    margin: "5px 0 0",
                                    color: "#b91c1c",
                                    fontSize: 11,
                                  }}
                                >
                                  {preview.error}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {Object.values(imagePreviews).some(
                      (item) => item.status === "error",
                    ) ? (
                      <button
                        type="button"
                        style={{ marginTop: 12 }}
                        onClick={() =>
                          setImageReloadKey((value) => value + 1)
                        }
                      >
                        重新加载历史图片
                      </button>
                    ) : null}
                  </>
                )}
              </div>

              <button
                type="button"
                style={{ marginTop: 14 }}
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

      {activeImage && activePreview?.status === "ready" &&
      activePreview.url ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="历史交付图片预览"
          onClick={() => setLightboxImageId(null)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setLightboxImageId(null);
            }
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 10000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 18,
            background: "rgba(0,0,0,0.88)",
          }}
        >
          <button
            type="button"
            aria-label="关闭图片预览"
            onClick={() => setLightboxImageId(null)}
            style={{
              position: "absolute",
              top: 18,
              right: 18,
              zIndex: 2,
              padding: "8px 14px",
              color: "#fff",
              background: "rgba(255,255,255,0.15)",
              border: "1px solid rgba(255,255,255,0.35)",
              borderRadius: 8,
            }}
          >
            关闭 ✕
          </button>

          <img
            src={activePreview.url}
            alt="历史正式交付图片"
            onClick={(event) => event.stopPropagation()}
            style={{
              display: "block",
              maxWidth: "100%",
              maxHeight: "85vh",
              objectFit: "contain",
              borderRadius: 8,
            }}
          />
        </div>
      ) : null}
    </section>
  );
}

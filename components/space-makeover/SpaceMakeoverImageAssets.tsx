"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ImageAsset {
  id: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

interface ApiResult {
  success: boolean;
  code?: string;
  message?: string;
  assets?: ImageAsset[];
  upload?: {
    assetId: string;
    uploadUrl: string;
    headers: Record<string, string>;
  };
  document?: {
    imageReferences: string[];
    revision: number;
    version: number;
  };
  removed?: boolean;
}

interface Props {
  orderId: string;
  onDocumentChange?: (document: NonNullable<ApiResult["document"]>) => void;
}

const SESSION_KEY = "aios-founder-access-key";
const MAX_BYTES = 12 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

function getKey(): string {
  if (typeof window === "undefined") return "";
  return window.sessionStorage.getItem(SESSION_KEY) || "";
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : "未知错误";
}

async function api(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const key = getKey();

  if (!key) {
    throw new Error("FOUNDER_KEY_MISSING：请重新登录 Founder。");
  }

  let response: Response;

  try {
    response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch (error) {
    throw new Error(
      `NETWORK_FETCH_FAILED：${method} 图片资产接口请求失败。${describeError(error)}`,
    );
  }

  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    throw new Error(
      `INVALID_API_RESPONSE：HTTP ${response.status}`,
    );
  }

  let data: ApiResult;

  try {
    data = (await response.json()) as ApiResult;
  } catch {
    throw new Error(`INVALID_API_JSON：HTTP ${response.status}`);
  }

  if (!response.ok || !data.success) {
    throw new Error(
      `HTTP_${response.status}：${data.code || data.message || "UNKNOWN_API_ERROR"}`,
    );
  }

  return data;
}

export default function SpaceMakeoverImageAssets({
  orderId,
  onDocumentChange,
}: Props) {
  const endpoint =
    `/api/founder/space-makeover/${encodeURIComponent(orderId)}/assets`;

  const inputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);

  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [listLoaded, setListLoaded] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const clearPreviews = useCallback(() => {
    urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    urlsRef.current = [];
    setPreviews({});
    setPreviewErrors({});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setListLoaded(false);
    setError("");
    clearPreviews();

    try {
      const result = await api(endpoint);
      const next = result.assets || [];

      if (!mountedRef.current) return;

      setAssets(next);
      setListLoaded(true);

      if (next.length === 0) return;

      const key = getKey();

      const settled = await Promise.allSettled(
        next.map(async (asset) => {
          const response = await fetch(asset.url, {
            headers: {
              Authorization: `Bearer ${key}`,
            },
            cache: "no-store",
            credentials: "same-origin",
          });

          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }

          const blob = await response.blob();

          if (!blob.type.startsWith("image/")) {
            throw new Error("服务器返回的内容不是图片");
          }

          return {
            id: asset.id,
            url: URL.createObjectURL(blob),
          };
        }),
      );

      if (!mountedRef.current) {
        settled.forEach((item) => {
          if (item.status === "fulfilled") {
            URL.revokeObjectURL(item.value.url);
          }
        });
        return;
      }

      const nextPreviews: Record<string, string> = {};
      const nextErrors: Record<string, string> = {};

      settled.forEach((item, index) => {
        const asset = next[index];

        if (item.status === "fulfilled") {
          nextPreviews[item.value.id] = item.value.url;
          urlsRef.current.push(item.value.url);
        } else {
          nextErrors[asset.id] = describeError(item.reason);
        }
      });

      setPreviews(nextPreviews);
      setPreviewErrors(nextErrors);
    } catch (err) {
      if (!mountedRef.current) return;

      setError(describeError(err));
      setAssets([]);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [endpoint, clearPreviews]);

  useEffect(() => {
    mountedRef.current = true;
    void load();

    return () => {
      mountedRef.current = false;
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      urlsRef.current = [];
    };
  }, [load]);

  async function upload(file: File) {
    setError("");
    setNotice("");

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("仅支持 JPG、PNG、WebP 图片。");
      return;
    }

    if (file.size <= 0 || file.size > MAX_BYTES) {
      setError("图片大小必须大于 0 且不超过 12MB。");
      return;
    }

    setUploading(true);
    let assetId = "";

    try {
      const created = await api(endpoint, "POST", {
        action: "create",
        mimeType: file.type,
        sizeBytes: file.size,
      });

      if (!created.upload) {
        throw new Error("UPLOAD_AUTHORIZATION_MISSING");
      }

      assetId = created.upload.assetId;

      const put = await fetch(created.upload.uploadUrl, {
        method: "PUT",
        headers: created.upload.headers,
        body: file,
      });

      if (!put.ok) {
        throw new Error(`R2_UPLOAD_FAILED：HTTP ${put.status}`);
      }

      const completed = await api(endpoint, "POST", {
        action: "complete",
        assetId,
      });

      if (completed.document) {
        onDocumentChange?.(completed.document);
      }

      setNotice("图片已上传并绑定当前订单。正式交付仍需完成付款核实。");
      await load();
    } catch (err) {
      if (assetId) {
        try {
          await api(endpoint, "POST", {
            action: "cancel",
            assetId,
          });
        } catch {
          // Preserve the original upload error.
        }
      }

      setError(describeError(err));
    } finally {
      if (mountedRef.current) {
        setUploading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    }
  }

  async function removeAsset(asset: ImageAsset) {
    const confirmed = window.confirm(
      "确定从当前交付方案中移除这张图片吗？\n\n不会物理删除原图，也不会影响已经归档的历史交付版本。",
    );

    if (!confirmed) return;

    setError("");
    setNotice("");
    setRemovingId(asset.id);

    try {
      const result = await api(
        `${endpoint}/${encodeURIComponent(asset.id)}`,
        "DELETE",
      );

      if (result.document) {
        onDocumentChange?.(result.document);
      }

      setNotice("已从当前交付方案移除图片，原始图片和历史归档均保留。");
      await load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      if (mountedRef.current) {
        setRemovingId("");
      }
    }
  }

  const cardStyle: React.CSSProperties = {
    border: "1px solid var(--border, #e5e7eb)",
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    background: "var(--background, #fff)",
  };

  const buttonStyle: React.CSSProperties = {
    minHeight: 38,
    border: "1px solid var(--border, #d1d5db)",
    borderRadius: 8,
    padding: "7px 12px",
    background: "var(--background, #fff)",
    color: "var(--foreground, #111827)",
    fontWeight: 600,
  };

  const removeButtonStyle: React.CSSProperties = {
    ...buttonStyle,
    minHeight: 34,
    color: "#b91c1c",
    borderColor: "#fecaca",
    fontSize: 12,
  };

  return (
    <section style={cardStyle}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 12,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ fontSize: 17, margin: 0 }}>
          03 · 真实效果图与图片资产
        </h2>

        <button
          type="button"
          style={buttonStyle}
          disabled={loading || uploading || Boolean(removingId)}
          onClick={() => void load()}
        >
          {loading ? "正在读取..." : "刷新图片"}
        </button>
      </div>

      <p style={{ color: "#64748b", fontSize: 12 }}>
        JPG / PNG / WebP，单张不超过 12MB。客户参考照片可在付款前上传；正式设计和交付仍受付款门禁保护。
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={uploading || Boolean(removingId)}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />

      {uploading ? (
        <p role="status">正在上传并验证图片...</p>
      ) : null}

      {loading ? (
        <p>正在读取已保存图片...</p>
      ) : null}

      {error ? (
        <div
          role="alert"
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 8,
            background: "#fef2f2",
            color: "#b91c1c",
            fontSize: 13,
            overflowWrap: "anywhere",
          }}
        >
          <strong>图片操作失败</strong>
          <p style={{ marginBottom: 0 }}>{error}</p>
        </div>
      ) : null}

      {notice ? (
        <p role="status" style={{ color: "#166534", fontSize: 13 }}>
          {notice}
        </p>
      ) : null}

      {!loading && listLoaded && !error && assets.length === 0 ? (
        <p style={{ color: "#64748b" }}>
          当前订单尚无已上传图片。
        </p>
      ) : null}

      {!loading && listLoaded && assets.length > 0 ? (
        <p style={{ color: "#64748b", fontSize: 12 }}>
          已读取 {assets.length} 张订单图片。
        </p>
      ) : null}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))",
          gap: 12,
          marginTop: 14,
        }}
      >
        {assets.map((asset) => (
          <figure
            key={asset.id}
            style={{
              margin: 0,
              border: "1px solid var(--border, #e5e7eb)",
              borderRadius: 10,
              overflow: "hidden",
            }}
          >
            {previews[asset.id] ? (
              <img
                src={previews[asset.id]}
                alt="订单已保存的空间参考图片"
                style={{
                  width: "100%",
                  height: 150,
                  objectFit: "cover",
                  display: "block",
                }}
              />
            ) : previewErrors[asset.id] ? (
              <div
                style={{
                  height: 150,
                  padding: 10,
                  boxSizing: "border-box",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  color: "#b91c1c",
                  fontSize: 12,
                  overflowWrap: "anywhere",
                }}
              >
                图片预览失败：{previewErrors[asset.id]}
              </div>
            ) : (
              <div
                style={{
                  height: 150,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#64748b",
                  fontSize: 12,
                }}
              >
                正在读取预览...
              </div>
            )}

            <figcaption
              style={{
                padding: 8,
                fontSize: 11,
                color: "#64748b",
                overflowWrap: "anywhere",
              }}
            >
              {asset.mimeType} · {(asset.sizeBytes / 1024).toFixed(1)} KB
            </figcaption>

            <div style={{ padding: "0 8px 8px" }}>
              <button
                type="button"
                style={removeButtonStyle}
                disabled={uploading || Boolean(removingId)}
                onClick={() => void removeAsset(asset)}
              >
                {removingId === asset.id ? "正在移除..." : "从当前方案移除"}
              </button>
            </div>
          </figure>
        ))}
      </div>
    </section>
  );
}

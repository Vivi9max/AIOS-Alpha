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

async function api(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const key = getKey();
  if (!key) throw new Error("Founder Access Key 不存在，请重新登录。");

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });

  const data = (await response.json()) as ApiResult;
  if (!response.ok || !data.success) {
    throw new Error(data.code || `HTTP ${response.status}`);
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
  const [assets, setAssets] = useState<ImageAsset[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await api(endpoint);
      const next = result.assets || [];
      const key = getKey();

      const entries = await Promise.all(
        next.map(async (asset) => {
          const response = await fetch(asset.url, {
            headers: { Authorization: `Bearer ${key}` },
            cache: "no-store",
          });

          if (!response.ok) {
            throw new Error(`图片读取失败：HTTP ${response.status}`);
          }

          const url = URL.createObjectURL(await response.blob());
          return [asset.id, url] as const;
        }),
      );

      urlsRef.current.forEach(URL.revokeObjectURL);
      urlsRef.current = entries.map((entry) => entry[1]);

      setAssets(next);
      setPreviews(Object.fromEntries(entries));
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取图片失败。");
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
    return () => {
      urlsRef.current.forEach(URL.revokeObjectURL);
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
        throw new Error("没有取得图片上传授权。");
      }

      assetId = created.upload.assetId;

      const put = await fetch(created.upload.uploadUrl, {
        method: "PUT",
        headers: created.upload.headers,
        body: file,
      });

      if (!put.ok) {
        throw new Error(`R2 上传失败：HTTP ${put.status}`);
      }

      const completed = await api(endpoint, "POST", {
        action: "complete",
        assetId,
      });

      if (completed.document) {
        onDocumentChange?.(completed.document);
      }

      setNotice("图片已上传并绑定当前订单。");
      await load();
    } catch (err) {
      if (assetId) {
        await api(endpoint, "POST", {
          action: "cancel",
          assetId,
        }).catch(() => undefined);
      }

      setError(err instanceof Error ? err.message : "上传失败。");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section
      style={{
        border: "1px solid var(--border, #e5e7eb)",
        borderRadius: 14,
        padding: 16,
        marginBottom: 14,
        background: "var(--background, #fff)",
      }}
    >
      <h2 style={{ fontSize: 17, marginTop: 0 }}>
        03 · 真实效果图与图片资产
      </h2>

      <p style={{ color: "#64748b", fontSize: 12 }}>
        JPG / PNG / WebP，单张不超过 12MB。上传后保存到 R2 并绑定当前订单。
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={uploading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void upload(file);
        }}
      />

      {uploading ? <p>正在上传并验证图片...</p> : null}
      {loading ? <p>正在读取已保存图片...</p> : null}
      {error ? <p role="alert" style={{ color: "#b91c1c" }}>{error}</p> : null}
      {notice ? <p role="status" style={{ color: "#166534" }}>{notice}</p> : null}

      {!loading && assets.length === 0 ? (
        <p style={{ color: "#64748b" }}>当前订单尚无已上传图片。</p>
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
                alt="订单已保存的空间效果图"
                style={{
                  width: "100%",
                  height: 150,
                  objectFit: "cover",
                  display: "block",
                }}
              />
            ) : (
              <div style={{ height: 150 }}>加载预览...</div>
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
          </figure>
        ))}
      </div>
    </section>
  );
}

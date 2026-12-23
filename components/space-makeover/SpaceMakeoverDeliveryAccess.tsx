"use client";

import { useCallback, useEffect, useState } from "react";

interface Share {
  id: string;
  versionId: string;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  accessCount: number;
  downloadCount: number;
  lastAccessAt: number | null;
  completedAt: number | null;
}

interface ApiResult {
  success: boolean;
  code?: string;
  shares?: Share[];
  share?: Share;
  token?: string;
  revoked?: boolean;
}

interface Props {
  orderId: string;
  versionId: string;
}

const SESSION_KEY = "aios-founder-access-key";

async function request(
  url: string,
  method = "GET",
  body?: Record<string, unknown>,
): Promise<ApiResult> {
  const key = window.sessionStorage.getItem(SESSION_KEY) || "";

  if (!key) {
    throw new Error("Founder 登录状态已失效，请重新登录。");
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

  const data = await response.json().catch(() => null) as ApiResult | null;

  if (!response.ok || !data?.success) {
    throw new Error(data?.code || `HTTP ${response.status}`);
  }

  return data;
}

function dateTime(value: number): string {
  return new Date(value).toLocaleString("zh-CN", {
    hour12: false,
  });
}

export default function SpaceMakeoverDeliveryAccess({
  orderId,
  versionId,
}: Props) {
  const endpoint =
    `/api/founder/space-makeover/${encodeURIComponent(orderId)}/delivery-access`;

  const [shares, setShares] = useState<Share[]>([]);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await request(endpoint);
      setShares(result.shares || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "读取链接失败。");
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createLink() {
    setWorking(true);
    setError("");
    setNotice("");
    setLink("");

    try {
      const result = await request(endpoint, "POST", {
        action: "create",
        versionId,
        expiresInDays: 30,
      });

      if (!result.token) {
        throw new Error("服务器没有返回访问凭证。");
      }

      const url = new URL(
        `/space-makeover/delivery/${encodeURIComponent(orderId)}`,
        window.location.origin,
      );

      url.searchParams.set("token", result.token);

      setLink(url.toString());
      setNotice("客户访问链接已签发。请立即复制并妥善发送给客户。");

      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "签发链接失败。");
    } finally {
      setWorking(false);
    }
  }

  async function copyLink() {
    if (!link) return;

    try {
      await navigator.clipboard.writeText(link);
      setNotice("客户交付链接已复制。");
    } catch {
      setError("复制失败，请检查浏览器剪贴板权限。");
    }
  }

  async function revoke(shareId: string) {
    if (!window.confirm("确认撤销此客户访问链接？撤销后无法恢复。")) {
      return;
    }

    setWorking(true);
    setError("");

    try {
      await request(endpoint, "POST", {
        action: "revoke",
        shareId,
      });

      setNotice("客户访问链接已撤销。");
      if (link) setLink("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "撤销失败。");
    } finally {
      setWorking(false);
    }
  }

  return (
    <section
      style={{
        marginTop: 16,
        padding: 12,
        border: "1px solid var(--border, #e5e7eb)",
        borderRadius: 10,
      }}
    >
      <h3 style={{ marginTop: 0, fontSize: 15 }}>
        客户安全交付链接
      </h3>

      <p style={{ color: "#64748b", fontSize: 12 }}>
        链接仅授权当前正式版本，默认有效期 30 天。客户无需 Founder 登录。
      </p>

      <button
        type="button"
        disabled={working}
        onClick={() => void createLink()}
      >
        {working ? "处理中..." : "签发客户访问链接"}
      </button>

      {link ? (
        <div style={{ marginTop: 12 }}>
          <p style={{ fontSize: 12, color: "#166534" }}>
            新链接只在签发时显示。请复制保存。
          </p>
          <textarea
            readOnly
            value={link}
            rows={3}
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: 8,
              overflowWrap: "anywhere",
            }}
          />
          <button type="button" onClick={() => void copyLink()}>
            复制客户链接
          </button>
        </div>
      ) : null}

      {error ? (
        <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>
      ) : null}

      {notice ? (
        <p role="status" style={{ color: "#166534" }}>{notice}</p>
      ) : null}

      <div style={{ marginTop: 14 }}>
        <strong style={{ fontSize: 13 }}>访问记录</strong>

        {loading ? <p>读取中...</p> : null}

        {!loading && shares.length === 0 ? (
          <p style={{ color: "#64748b", fontSize: 12 }}>
            当前尚未签发客户访问链接。
          </p>
        ) : null}

        {shares
          .filter((share) => share.versionId === versionId)
          .map((share) => (
            <div
              key={share.id}
              style={{
                marginTop: 10,
                padding: 10,
                borderRadius: 8,
                background: "var(--surface, #f8fafc)",
                fontSize: 12,
              }}
            >
              <p>
                状态：
                {share.revokedAt
                  ? "已撤销"
                  : share.expiresAt <= Date.now()
                    ? "已过期"
                    : "有效"}
              </p>
              <p>有效期至：{dateTime(share.expiresAt)}</p>
              <p>访问次数：{share.accessCount}</p>
              <p>下载/打印次数：{share.downloadCount}</p>
              <p>
                客户完成确认：
                {share.completedAt
                  ? dateTime(share.completedAt)
                  : "尚未确认"}
              </p>

              {!share.revokedAt && share.expiresAt > Date.now() ? (
                <button
                  type="button"
                  disabled={working}
                  onClick={() => void revoke(share.id)}
                >
                  撤销链接
                </button>
              ) : null}
            </div>
          ))}
      </div>
    </section>
  );
}

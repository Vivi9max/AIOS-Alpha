"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const STORAGE_KEY = "aios-founder-access-key";
const API_PATH = "/api/founder/media-storage";

type CheckValue = boolean | undefined;

interface DiagnosticResult {
  success?: boolean;
  code?: string;
  checks?: {
    r2RedisRoundTrip?: "PASS" | "FAIL" | "NOT_RUN";
  };
  configuration?: {
    durableStorage?: boolean;
    metadataStoreReady?: boolean;
    r2EndpointPresent?: CheckValue;
    r2EndpointValid?: CheckValue;
    r2BucketPresent?: CheckValue;
    r2AccessKeyIdPresent?: CheckValue;
    r2SecretAccessKeyPresent?: CheckValue;
    redisUrlPresent?: CheckValue;
    redisTokenPresent?: CheckValue;
    redisModeReady?: CheckValue;
    mediaSessionSecretReady?: CheckValue;
    r2Configured?: CheckValue;
  };
  durationMs?: number;
  timestamp?: number;
}

function readFounderKey(): string {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

function yesNo(value: CheckValue): string {
  if (value === true) return "YES";
  if (value === false) return "NO";
  return "NOT REPORTED";
}

export default function FounderMediaStoragePage() {
  const [sessionReady, setSessionReady] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<DiagnosticResult | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setSessionReady(Boolean(readFounderKey()));
  }, []);

  async function runDiagnostic() {
    const key = readFounderKey();

    if (!key) {
      setSessionReady(false);
      setError("Founder 会话不存在，请先登录 Founder Console。");
      return;
    }

    setRunning(true);
    setResult(null);
    setHttpStatus(null);
    setDuration(null);
    setError("");

    const startedAt = Date.now();

    try {
      const response = await fetch(API_PATH, {
        method: "POST",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
        },
      });

      const elapsed = Date.now() - startedAt;
      setHttpStatus(response.status);
      setDuration(elapsed);

      const data = (await response.json()) as DiagnosticResult;
      setResult(data);

      if (!response.ok || !data.success) {
        setError(
          data.code || `存储诊断失败（HTTP ${response.status}）。`,
        );
      }
    } catch {
      setDuration(Date.now() - startedAt);
      setError("请求失败，请检查网络后重试。");
    } finally {
      setRunning(false);
    }
  }

  const roundTrip = result?.checks?.r2RedisRoundTrip ?? "NOT_RUN";
  const passed = result?.success === true && roundTrip === "PASS";
  const config = result?.configuration;

  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "22px 16px 60px",
        boxSizing: "border-box",
        background: "#f4f6fb",
        color: "#0f172a",
      }}
    >
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <Link
          href="/founder"
          style={{
            color: "#2563eb",
            textDecoration: "none",
            fontSize: 13,
            fontWeight: 900,
          }}
        >
          ← 返回 Founder Console
        </Link>

        <header
          style={{
            marginTop: 18,
            padding: 22,
            borderRadius: 20,
            background: "#0f172a",
            color: "#ffffff",
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: "#93c5fd",
              fontWeight: 900,
              letterSpacing: "0.13em",
            }}
          >
            PRIVATE FOUNDER ACCESS · C172.1.5.3
          </div>

          <h1 style={{ margin: "10px 0 0", fontSize: 27 }}>
            媒体存储配置诊断与真实验收
          </h1>

          <p
            style={{
              margin: "12px 0 0",
              fontSize: 13,
              color: "#cbd5e1",
              lineHeight: 1.7,
            }}
          >
            分别检查 Cloudflare R2、Upstash Redis 和媒体 Session
            配置状态，再执行真实写入、读取、内容一致性比较和清理。
            不调用任何付费媒体生成服务。
          </p>
        </header>

        <section
          style={{
            marginTop: 16,
            padding: 18,
            border: "1px solid #dbe3f0",
            borderRadius: 18,
            background: "#ffffff",
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17 }}>Founder 授权状态</h2>

          <div
            style={{
              marginTop: 12,
              padding: 14,
              borderRadius: 12,
              background: sessionReady ? "#f0fdf4" : "#fff7ed",
              color: sessionReady ? "#166534" : "#9a3412",
              fontSize: 13,
              lineHeight: 1.6,
            }}
          >
            {sessionReady
              ? "✓ 已检测到当前浏览器的 Founder 授权会话。"
              : "⚠ 未检测到 Founder 会话，请先登录 Founder Console。"}
          </div>

          <button
            type="button"
            onClick={() => void runDiagnostic()}
            disabled={!sessionReady || running}
            style={{
              width: "100%",
              minHeight: 54,
              marginTop: 18,
              border: 0,
              borderRadius: 14,
              background: !sessionReady || running ? "#94a3b8" : "#2563eb",
              color: "#ffffff",
              fontWeight: 950,
              fontSize: 15,
              cursor: !sessionReady || running ? "default" : "pointer",
            }}
          >
            {running ? "正在执行真实存储验证..." : "▶ 开始 R2 + Redis 真实验收"}
          </button>

          <p
            style={{
              margin: "12px 0 0",
              color: "#64748b",
              fontSize: 12,
              lineHeight: 1.6,
            }}
          >
            每次运行都会使用独立临时测试数据，并在验证结束后尝试清理。
          </p>
        </section>

        <section
          style={{
            marginTop: 16,
            padding: 18,
            border: "1px solid #dbe3f0",
            borderRadius: 18,
            background: "#ffffff",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 17 }}>验收结果</h2>
            <strong
              style={{
                fontSize: 13,
                color: passed ? "#15803d" : result ? "#dc2626" : "#64748b",
              }}
            >
              {passed ? "PASS" : result ? "FAIL" : "NOT RUN"}
            </strong>
          </div>

          <div
            style={{
              marginTop: 16,
              padding: 16,
              border: "1px solid #e2e8f0",
              borderRadius: 13,
              background: passed ? "#f0fdf4" : "#f8fafc",
            }}
          >
            <div style={{ fontSize: 11, color: "#64748b", fontWeight: 900 }}>
              R2 + REDIS ROUND-TRIP
            </div>
            <div
              style={{
                marginTop: 8,
                fontSize: 25,
                fontWeight: 950,
                color:
                  roundTrip === "PASS"
                    ? "#15803d"
                    : roundTrip === "FAIL"
                      ? "#dc2626"
                      : "#64748b",
              }}
            >
              {roundTrip}
            </div>
            <p
              style={{
                margin: "8px 0 0",
                fontSize: 12,
                lineHeight: 1.7,
                color: "#64748b",
              }}
            >
              只有 R2 上传与下载内容一致、Redis 写入与读取一致，
              并且两端临时数据清理及删除后复查均成功，才会显示 PASS。
            </p>
          </div>

          {result && (
            <>
              <h3 style={{ margin: "20px 0 10px", fontSize: 14 }}>
                配置检查（仅显示状态，不显示任何密钥或配置值）
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 10,
                }}
              >
                <Evidence label="R2 ENDPOINT PRESENT" value={yesNo(config?.r2EndpointPresent)} />
                <Evidence label="R2 ENDPOINT VALID (HTTPS)" value={yesNo(config?.r2EndpointValid)} />
                <Evidence label="R2 BUCKET PRESENT" value={yesNo(config?.r2BucketPresent)} />
                <Evidence label="R2 ACCESS KEY PRESENT" value={yesNo(config?.r2AccessKeyIdPresent)} />
                <Evidence label="R2 SECRET KEY PRESENT" value={yesNo(config?.r2SecretAccessKeyPresent)} />
                <Evidence label="R2 CONFIGURED" value={yesNo(config?.r2Configured)} />
                <Evidence label="REDIS URL PRESENT" value={yesNo(config?.redisUrlPresent)} />
                <Evidence label="REDIS TOKEN PRESENT" value={yesNo(config?.redisTokenPresent)} />
                <Evidence label="REDIS PERSISTENT MODE" value={yesNo(config?.redisModeReady ?? config?.metadataStoreReady)} />
                <Evidence label="MEDIA SESSION SECRET VALID" value={yesNo(config?.mediaSessionSecretReady)} />
                <Evidence label="DURABLE STORAGE READY" value={yesNo(config?.durableStorage)} />
              </div>

              <h3 style={{ margin: "20px 0 10px", fontSize: 14 }}>
                运行记录
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 10,
                }}
              >
                <Evidence label="HTTP STATUS" value={String(httpStatus ?? "—")} />
                <Evidence label="DURATION" value={duration === null ? "—" : `${duration} ms`} />
                <Evidence label="RESULT CODE" value={result.code || "—"} />
                <Evidence
                  label="SERVER TIME"
                  value={result.timestamp ? new Date(result.timestamp).toLocaleString() : "—"}
                />
              </div>
            </>
          )}
        </section>

        {error && (
          <div
            role="alert"
            style={{
              marginTop: 16,
              padding: 14,
              borderRadius: 13,
              background: "#fef2f2",
              color: "#991b1b",
              fontSize: 13,
              lineHeight: 1.6,
              overflowWrap: "anywhere",
            }}
          >
            {error}
          </div>
        )}

        <footer
          style={{
            marginTop: 18,
            color: "#64748b",
            fontSize: 11,
            lineHeight: 1.7,
            textAlign: "center",
          }}
        >
          AIOS Alpha · Founder-only diagnostic · {API_PATH}
        </footer>
      </div>
    </main>
  );
}

function Evidence({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div
      style={{
        padding: 13,
        borderRadius: 12,
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: 10, color: "#64748b", fontWeight: 900 }}>
        {label}
      </div>
      <div
        style={{
          marginTop: 6,
          fontSize: 13,
          fontWeight: 900,
          overflowWrap: "anywhere",
        }}
      >
        {value}
      </div>
    </div>
  );
}

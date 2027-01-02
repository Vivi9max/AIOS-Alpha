"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

const ACCESS_KEY = "aios-founder-access-key";

type Snapshot = {
  ready: boolean;
  status: string;
  storage?: {
    mode: string;
    success?: boolean;
  };
  services?: Array<{
    id: string;
    name: string;
    status: string;
    triggerMode: string;
    schedule: string;
    scheduleTimezone: string;
    description: string;
    safetyBoundary: string;
  }>;
  state?: {
    revision: number;
    totalRuns: number;
    latestRun: any;
    runs: any[];
    updatedAt: number;
  } | null;
  queue?: {
    total: number;
    pending: number;
    processing: number;
    deadLettered: number;
    backfill: {
      initialized: boolean;
      completed: boolean;
      cursor: number;
      total: number;
      remaining: number;
    };
    oldestPendingAt: number | null;
    nextAvailableAt: number | null;
    generatedAt: number;
  } | null;
  runtimeReadiness?: any;
};

const card: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 16,
  padding: 16,
};

const button: React.CSSProperties = {
  minHeight: 44,
  border: 0,
  borderRadius: 12,
  padding: "0 16px",
  background: "#0f172a",
  color: "#ffffff",
  fontWeight: 800,
  cursor: "pointer",
};

function date(value?: number | null) {
  if (!value) return "暂无";

  return new Date(value).toLocaleString("zh-CN", {
    hour12: false,
  });
}

function outcomeLabel(value?: string) {
  if (value === "success") return "成功";
  if (value === "partial_failure") return "部分失败";
  if (value === "failed") return "失败";
  return "尚无运行记录";
}

export default function ControlPlanePage() {
  const [accessKey, setAccessKey] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async (key: string) => {
    if (!key.trim()) {
      setError("请输入 Founder Access Key。");
      return;
    }

    setLoading(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        "/api/founder/control-plane",
        {
          method: "GET",
          cache: "no-store",
          headers: {
            "x-aios-founder-key": key.trim(),
          },
        },
      );

      const data = await response.json();

      if (!response.ok || !data.snapshot) {
        throw new Error(
          data.code || data.error || "读取控制中枢失败。",
        );
      }

      localStorage.setItem(ACCESS_KEY, key.trim());
      setAccessKey(key.trim());
      setSnapshot(data.snapshot);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "读取控制中枢失败。",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const runNow = useCallback(async () => {
    if (!accessKey) return;

    setRunning(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        "/api/founder/control-plane",
        {
          method: "POST",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            "x-aios-founder-key": accessKey,
          },
          body: JSON.stringify({
            mode: "run",
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || data.code || "调度执行失败。",
        );
      }

      setMessage(
        data.skipped
          ? "已有执行实例运行，本次没有重复启动。"
          : "统一调度执行已完成。",
      );

      await load(accessKey);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "调度执行失败。",
      );
    } finally {
      setRunning(false);
    }
  }, [accessKey, load]);

  useEffect(() => {
    const saved = localStorage.getItem(ACCESS_KEY);

    if (saved) {
      setAccessKey(saved);
      void load(saved);
    }
  }, [load]);

  const queue = snapshot?.queue;
  const latest = snapshot?.state?.latestRun;
  const readiness = snapshot?.runtimeReadiness;

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#f1f5f9",
        color: "#0f172a",
        padding: 16,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 920,
          margin: "0 auto",
        }}
      >
        <header style={{ marginBottom: 18 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 900,
              letterSpacing: "0.12em",
              color: "#64748b",
            }}
          >
            AIOS ALPHA · SYSTEM CORE
          </div>

          <h1 style={{ fontSize: 28, margin: "8px 0" }}>
            AIOS Control Plane
          </h1>

          <p
            style={{
              color: "#64748b",
              lineHeight: 1.7,
              margin: 0,
            }}
          >
            统一调度、后台任务、运行记录与系统健康。
            当前先接入 Space Makeover，后续业务模块复用同一调度接口。
          </p>
        </header>

        {!snapshot ? (
          <section style={card}>
            <h2 style={{ fontSize: 18, marginTop: 0 }}>
              Founder 身份验证
            </h2>

            <input
              type="password"
              value={accessKey}
              onChange={(event) =>
                setAccessKey(event.target.value)
              }
              placeholder="Founder Access Key"
              autoComplete="current-password"
              style={{
                width: "100%",
                height: 46,
                boxSizing: "border-box",
                border: "1px solid #cbd5e1",
                borderRadius: 10,
                padding: "0 12px",
                marginBottom: 12,
              }}
            />

            <button
              style={button}
              disabled={loading}
              onClick={() => void load(accessKey)}
            >
              {loading ? "验证中..." : "进入控制中枢"}
            </button>
          </section>
        ) : (
          <>
            <section
              style={{
                ...card,
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      color: "#64748b",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    SYSTEM STATUS
                  </div>

                  <div
                    style={{
                      fontSize: 22,
                      fontWeight: 900,
                      marginTop: 5,
                    }}
                  >
                    {snapshot.status === "operational"
                      ? "运行正常"
                      : snapshot.status === "attention"
                        ? "需要关注"
                        : "存储不可用"}
                  </div>

                  <div
                    style={{
                      color: "#64748b",
                      fontSize: 13,
                      marginTop: 5,
                    }}
                  >
                    Redis：{snapshot.storage?.mode ?? "未知"} ·
                    {snapshot.storage?.success
                      ? "持久化可用"
                      : "不可用"}
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    style={button}
                    disabled={loading || running}
                    onClick={() => void load(accessKey)}
                  >
                    {loading ? "刷新中..." : "刷新状态"}
                  </button>

                  <button
                    style={{
                      ...button,
                      background: "#0369a1",
                    }}
                    disabled={running || loading}
                    onClick={() => void runNow()}
                  >
                    {running ? "执行中..." : "立即运行一次"}
                  </button>
                </div>
              </div>
            </section>

            <section
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(135px, 1fr))",
                gap: 10,
                marginBottom: 14,
              }}
            >
              {[
                ["待处理", queue?.pending ?? 0],
                ["执行中", queue?.processing ?? 0],
                ["死信", queue?.deadLettered ?? 0],
                ["历史运行", snapshot.state?.totalRuns ?? 0],
              ].map(([label, value]) => (
                <div key={String(label)} style={card}>
                  <div
                    style={{
                      color: "#64748b",
                      fontSize: 12,
                    }}
                  >
                    {label}
                  </div>
                  <div
                    style={{
                      fontSize: 25,
                      fontWeight: 900,
                      marginTop: 7,
                    }}
                  >
                    {value}
                  </div>
                </div>
              ))}
            </section>

            <section style={{ ...card, marginBottom: 14 }}>
              <h2 style={{ fontSize: 18, marginTop: 0 }}>
                已注册服务
              </h2>

              {(snapshot.services ?? []).map((service) => (
                <div
                  key={service.id}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: "#f8fafc",
                    marginBottom: 10,
                  }}
                >
                  <strong>{service.name}</strong>

                  <div
                    style={{
                      color: "#64748b",
                      fontSize: 12,
                      marginTop: 5,
                    }}
                  >
                    {service.id} · {service.status}
                  </div>

                  <p
                    style={{
                      fontSize: 13,
                      lineHeight: 1.6,
                      margin: "8px 0",
                    }}
                  >
                    {service.description}
                  </p>

                  <div
                    style={{
                      fontSize: 12,
                      color: "#475569",
                      lineHeight: 1.7,
                    }}
                  >
                    触发：{service.triggerMode}
                    <br />
                    补偿调度：每日 03:57 UTC（北京时间 11:57）
                    <br />
                    安全边界：{service.safetyBoundary}
                  </div>
                </div>
              ))}
            </section>

            <section style={{ ...card, marginBottom: 14 }}>
              <h2 style={{ fontSize: 18, marginTop: 0 }}>
                队列与历史迁移
              </h2>

              <p>队列任务总数：{queue?.total ?? 0}</p>
              <p>历史订单迁移：{queue?.backfill?.completed
                ? "已完成"
                : queue?.backfill?.initialized
                  ? "进行中"
                  : "尚未启动"}
              </p>
              <p>
                迁移进度：{queue?.backfill?.cursor ?? 0} /{" "}
                {queue?.backfill?.total ?? 0}
              </p>
              <p>
                剩余迁移：{queue?.backfill?.remaining ?? 0}
              </p>
              <p>
                最早待处理任务：{date(queue?.oldestPendingAt)}
              </p>
            </section>

            <section style={{ ...card, marginBottom: 14 }}>
              <h2 style={{ fontSize: 18, marginTop: 0 }}>
                最近一次运行
              </h2>

              {latest ? (
                <>
                  <p>
                    结果：{outcomeLabel(latest.outcome)}
                  </p>
                  <p>触发来源：{latest.trigger}</p>
                  <p>领取任务：{latest.claimed}</p>
                  <p>完成任务：{latest.processed}</p>
                  <p>失败任务：{latest.failed}</p>
                  <p>死信任务：{latest.deadLettered}</p>
                  <p>剩余任务：{latest.remaining}</p>
                  <p>执行耗时：{latest.durationMs} ms</p>
                  <p>结束时间：{date(latest.finishedAt)}</p>
                  {latest.error ? (
                    <p style={{ color: "#b91c1c" }}>
                      {latest.error}
                    </p>
                  ) : null}
                </>
              ) : (
                <p style={{ color: "#64748b" }}>
                  尚无统一调度运行记录。
                </p>
              )}
            </section>

            <section style={{ ...card, marginBottom: 14 }}>
              <h2 style={{ fontSize: 18, marginTop: 0 }}>
                自动运行监测
              </h2>

              {readiness ? (
                <>
                  <p>建议模式：{readiness.recommendedMode ?? "暂无"}</p>
                  <p>
                    近 7 天失败：{readiness.recentFailureCount ?? "暂无"}
                  </p>
                  <p>
                    最近执行耗时：{readiness.latestDurationMs ?? "暂无"} ms
                  </p>
                  <p>
                    建议：{readiness.recommendation ?? "继续收集数据"}
                  </p>
                </>
              ) : (
                <p style={{ color: "#64748b" }}>
                  暂无运行监测数据。
                </p>
              )}
            </section>

            <section style={card}>
              <h2 style={{ fontSize: 18, marginTop: 0 }}>
                最近运行历史
              </h2>

              {(snapshot.state?.runs ?? []).slice(0, 10).map((run) => (
                <div
                  key={run.id}
                  style={{
                    borderTop: "1px solid #e2e8f0",
                    padding: "10px 0",
                    fontSize: 13,
                  }}
                >
                  <strong>{outcomeLabel(run.outcome)}</strong>
                  {" · "}
                  {run.trigger}
                  {" · "}
                  {run.processed}/{run.claimed} 完成
                  <div style={{ color: "#64748b", marginTop: 4 }}>
                    {date(run.finishedAt)} · {run.durationMs} ms
                  </div>
                </div>
              ))}
            </section>
          </>
        )}

        {message ? (
          <p style={{ color: "#047857", marginTop: 14 }}>
            {message}
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            style={{
              color: "#b91c1c",
              marginTop: 14,
              lineHeight: 1.6,
            }}
          >
            {error}
          </p>
        ) : null}

        <footer
          style={{
            color: "#64748b",
            fontSize: 12,
            lineHeight: 1.7,
            marginTop: 20,
          }}
        >
          AIOS Control Plane v1 · Founder only
          <br />
          本页面不提供自动对外发送、自动收费、自动退款或自动修改正式业务规则的能力。
        </footer>
      </div>
    </main>
  );
}

"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import type { CSSProperties } from "react";

const ACCESS_KEY = "aios-founder-access-key";

type ControlPlaneRun = {
  id: string;
  trigger: string;
  outcome: string;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  claimed: number;
  processed: number;
  failed: number;
  deadLettered: number;
  remaining: number;
  error: string | null;
};

type ControlPlaneService = {
  id: string;
  name: string;
  status: string;
  triggerMode: string;
  schedule: string;
  scheduleTimezone: string;
  description: string;
  safetyBoundary: string;
};

type Snapshot = {
  ready: boolean;
  status: string;
  storage?: {
    mode: string;
    success?: boolean;
  };
  services?: ControlPlaneService[];
  state?: {
    revision: number;
    totalRuns: number;
    latestRun: ControlPlaneRun | null;
    runs: ControlPlaneRun[];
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
  runtimeReadiness?: {
    available: boolean;
    currentMode: string;
    recommendation: string;
    realtimeUpgradeRecommended: boolean;
    sampleCount: number;
    recentFailureCount: number;
    latestRun: {
      timestamp: number;
      durationMs: number;
    } | null;
    metrics: {
      latestOrderCount: number;
      latestOpenTaskCount: number | null;
      latestDurationMs: number | null;
      averageDurationMs: number | null;
    };
    reasons: string[];
    nextAction: string;
    generatedAt: number;
  } | null;
};

type ApiResponse = {
  success?: boolean;
  code?: string;
  error?: string;
  message?: string;
  skipped?: boolean;
  snapshot?: Snapshot;
  run?: ControlPlaneRun | null;

  // Founder authentication diagnostics.
  authFailure?: string;
  configuredSource?: string;
  requestSource?: string;
};

const styles: Record<string, CSSProperties> = {
  page: {
    minHeight: "100vh",
    background: "#f1f5f9",
    color: "#0f172a",
    padding: 16,
    boxSizing: "border-box",
  },
  container: {
    width: "100%",
    maxWidth: 920,
    margin: "0 auto",
  },
  card: {
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: 16,
    padding: 16,
    minWidth: 0,
    boxSizing: "border-box",
  },
  eyebrow: {
    fontSize: 12,
    fontWeight: 900,
    letterSpacing: "0.12em",
    color: "#64748b",
  },
  heading: {
    fontSize: 28,
    lineHeight: 1.2,
    margin: "8px 0",
    fontWeight: 900,
  },
  muted: {
    color: "#64748b",
    fontSize: 13,
    lineHeight: 1.7,
  },
  input: {
    width: "100%",
    minHeight: 46,
    boxSizing: "border-box",
    border: "1px solid #cbd5e1",
    borderRadius: 10,
    padding: "0 12px",
    fontSize: 16,
    background: "#ffffff",
    color: "#0f172a",
  },
  button: {
    minHeight: 44,
    border: 0,
    borderRadius: 11,
    padding: "0 16px",
    background: "#0f172a",
    color: "#ffffff",
    fontSize: 14,
    fontWeight: 800,
    cursor: "pointer",
  },
  primaryButton: {
    minHeight: 44,
    border: 0,
    borderRadius: 11,
    padding: "0 16px",
    background: "#0369a1",
    color: "#ffffff",
    fontSize: 14,
    fontWeight: 800,
    cursor: "pointer",
  },
  disabledButton: {
    opacity: 0.5,
    cursor: "not-allowed",
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 900,
    margin: "0 0 14px",
  },
  metricLabel: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: 700,
  },
  metricValue: {
    fontSize: 26,
    lineHeight: 1.2,
    fontWeight: 900,
    marginTop: 8,
    fontVariantNumeric: "tabular-nums",
  },
  divider: {
    borderTop: "1px solid #e2e8f0",
    margin: "12px 0",
  },
  notice: {
    padding: 12,
    borderRadius: 12,
    fontSize: 13,
    lineHeight: 1.7,
  },
};

function formatDate(value?: number | null): string {
  if (!value || !Number.isFinite(value)) {
    return "暂无";
  }

  return new Date(value).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function formatDuration(value?: number | null): string {
  if (value === null || value === undefined) {
    return "暂无";
  }

  if (value < 1000) {
    return `${value} ms`;
  }

  return `${(value / 1000).toFixed(2)} 秒`;
}

function outcomeLabel(value?: string): string {
  switch (value) {
    case "success":
      return "执行成功";
    case "partial_failure":
      return "部分失败";
    case "failed":
      return "执行失败";
    default:
      return "尚无运行记录";
  }
}

function triggerLabel(value?: string): string {
  switch (value) {
    case "event":
      return "业务事件";
    case "cron":
      return "定时调度";
    case "manual":
      return "Founder 手动";
    default:
      return value || "未知";
  }
}

function recommendationLabel(value?: string): string {
  switch (value) {
    case "collecting_data":
      return "正在收集数据";
    case "stable":
      return "当前运行稳定";
    case "monitor":
      return "继续观察";
    case "evaluate_event_driven":
      return "建议评估事件驱动";
    case "investigate_failures":
      return "需要排查运行失败";
    default:
      return value || "暂无";
  }
}

function StatusIndicator({
  status,
}: {
  status: string;
}) {
  const good =
    status === "operational" ||
    status === "success" ||
    status === "enabled";

  const color = good ? "#047857" : "#b45309";

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        color,
        fontSize: 12,
        fontWeight: 900,
      }}
    >
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          background: color,
          display: "inline-block",
        }}
      />
      {good ? "正常" : "需要关注"}
    </span>
  );
}

function MetricCard({
  label,
  value,
  description,
}: {
  label: string;
  value: string | number;
  description?: string;
}) {
  return (
    <div style={styles.card}>
      <div style={styles.metricLabel}>{label}</div>
      <div style={styles.metricValue}>{value}</div>
      {description ? (
        <div style={{ ...styles.muted, marginTop: 6 }}>
          {description}
        </div>
      ) : null}
    </div>
  );
}

async function readApiResponse(
  response: Response,
): Promise<ApiResponse> {
  try {
    const value: unknown = await response.json();

    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      return value as ApiResponse;
    }

    return {};
  } catch {
    return {
      error: `服务器返回了无法解析的响应（HTTP ${response.status}）。`,
    };
  }
}

function getAuthenticationError(
  data: ApiResponse,
): string {
  const failure = data.authFailure ?? "unknown";

  const failureMessages: Record<string, string> = {
    "not-configured": "服务器没有读取到 Founder 密钥配置。",
    "missing-key": "请求没有携带有效的 Founder 密钥。",
    "invalid-key": "请求携带的密钥与服务器配置不匹配。",
  };

  return [
    "Founder 身份验证失败。",
    `原因：${failureMessages[failure] ?? failure}`,
    `服务器配置来源：${data.configuredSource ?? "服务器未提供诊断信息"}`,
    `请求头来源：${data.requestSource ?? "服务器未提供诊断信息"}`,
    "请确认当前页面使用的是最新 Preview 部署，并重新输入 Founder Access Key。",
  ].join("\n");
}

export default function ControlPlanePage() {
  const [accessKey, setAccessKey] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [initialized, setInitialized] = useState(false);

  const load = useCallback(
    async (key: string) => {
      const normalizedKey = key.trim();

      if (!normalizedKey) {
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
              "x-aios-founder-key": normalizedKey,
            },
          },
        );

        const data = await readApiResponse(response);

        if (!response.ok || !data.snapshot) {
          if (response.status === 401) {
            throw new Error(
              getAuthenticationError(data),
            );
          }

          if (response.status === 503) {
            throw new Error(
              data.error ||
                data.code ||
                "控制中枢暂不可用，请检查 Redis 和服务状态。",
            );
          }

          throw new Error(
            data.error ||
              data.code ||
              `读取控制中枢失败（HTTP ${response.status}）。`,
          );
        }

        localStorage.setItem(
          ACCESS_KEY,
          normalizedKey,
        );

        setAccessKey(normalizedKey);
        setSnapshot(data.snapshot);
      } catch (cause) {
        setSnapshot(null);

        setError(
          cause instanceof Error
            ? cause.message
            : "读取控制中枢失败。",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const runNow = useCallback(async () => {
    if (!accessKey || running || loading) {
      return;
    }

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

      const data = await readApiResponse(response);

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error(
            getAuthenticationError(data),
          );
        }

        throw new Error(
          data.error ||
            data.code ||
            `统一调度执行失败（HTTP ${response.status}）。`,
        );
      }

      if (data.skipped) {
        setMessage(
          "已有执行实例持有调度租约，本次没有重复启动。",
        );
      } else {
        setMessage(
          "统一调度执行请求已完成，正在刷新真实运行状态。",
        );
      }

      await load(accessKey);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "统一调度执行失败。",
      );
    } finally {
      setRunning(false);
    }
  }, [accessKey, loading, running, load]);

  const logout = useCallback(() => {
    localStorage.removeItem(ACCESS_KEY);
    setAccessKey("");
    setSnapshot(null);
    setError("");
    setMessage("");
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(ACCESS_KEY);

    if (saved) {
      setAccessKey(saved);
      void load(saved);
    }

    setInitialized(true);
  }, [load]);

  const queue = snapshot?.queue;
  const state = snapshot?.state;
  const latest = state?.latestRun;
  const readiness = snapshot?.runtimeReadiness;
  const backfill = queue?.backfill;

  const backfillLabel = backfill?.completed
    ? "历史迁移已完成"
    : backfill?.initialized
      ? "历史迁移进行中"
      : "等待启动历史迁移";

  return (
    <main style={styles.page}>
      <div style={styles.container}>
        <header style={{ marginBottom: 20 }}>
          <div style={styles.eyebrow}>
            AIOS ALPHA · SYSTEM CORE
          </div>

          <h1 style={styles.heading}>
            AIOS Control Plane
          </h1>

          <p style={styles.muted}>
            统一管理业务任务、后台调度、运行状态和异常恢复。
            各业务模块逐步接入同一个运行中枢。
          </p>
        </header>

        {!snapshot ? (
          <section style={styles.card}>
            <h2 style={styles.sectionTitle}>
              Founder 身份验证
            </h2>

            <p style={styles.muted}>
              使用现有 Founder Access Key 进入系统控制中枢。
            </p>

            <input
              type="password"
              value={accessKey}
              onChange={(event) =>
                setAccessKey(event.target.value)
              }
              placeholder="Founder Access Key"
              autoComplete="current-password"
              style={{
                ...styles.input,
                marginTop: 10,
                marginBottom: 12,
              }}
            />

            <button
              type="button"
              style={{
                ...styles.button,
                ...(loading ? styles.disabledButton : {}),
              }}
              disabled={loading || !initialized}
              onClick={() => void load(accessKey)}
            >
              {loading ? "验证中..." : "进入控制中枢"}
            </button>
          </section>
        ) : (
          <>
            <section
              style={{
                ...styles.card,
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  flexWrap: "wrap",
                  gap: 14,
                }}
              >
                <div style={{ minWidth: 180 }}>
                  <div style={styles.eyebrow}>
                    SYSTEM STATUS
                  </div>

                  <div
                    style={{
                      fontSize: 23,
                      fontWeight: 900,
                      marginTop: 7,
                    }}
                  >
                    {snapshot.status === "operational"
                      ? "系统运行正常"
                      : snapshot.status === "attention"
                        ? "系统需要关注"
                        : "系统存储不可用"}
                  </div>

                  <div style={{ marginTop: 8 }}>
                    <StatusIndicator status={snapshot.status} />
                  </div>

                  <p style={styles.muted}>
                    存储模式：{snapshot.storage?.mode ?? "未知"}
                    <br />
                    Redis 持久化：
                    {snapshot.storage?.success
                      ? "可用"
                      : "不可用"}
                  </p>
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    type="button"
                    style={{
                      ...styles.button,
                      ...(loading || running
                        ? styles.disabledButton
                        : {}),
                    }}
                    disabled={loading || running}
                    onClick={() => void load(accessKey)}
                  >
                    {loading ? "刷新中..." : "刷新状态"}
                  </button>

                  <button
                    type="button"
                    style={{
                      ...styles.primaryButton,
                      ...(loading || running
                        ? styles.disabledButton
                        : {}),
                    }}
                    disabled={loading || running}
                    onClick={() => void runNow()}
                  >
                    {running ? "执行中..." : "立即运行一次"}
                  </button>

                  <button
                    type="button"
                    style={{
                      ...styles.button,
                      background: "#475569",
                    }}
                    disabled={loading || running}
                    onClick={logout}
                  >
                    退出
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
                marginBottom: 12,
              }}
            >
              <MetricCard
                label="待处理任务"
                value={queue?.pending ?? "—"}
                description="持久化队列"
              />

              <MetricCard
                label="执行中任务"
                value={queue?.processing ?? "—"}
                description="正在处理"
              />

              <MetricCard
                label="失败死信"
                value={queue?.deadLettered ?? "—"}
                description="需要排查"
              />

              <MetricCard
                label="历史运行次数"
                value={state?.totalRuns ?? "—"}
                description="统一调度记录"
              />
            </section>

            <section
              style={{
                ...styles.card,
                marginBottom: 12,
              }}
            >
              <h2 style={styles.sectionTitle}>
                统一任务服务
              </h2>

              {(snapshot.services ?? []).length === 0 ? (
                <p style={styles.muted}>
                  当前没有注册服务。
                </p>
              ) : (
                snapshot.services?.map((service) => (
                  <div
                    key={service.id}
                    style={{
                      padding: 13,
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      marginBottom: 10,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <strong>{service.name}</strong>
                      <StatusIndicator status={service.status} />
                    </div>

                    <div
                      style={{
                        ...styles.muted,
                        marginTop: 6,
                      }}
                    >
                      {service.id}
                    </div>

                    <p
                      style={{
                        fontSize: 13,
                        lineHeight: 1.7,
                        margin: "8px 0",
                      }}
                    >
                      {service.description}
                    </p>

                    <div
                      style={{
                        fontSize: 12,
                        color: "#475569",
                        lineHeight: 1.8,
                      }}
                    >
                      触发模式：{service.triggerMode}
                      <br />
                      补偿调度：每日 03:57 UTC
                      （北京时间 11:57）
                      <br />
                      安全边界：{service.safetyBoundary}
                    </div>
                  </div>
                ))
              )}
            </section>

            <section
              style={{
                ...styles.card,
                marginBottom: 12,
              }}
            >
              <h2 style={styles.sectionTitle}>
                持久化队列与历史迁移
              </h2>

              <div
                style={{
                  ...styles.notice,
                  background: "#eff6ff",
                  color: "#1e40af",
                  marginBottom: 12,
                }}
              >
                {backfillLabel}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "repeat(auto-fit, minmax(130px, 1fr))",
                  gap: 10,
                }}
              >
                <MetricCard
                  label="队列任务总数"
                  value={queue?.total ?? "—"}
                />

                <MetricCard
                  label="历史订单迁移游标"
                  value={
                    backfill
                      ? `${backfill.cursor}/${backfill.total}`
                      : "—"
                  }
                />

                <MetricCard
                  label="待迁移订单"
                  value={backfill?.remaining ?? "—"}
                />
              </div>

              <div style={styles.divider} />

              <p style={styles.muted}>
                最早待处理时间：
                {formatDate(queue?.oldestPendingAt)}
                <br />
                下一次可执行时间：
                {formatDate(queue?.nextAvailableAt)}
                <br />
                队列数据更新时间：
                {formatDate(queue?.generatedAt)}
              </p>
            </section>

            <section
              style={{
                ...styles.card,
                marginBottom: 12,
              }}
            >
              <h2 style={styles.sectionTitle}>
                最近一次统一调度
              </h2>

              {!latest ? (
                <p style={styles.muted}>
                  暂无统一调度运行记录。
                  可以使用“立即运行一次”启动首次运行。
                </p>
              ) : (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <strong>
                      {outcomeLabel(latest.outcome)}
                    </strong>

                    <StatusIndicator status={latest.outcome} />
                  </div>

                  <div style={styles.divider} />

                  <p>运行编号：{latest.id}</p>
                  <p>
                    触发来源：{triggerLabel(latest.trigger)}
                  </p>
                  <p>领取任务：{latest.claimed}</p>
                  <p>完成任务：{latest.processed}</p>
                  <p>失败任务：{latest.failed}</p>
                  <p>死信任务：{latest.deadLettered}</p>
                  <p>剩余任务：{latest.remaining}</p>
                  <p>
                    执行耗时：
                    {formatDuration(latest.durationMs)}
                  </p>
                  <p>
                    开始时间：{formatDate(latest.startedAt)}
                  </p>
                  <p>
                    完成时间：{formatDate(latest.finishedAt)}
                  </p>

                  {latest.error ? (
                    <div
                      style={{
                        ...styles.notice,
                        background: "#fef2f2",
                        color: "#991b1b",
                        marginTop: 10,
                      }}
                    >
                      {latest.error}
                    </div>
                  ) : null}
                </>
              )}
            </section>

            <section
              style={{
                ...styles.card,
                marginBottom: 12,
              }}
            >
              <h2 style={styles.sectionTitle}>
                自动运行能力评估
              </h2>

              {readiness ? (
                <>
                  <div
                    style={{
                      ...styles.notice,
                      background: readiness.realtimeUpgradeRecommended
                        ? "#fff7ed"
                        : "#f0fdf4",
                      color: readiness.realtimeUpgradeRecommended
                        ? "#9a3412"
                        : "#166534",
                      marginBottom: 12,
                    }}
                  >
                    {recommendationLabel(
                      readiness.recommendation,
                    )}
                  </div>

                  <p>
                    当前运行模式：{readiness.currentMode}
                  </p>

                  <p>
                    近 7 天样本数：{readiness.sampleCount}
                  </p>

                  <p>
                    近 7 天失败数：
                    {readiness.recentFailureCount}
                  </p>

                  <p>
                    最近执行耗时：
                    {formatDuration(
                      readiness.metrics?.latestDurationMs,
                    )}
                  </p>

                  <p>
                    平均执行耗时：
                    {formatDuration(
                      readiness.metrics?.averageDurationMs,
                    )}
                  </p>

                  <p>
                    最近订单量：
                    {readiness.metrics?.latestOrderCount ?? 0}
                  </p>

                  <p>
                    最近开放任务：
                    {readiness.metrics?.latestOpenTaskCount ?? "暂无"}
                  </p>

                  <div style={styles.divider} />

                  <strong>系统建议</strong>

                  <p style={styles.muted}>
                    {readiness.nextAction}
                  </p>

                  {readiness.reasons?.map((reason, index) => (
                    <p
                      key={`${index}-${reason}`}
                      style={styles.muted}
                    >
                      · {reason}
                    </p>
                  ))}
                </>
              ) : (
                <p style={styles.muted}>
                  暂无运行监测数据，首次调度后将逐步积累。
                </p>
              )}
            </section>

            <section style={styles.card}>
              <h2 style={styles.sectionTitle}>
                统一运行历史
              </h2>

              {(state?.runs ?? []).length === 0 ? (
                <p style={styles.muted}>
                  尚无历史运行记录。
                </p>
              ) : (
                state?.runs.slice(0, 20).map((run) => (
                  <div
                    key={run.id}
                    style={{
                      padding: "12px 0",
                      borderTop: "1px solid #e2e8f0",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <strong>
                        {outcomeLabel(run.outcome)}
                      </strong>

                      <span style={styles.muted}>
                        {triggerLabel(run.trigger)}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: 13,
                        marginTop: 7,
                      }}
                    >
                      {run.processed}/{run.claimed} 项完成
                      {" · "}
                      失败 {run.failed}
                      {" · "}
                      死信 {run.deadLettered}
                    </div>

                    <div
                      style={{
                        ...styles.muted,
                        marginTop: 5,
                      }}
                    >
                      {formatDate(run.finishedAt)}
                      {" · "}
                      {formatDuration(run.durationMs)}
                    </div>

                    {run.error ? (
                      <div
                        style={{
                          color: "#b91c1c",
                          fontSize: 12,
                          marginTop: 6,
                          overflowWrap: "anywhere",
                        }}
                      >
                        {run.error}
                      </div>
                    ) : null}
                  </div>
                ))
              )}
            </section>
          </>
        )}

        {message ? (
          <div
            role="status"
            style={{
              ...styles.notice,
              background: "#ecfdf5",
              color: "#047857",
              marginTop: 12,
            }}
          >
            {message}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            style={{
              ...styles.notice,
              background: "#fef2f2",
              color: "#b91c1c",
              marginTop: 12,
              overflowWrap: "anywhere",
              whiteSpace: "pre-wrap",
            }}
          >
            {error}
          </div>
        ) : null}

        <footer
          style={{
            ...styles.muted,
            fontSize: 12,
            marginTop: 20,
            paddingBottom: 24,
          }}
        >
          AIOS Control Plane v1 · Founder only
          <br />
          内部任务自动执行；对外联系、报价承诺、收款退款及正式规则变更仍受授权边界保护。
          <br />
          当前调度依赖业务事件和定时补偿，并非 24 小时常驻 Worker。
        </footer>
      </div>
    </main>
  );
}

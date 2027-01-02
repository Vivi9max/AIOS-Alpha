"use client";

import { useEffect, useState } from "react";

type Followup = {
  orderId: string;
  customerName: string;
  status:
    | "NOT_READY"
    | "NEEDS_ARCHIVE"
    | "NEEDS_CUSTOMER_LINK"
    | "WAITING_FOR_CUSTOMER"
    | "NEEDS_ISSUE_CONFIRMATION"
    | "CUSTOMER_ACCEPTED";
  title: string;
  reason: string;
  draft: string;
  canContactCustomer: boolean;
  archiveCount: number;
  hasActiveCustomerLink: boolean;
  customerAccepted: boolean | null;
  externalMessageSent: false;
};

type Task = {
  id: string;
  orderId: string;
  title: string;
  reason: string;
  draft: string;
  canContactCustomer: boolean;
  state:
    | "open"
    | "completed"
    | "dismissed"
    | "superseded";
  createdAt: number;
  updatedAt: number;
  outcomeNote: string;
};

type RuntimeReadiness = {
  available: boolean;
  currentMode: "scheduled";
  recommendation:
    | "collecting_data"
    | "stable"
    | "monitor"
    | "evaluate_event_driven"
    | "investigate_failures";
  realtimeUpgradeRecommended: boolean;
  sampleCount: number;
  recentFailureCount: number;
  latestRun: {
    outcome: "success" | "partial_failure" | "failed";
    orderCount: number;
    processedCount: number;
    failedCount: number;
    durationMs: number;
    timestamp: number;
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
};

type Props = {
  orderId: string;
};

const SESSION_KEY = "aios-founder-access-key";

function founderHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};

  const key =
    window.sessionStorage
      .getItem(SESSION_KEY)
      ?.trim() ?? "";

  return key
    ? { "x-aios-founder-key": key }
    : {};
}

function taskStateLabel(state: Task["state"]) {
  switch (state) {
    case "open":
      return "待处理";
    case "completed":
      return "已完成";
    case "dismissed":
      return "已暂缓";
    case "superseded":
      return "已更新";
  }
}

function runtimeRecommendationLabel(
  value: RuntimeReadiness["recommendation"],
) {
  switch (value) {
    case "collecting_data":
      return "数据积累中";
    case "stable":
      return "运行稳定";
    case "monitor":
      return "持续观察";
    case "evaluate_event_driven":
      return "建议评估实时机制";
    case "investigate_failures":
      return "需要排查运行异常";
  }
}

function formatDuration(value: number | null) {
  if (value === null) return "暂无数据";

  if (value < 1000) {
    return `${value} ms`;
  }

  return `${(value / 1000).toFixed(1)} 秒`;
}

function formatTime(value: number) {
  return new Date(value).toLocaleString();
}

export default function SpaceMakeoverDeliveryFollowupAgent({
  orderId,
}: Props) {
  const [followup, setFollowup] =
    useState<Followup | null>(null);

  const [tasks, setTasks] = useState<Task[]>([]);

  const [runtime, setRuntime] =
    useState<RuntimeReadiness | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [outcomeNote, setOutcomeNote] = useState("");
  const [copied, setCopied] = useState(false);

  const openTask =
    tasks.find((task) => task.state === "open") ?? null;

  async function loadData() {
    setLoading(true);
    setError("");

    try {
      const headers = founderHeaders();

      if (!headers["x-aios-founder-key"]) {
        throw new Error("FOUNDER_ACCESS_KEY_MISSING");
      }

      const response = await fetch(
        `/api/founder/space-makeover/${encodeURIComponent(
          orderId,
        )}/followup/tasks`,
        {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
          headers,
        },
      );

      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(
          typeof data.code === "string"
            ? data.code
            : `TASK_LOAD_FAILED_HTTP_${response.status}`,
        );
      }

      setFollowup(data.followup as Followup);

      setTasks(
        Array.isArray(data.tasks)
          ? (data.tasks as Task[])
          : [],
      );

      setRuntime(
        data.runtimeReadiness &&
        typeof data.runtimeReadiness === "object"
          ? (data.runtimeReadiness as RuntimeReadiness)
          : null,
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "FOLLOWUP_TASK_LOAD_FAILED",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  async function updateTask(
    mode: "complete" | "dismiss",
  ) {
    if (!openTask || saving) return;

    setSaving(true);
    setError("");

    try {
      const headers = founderHeaders();

      if (!headers["x-aios-founder-key"]) {
        throw new Error("FOUNDER_ACCESS_KEY_MISSING");
      }

      const response = await fetch(
        `/api/founder/space-makeover/${encodeURIComponent(
          orderId,
        )}/followup/tasks`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            mode,
            taskId: openTask.id,
            outcomeNote,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || data.success !== true) {
        throw new Error(
          typeof data.code === "string"
            ? data.code
            : `TASK_UPDATE_FAILED_HTTP_${response.status}`,
        );
      }

      setTasks(
        Array.isArray(data.tasks)
          ? (data.tasks as Task[])
          : [],
      );

      setRuntime(
        data.runtimeReadiness &&
        typeof data.runtimeReadiness === "object"
          ? (data.runtimeReadiness as RuntimeReadiness)
          : runtime,
      );

      setOutcomeNote("");
      setCopied(false);
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "FOLLOWUP_TASK_UPDATE_FAILED",
      );
    } finally {
      setSaving(false);
    }
  }

  async function copyDraft() {
    const draft = openTask?.draft || followup?.draft;

    if (!draft || !followup?.canContactCustomer) {
      return;
    }

    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
    } catch {
      setError("COPY_FAILED");
    }
  }

  const completedCount = tasks.filter(
    (task) => task.state === "completed",
  ).length;

  const dismissedCount = tasks.filter(
    (task) => task.state === "dismissed",
  ).length;

  return (
    <section
      style={{
        marginTop: 14,
        padding: 15,
        border: "1px solid #e2e8f0",
        borderRadius: 12,
        background: "#ffffff",
        color: "#0f172a",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 750,
          letterSpacing: "0.08em",
          color: "#64748b",
          marginBottom: 5,
        }}
      >
        SPACE MAKEOVER · AUTONOMOUS AGENT
      </div>

      <h3 style={{ margin: 0, fontSize: 16 }}>
        智能订单跟进中心
      </h3>

      <p
        style={{
          margin: "6px 0 12px",
          fontSize: 12,
          lineHeight: 1.7,
          color: "#64748b",
        }}
      >
        系统自动检查订单、交付归档和客户验收状态，
        生成并维护跟进任务。普通任务无需逐条审批。
      </p>

      {loading ? (
        <p style={{ fontSize: 12, color: "#64748b" }}>
          正在自动核对订单并同步任务…
        </p>
      ) : error ? (
        <div>
          <p
            role="alert"
            style={{
              fontSize: 12,
              lineHeight: 1.7,
              color: "#b91c1c",
              overflowWrap: "anywhere",
            }}
          >
            {error}
          </p>

          <button
            type="button"
            onClick={() => void loadData()}
            style={{
              minHeight: 38,
              padding: "0 13px",
              border: "1px solid #cbd5e1",
              borderRadius: 8,
              background: "#ffffff",
              color: "#334155",
              fontSize: 12,
              fontWeight: 650,
            }}
          >
            重新检查
          </button>
        </div>
      ) : followup ? (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(3, minmax(0, 1fr))",
              gap: 7,
              marginBottom: 12,
            }}
          >
            {[
              {
                label: "当前待处理",
                value: tasks.filter(
                  (task) => task.state === "open",
                ).length,
              },
              {
                label: "已完成",
                value: completedCount,
              },
              {
                label: "已暂缓",
                value: dismissedCount,
              },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  padding: 10,
                  borderRadius: 9,
                  background: "#f8fafc",
                  textAlign: "center",
                }}
              >
                <div
                  style={{
                    fontSize: 20,
                    fontWeight: 750,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {item.value}
                </div>

                <div
                  style={{
                    marginTop: 3,
                    fontSize: 10,
                    color: "#64748b",
                  }}
                >
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          {/* 运行状态与架构升级建议 */}
          <div
            style={{
              padding: 12,
              marginBottom: 12,
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              background: "#f8fafc",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <strong style={{ fontSize: 13 }}>
                AIOS 自动运行监测
              </strong>

              <span
                style={{
                  padding: "4px 8px",
                  borderRadius: 20,
                  background: "#e2e8f0",
                  color: "#334155",
                  fontSize: 10,
                  fontWeight: 700,
                }}
              >
                {runtime
                  ? runtimeRecommendationLabel(
                      runtime.recommendation,
                    )
                  : "等待运行数据"}
              </span>
            </div>

            {runtime ? (
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns:
                      "repeat(2, minmax(0, 1fr))",
                    gap: 8,
                    marginTop: 10,
                  }}
                >
                  {[
                    {
                      label: "当前运行模式",
                      value: "定时自动运行",
                    },
                    {
                      label: "近 7 天样本",
                      value: `${runtime.sampleCount} 次`,
                    },
                    {
                      label: "最近扫描订单",
                      value: `${runtime.metrics.latestOrderCount} 笔`,
                    },
                    {
                      label: "最近执行耗时",
                      value: formatDuration(
                        runtime.metrics.latestDurationMs,
                      ),
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{
                        padding: 9,
                        borderRadius: 8,
                        background: "#ffffff",
                      }}
                    >
                      <div
                        style={{
                          fontSize: 10,
                          color: "#64748b",
                        }}
                      >
                        {item.label}
                      </div>

                      <div
                        style={{
                          marginTop: 4,
                          fontSize: 13,
                          fontWeight: 700,
                          overflowWrap: "anywhere",
                        }}
                      >
                        {item.value}
                      </div>
                    </div>
                  ))}
                </div>

                {runtime.reasons.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        marginBottom: 5,
                      }}
                    >
                      系统判断依据
                    </div>

                    {runtime.reasons.map((reason, index) => (
                      <p
                        key={`${index}-${reason}`}
                        style={{
                          margin: "4px 0",
                          fontSize: 11,
                          lineHeight: 1.65,
                          color: "#475569",
                        }}
                      >
                        · {reason}
                      </p>
                    ))}
                  </div>
                ) : null}

                <div
                  style={{
                    marginTop: 10,
                    padding: 10,
                    borderRadius: 8,
                    background: "#ffffff",
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    下一步建议
                  </div>

                  <p
                    style={{
                      margin: "5px 0 0",
                      fontSize: 11,
                      lineHeight: 1.7,
                      color: "#475569",
                    }}
                  >
                    {runtime.nextAction}
                  </p>
                </div>

                <p
                  style={{
                    margin: "8px 0 0",
                    fontSize: 10,
                    lineHeight: 1.6,
                    color: "#64748b",
                  }}
                >
                  最近一次运行：
                  {runtime.latestRun
                    ? formatTime(runtime.latestRun.timestamp)
                    : "尚无记录"}
                  。系统只提出升级建议，不会自行改变运行频率或开通付费资源。
                </p>
              </>
            ) : (
              <p
                style={{
                  margin: "8px 0 0",
                  fontSize: 11,
                  lineHeight: 1.7,
                  color: "#64748b",
                }}
              >
                运行监测数据暂不可用，订单跟进功能仍可正常使用。
                后台定时任务执行并成功记录后，这里会自动显示运行评估。
              </p>
            )}
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 9,
              background: "#f8fafc",
              marginBottom: 12,
            }}
          >
            <strong style={{ fontSize: 13 }}>
              {followup.title}
            </strong>

            <p
              style={{
                margin: "6px 0 0",
                fontSize: 12,
                lineHeight: 1.7,
                color: "#475569",
              }}
            >
              {followup.reason}
            </p>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 12,
              fontSize: 11,
              color: "#64748b",
            }}
          >
            <span>
              归档版本：{followup.archiveCount}
            </span>

            <span>
              客户链接：
              {followup.hasActiveCustomerLink
                ? "有效"
                : "无有效链接"}
            </span>

            <span>
              客户验收：
              {followup.customerAccepted === true
                ? "已确认"
                : followup.customerAccepted === false
                  ? "尚未确认"
                  : "未记录"}
            </span>
          </div>

          {openTask ? (
            <div
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: 10,
                padding: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <strong style={{ fontSize: 13 }}>
                  当前自动任务
                </strong>

                <span
                  style={{
                    fontSize: 10,
                    color: "#475569",
                    background: "#f1f5f9",
                    padding: "4px 7px",
                    borderRadius: 20,
                  }}
                >
                  待处理
                </span>
              </div>

              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  lineHeight: 1.6,
                }}
              >
                {openTask.title}
              </div>

              <p
                style={{
                  margin: "6px 0 10px",
                  fontSize: 12,
                  lineHeight: 1.7,
                  color: "#475569",
                }}
              >
                {openTask.reason}
              </p>

              {openTask.canContactCustomer &&
              openTask.draft ? (
                <>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      marginBottom: 6,
                    }}
                  >
                    客户沟通草稿
                  </div>

                  <div
                    style={{
                      padding: 11,
                      border: "1px solid #e2e8f0",
                      borderRadius: 8,
                      background: "#ffffff",
                      fontSize: 12,
                      lineHeight: 1.85,
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {openTask.draft}
                  </div>

                  <button
                    type="button"
                    onClick={() => void copyDraft()}
                    style={{
                      width: "100%",
                      minHeight: 39,
                      marginTop: 8,
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      background: "#f8fafc",
                      color: "#0f172a",
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {copied
                      ? "已复制沟通草稿"
                      : "复制客户沟通草稿"}
                  </button>
                </>
              ) : null}

              <div style={{ marginTop: 12 }}>
                <label
                  htmlFor="space-followup-outcome"
                  style={{
                    display: "block",
                    fontSize: 11,
                    fontWeight: 650,
                    color: "#475569",
                    marginBottom: 5,
                  }}
                >
                  处理结果备注（选填）
                </label>

                <textarea
                  id="space-followup-outcome"
                  value={outcomeNote}
                  onChange={(event) =>
                    setOutcomeNote(event.target.value)
                  }
                  rows={2}
                  maxLength={500}
                  placeholder="例如：已补齐资料；已复制并发送消息；客户暂时不需要调整。"
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: 10,
                    border: "1px solid #cbd5e1",
                    borderRadius: 8,
                    fontSize: 12,
                    lineHeight: 1.6,
                    resize: "vertical",
                  }}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 8,
                  marginTop: 10,
                }}
              >
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void updateTask("complete")}
                  style={{
                    minHeight: 42,
                    border: "none",
                    borderRadius: 8,
                    background: "#0f172a",
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 700,
                    opacity: saving ? 0.6 : 1,
                  }}
                >
                  {saving ? "保存中…" : "标记已处理"}
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void updateTask("dismiss")}
                  style={{
                    minHeight: 42,
                    border: "1px solid #cbd5e1",
                    borderRadius: 8,
                    background: "#ffffff",
                    color: "#475569",
                    fontSize: 12,
                    fontWeight: 650,
                    opacity: saving ? 0.6 : 1,
                  }}
                >
                  暂时不处理
                </button>
              </div>

              <p
                style={{
                  margin: "8px 0 0",
                  fontSize: 10,
                  lineHeight: 1.6,
                  color: "#64748b",
                }}
              >
                标记已处理只记录内部任务结果，
                不会自动代表客户验收或付款。
              </p>
            </div>
          ) : (
            <div
              style={{
                padding: 13,
                borderRadius: 9,
                background: "#f8fafc",
                fontSize: 12,
                lineHeight: 1.7,
                color: "#475569",
              }}
            >
              {followup.customerAccepted
                ? "客户已确认验收。系统已自动关闭相关跟进任务。"
                : "当前没有待处理任务。系统会在订单状态变化后自动更新任务。"}
            </div>
          )}

          {tasks.length > 0 ? (
            <details style={{ marginTop: 12 }}>
              <summary
                style={{
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 650,
                  color: "#475569",
                }}
              >
                查看历史任务（{tasks.length}）
              </summary>

              <div
                style={{
                  display: "grid",
                  gap: 7,
                  marginTop: 9,
                }}
              >
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    style={{
                      padding: 9,
                      border: "1px solid #e2e8f0",
                      borderRadius: 8,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <strong
                        style={{
                          fontSize: 11,
                          lineHeight: 1.5,
                        }}
                      >
                        {task.title}
                      </strong>

                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: 10,
                          color: "#64748b",
                        }}
                      >
                        {taskStateLabel(task.state)}
                      </span>
                    </div>

                    {task.outcomeNote ? (
                      <p
                        style={{
                          margin: "5px 0 0",
                          fontSize: 10,
                          lineHeight: 1.6,
                          color: "#64748b",
                        }}
                      >
                        记录：{task.outcomeNote}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <button
            type="button"
            onClick={() => void loadData()}
            style={{
              width: "100%",
              minHeight: 36,
              marginTop: 12,
              border: "1px solid #e2e8f0",
              borderRadius: 8,
              background: "#ffffff",
              color: "#475569",
              fontSize: 11,
              fontWeight: 650,
            }}
          >
            重新核对并同步任务
          </button>
        </>
      ) : null}
    </section>
  );
}

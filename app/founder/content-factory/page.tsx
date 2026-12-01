"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "@/components/i18n/LanguageProvider";

type Locale = "en" | "zh-CN" | "ja";

interface ContentFactoryProject {
  id: string;
  ownerId: string;
  title: string;
  businessType: string;
  platform: string;
  goal: string;
  productDescription: string;
  audience: string;
  style: string;
  durationSeconds: number;
  aspectRatio: string;
  language: string;
  budgetRange: string;
  status: "draft" | "submitted";
  createdAt: number;
  updatedAt: number;
}

interface FounderProjectsResponse {
  success: boolean;
  founder?: boolean;
  projects?: ContentFactoryProject[];
  total?: number;
  storage?: {
    mode?: string;
    workspaceId?: string;
  };
  error?: string;
  code?: string;
}

const STORAGE_KEY = "aios-founder-access-key";
const ENDPOINT = "/api/founder/content-factory";

const copy: Record<Locale, Record<string, string>> = {
  "zh-CN": {
    eyebrow: "C172.1 · FOUNDER ONLY",
    title: "Content Factory 项目总览",
    subtitle: "查看所有客户会话创建的项目。此页面只读，不会触发媒体生成、付款或交付。",
    back: "返回 Founder Console",
    refresh: "刷新项目",
    refreshing: "刷新中...",
    logout: "退出 Founder",
    loginTitle: "Founder 授权",
    loginDetail: "请输入 Founder Access Key。若已从 Founder Console 登录，此页面会自动复用当前浏览器会话中的授权。",
    key: "Founder Access Key",
    keyPlaceholder: "输入 Founder Access Key",
    login: "验证并进入",
    loading: "正在读取项目...",
    total: "项目总数",
    storage: "存储模式",
    empty: "目前没有客户项目。",
    emptyDetail: "客户在 /content-factory 创建项目后，记录会显示在这里。",
    draft: "草稿",
    submitted: "已提交",
    created: "创建时间",
    updated: "更新时间",
    business: "业务类型",
    platform: "目标平台",
    goal: "目标",
    audience: "目标受众",
    style: "视觉风格",
    duration: "时长",
    ratio: "画面比例",
    language: "语言",
    budget: "预算范围",
    description: "产品 / 服务说明",
    authFailed: "Founder 验证失败，请检查访问密钥。",
    genericError: "读取项目失败，请稍后重试。",
    required: "请输入 Founder Access Key。"
  },
  en: {
    eyebrow: "C172.1 · FOUNDER ONLY",
    title: "Content Factory Projects",
    subtitle: "Read-only overview of projects created by customer sessions. No media generation, payment, or delivery is triggered here.",
    back: "Back to Founder Console",
    refresh: "Refresh projects",
    refreshing: "Refreshing...",
    logout: "Log out",
    loginTitle: "Founder authorization",
    loginDetail: "Enter the Founder Access Key. If you signed in through Founder Console, this page reuses the current browser session.",
    key: "Founder Access Key",
    keyPlaceholder: "Enter Founder Access Key",
    login: "Verify and continue",
    loading: "Loading projects...",
    total: "Total projects",
    storage: "Storage mode",
    empty: "There are no customer projects yet.",
    emptyDetail: "Projects created at /content-factory will appear here.",
    draft: "Draft",
    submitted: "Submitted",
    created: "Created",
    updated: "Updated",
    business: "Business type",
    platform: "Platform",
    goal: "Goal",
    audience: "Audience",
    style: "Style",
    duration: "Duration",
    ratio: "Aspect ratio",
    language: "Language",
    budget: "Budget range",
    description: "Product / service description",
    authFailed: "Founder authorization failed. Check the access key.",
    genericError: "Could not load projects. Please try again.",
    required: "Enter the Founder Access Key."
  },
  ja: {
    eyebrow: "C172.1 · FOUNDER ONLY",
    title: "Content Factory プロジェクト一覧",
    subtitle: "顧客セッションが作成したプロジェクトの読み取り専用一覧です。メディア生成、支払い、納品は実行しません。",
    back: "Founder Console に戻る",
    refresh: "プロジェクトを更新",
    refreshing: "更新中...",
    logout: "ログアウト",
    loginTitle: "Founder 認証",
    loginDetail: "Founder Access Key を入力してください。Founder Console でログイン済みの場合、このブラウザーセッションの認証情報を再利用します。",
    key: "Founder Access Key",
    keyPlaceholder: "Founder Access Key を入力",
    login: "認証して続行",
    loading: "プロジェクトを読み込み中...",
    total: "プロジェクト総数",
    storage: "ストレージ",
    empty: "顧客プロジェクトはまだありません。",
    emptyDetail: "/content-factory で作成されたプロジェクトがここに表示されます。",
    draft: "下書き",
    submitted: "送信済み",
    created: "作成日時",
    updated: "更新日時",
    business: "業種",
    platform: "プラットフォーム",
    goal: "目的",
    audience: "対象顧客",
    style: "スタイル",
    duration: "動画時間",
    ratio: "画面比率",
    language: "言語",
    budget: "予算範囲",
    description: "商品 / サービス説明",
    authFailed: "Founder 認証に失敗しました。アクセスキーを確認してください。",
    genericError: "プロジェクトを読み込めませんでした。再試行してください。",
    required: "Founder Access Key を入力してください。"
  }
};

const panelStyle: React.CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 16,
  padding: 18,
  boxShadow: "0 8px 24px rgba(15, 23, 42, 0.04)"
};

const labelStyle: React.CSSProperties = {
  color: "#64748b",
  fontSize: 11,
  fontWeight: 800,
  letterSpacing: "0.04em",
  textTransform: "uppercase"
};

function dateLabel(value: number, locale: string): string {
  if (!Number.isFinite(value) || value <= 0) return "-";

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

export default function FounderContentFactoryPage() {
  const { locale } = useLanguage();
  const t = copy[locale as Locale] || copy["zh-CN"];

  const [accessKey, setAccessKey] = useState("");
  const [authenticated, setAuthenticated] = useState(false);
  const [projects, setProjects] = useState<ContentFactoryProject[]>([]);
  const [storageMode, setStorageMode] = useState("-");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadProjects = useCallback(async (candidateKey: string) => {
    const key = candidateKey.trim();

    if (!key) {
      setError(t.required);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const response = await fetch(ENDPOINT, {
        method: "GET",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${key}`
        }
      });

      const data = (await response.json()) as FounderProjectsResponse;

      if (!response.ok || !data.success || data.founder !== true) {
        if (response.status === 401 || response.status === 503) {
          window.sessionStorage.removeItem(STORAGE_KEY);
          setAuthenticated(false);
        }

        throw new Error(
          response.status === 401
            ? t.authFailed
            : data.error || t.genericError
        );
      }

      window.sessionStorage.setItem(STORAGE_KEY, key);
      setAccessKey(key);
      setProjects(Array.isArray(data.projects) ? data.projects : []);
      setStorageMode(data.storage?.mode || "-");
      setAuthenticated(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t.genericError
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const storedKey = window.sessionStorage.getItem(STORAGE_KEY) || "";

    if (storedKey) {
      setAccessKey(storedKey);
      void loadProjects(storedKey);
    }
  }, [loadProjects]);

  function logout() {
    window.sessionStorage.removeItem(STORAGE_KEY);
    setAccessKey("");
    setProjects([]);
    setStorageMode("-");
    setAuthenticated(false);
    setError("");
  }

  const formattedLocale =
    locale === "ja" ? "ja-JP" :
    locale === "en" ? "en-US" :
    "zh-CN";

  return (
    <main style={{
      minHeight: "100vh",
      padding: "24px 16px 56px",
      background: "#f1f5f9",
      color: "#0f172a",
      boxSizing: "border-box"
    }}>
      <div style={{
        width: "100%",
        maxWidth: 1080,
        margin: "0 auto"
      }}>
        <header style={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 14,
          flexWrap: "wrap",
          marginBottom: 20
        }}>
          <div>
            <div style={{
              color: "#2563eb",
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: "0.14em"
            }}>
              {t.eyebrow}
            </div>

            <h1 style={{
              margin: "8px 0 6px",
              fontSize: 28,
              lineHeight: 1.2
            }}>
              {t.title}
            </h1>

            <p style={{
              maxWidth: 720,
              margin: 0,
              color: "#64748b",
              fontSize: 13,
              lineHeight: 1.7
            }}>
              {t.subtitle}
            </p>
          </div>

          <Link href="/founder" style={{
            color: "#1d4ed8",
            textDecoration: "none",
            fontSize: 13,
            fontWeight: 800,
            padding: "10px 12px",
            border: "1px solid #bfdbfe",
            borderRadius: 10,
            background: "#eff6ff"
          }}>
            {t.back}
          </Link>
        </header>

        {!authenticated ? (
          <section style={{
            ...panelStyle,
            maxWidth: 520,
            margin: "32px auto"
          }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 20 }}>
              {t.loginTitle}
            </h2>

            <p style={{
              color: "#64748b",
              fontSize: 13,
              lineHeight: 1.7
            }}>
              {t.loginDetail}
            </p>

            <label style={{ display: "block", marginTop: 18 }}>
              <span style={labelStyle}>{t.key}</span>

              <input
                type="password"
                autoComplete="current-password"
                value={accessKey}
                onChange={(event) => setAccessKey(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    void loadProjects(accessKey);
                  }
                }}
                placeholder={t.keyPlaceholder}
                style={{
                  display: "block",
                  width: "100%",
                  boxSizing: "border-box",
                  marginTop: 8,
                  padding: "13px 12px",
                  border: "1px solid #cbd5e1",
                  borderRadius: 10,
                  fontSize: 15
                }}
              />
            </label>

            {error ? (
              <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>
                {error}
              </p>
            ) : null}

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadProjects(accessKey)}
              style={{
                width: "100%",
                marginTop: 16,
                padding: 13,
                border: 0,
                borderRadius: 10,
                background: loading ? "#94a3b8" : "#1d4ed8",
                color: "#fff",
                fontWeight: 800
              }}
            >
              {loading ? t.loading : t.login}
            </button>
          </section>
        ) : (
          <>
            <section style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 12,
              marginBottom: 18
            }}>
              <div style={panelStyle}>
                <div style={labelStyle}>{t.total}</div>
                <div style={{
                  marginTop: 8,
                  fontSize: 30,
                  fontWeight: 900
                }}>
                  {projects.length}
                </div>
              </div>

              <div style={panelStyle}>
                <div style={labelStyle}>{t.storage}</div>
                <div style={{
                  marginTop: 8,
                  fontSize: 22,
                  fontWeight: 850
                }}>
                  {storageMode}
                </div>
              </div>

              <div style={{
                ...panelStyle,
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: 8,
                flexWrap: "wrap"
              }}>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadProjects(accessKey)}
                  style={{
                    padding: "11px 13px",
                    border: 0,
                    borderRadius: 9,
                    background: "#1d4ed8",
                    color: "#fff",
                    fontWeight: 800
                  }}
                >
                  {loading ? t.refreshing : t.refresh}
                </button>

                <button
                  type="button"
                  onClick={logout}
                  style={{
                    padding: "11px 13px",
                    border: "1px solid #cbd5e1",
                    borderRadius: 9,
                    background: "#fff",
                    color: "#334155",
                    fontWeight: 800
                  }}
                >
                  {t.logout}
                </button>
              </div>
            </section>

            {error ? (
              <p role="alert" style={{ color: "#b91c1c", fontSize: 13 }}>
                {error}
              </p>
            ) : null}

            {projects.length === 0 ? (
              <section style={{
                ...panelStyle,
                textAlign: "center",
                padding: "42px 18px"
              }}>
                <div style={{ fontSize: 28 }}>📁</div>
                <h2 style={{ margin: "12px 0 6px", fontSize: 18 }}>
                  {t.empty}
                </h2>
                <p style={{
                  margin: 0,
                  color: "#64748b",
                  fontSize: 13
                }}>
                  {t.emptyDetail}
                </p>
              </section>
            ) : (
              <section style={{ display: "grid", gap: 14 }}>
                {projects.map((project) => (
                  <article key={project.id} style={panelStyle}>
                    <div style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 12,
                      flexWrap: "wrap"
                    }}>
                      <div style={{
                        minWidth: 0,
                        flex: "1 1 260px"
                      }}>
                        <h2 style={{
                          margin: "0 0 7px",
                          fontSize: 19,
                          overflowWrap: "anywhere"
                        }}>
                          {project.title}
                        </h2>

                        <div style={{
                          color: "#64748b",
                          fontSize: 11,
                          overflowWrap: "anywhere"
                        }}>
                          {project.id}
                        </div>
                      </div>

                      <span style={{
                        display: "inline-flex",
                        padding: "6px 10px",
                        borderRadius: 999,
                        background: project.status === "submitted" ? "#dcfce7" : "#fef3c7",
                        color: project.status === "submitted" ? "#166534" : "#92400e",
                        fontSize: 11,
                        fontWeight: 850
                      }}>
                        {project.status === "submitted" ? t.submitted : t.draft}
                      </span>
                    </div>

                    <div style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
                      gap: 12,
                      marginTop: 16
                    }}>
                      {[
                        [t.business, project.businessType],
                        [t.platform, project.platform],
                        [t.goal, project.goal],
                        [t.audience, project.audience || "-"],
                        [t.style, project.style],
                        [t.duration, `${project.durationSeconds}s`],
                        [t.ratio, project.aspectRatio],
                        [t.language, project.language],
                        [t.budget, project.budgetRange]
                      ].map(([label, value]) => (
                        <div key={label}>
                          <div style={labelStyle}>{label}</div>
                          <div style={{
                            marginTop: 5,
                            fontSize: 13,
                            fontWeight: 650,
                            overflowWrap: "anywhere"
                          }}>
                            {value}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div style={{
                      marginTop: 16,
                      padding: 13,
                      borderRadius: 10,
                      background: "#f8fafc"
                    }}>
                      <div style={labelStyle}>{t.description}</div>
                      <p style={{
                        margin: "6px 0 0",
                        fontSize: 13,
                        lineHeight: 1.7,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere"
                      }}>
                        {project.productDescription}
                      </p>
                    </div>

                    <div style={{
                      display: "flex",
                      gap: 16,
                      flexWrap: "wrap",
                      marginTop: 14,
                      color: "#64748b",
                      fontSize: 11
                    }}>
                      <span>
                        {t.created}: {dateLabel(project.createdAt, formattedLocale)}
                      </span>
                      <span>
                        {t.updated}: {dateLabel(project.updatedAt, formattedLocale)}
                      </span>
                    </div>
                  </article>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}

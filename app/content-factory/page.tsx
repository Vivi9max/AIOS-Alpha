"use client";

import Link from "next/link";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

type Project = {
  id: string;
  title: string;
  businessType: string;
  platform: string;
  goal: string;
  productDescription: string;
  audience: string;
  style: string;
  durationSeconds: number;
  aspectRatio: "9:16" | "16:9" | "1:1";
  language: "zh-CN" | "en" | "ja";
  budgetRange: string;
  status: "draft" | "submitted";
  createdAt: number;
  updatedAt: number;
};

const initialForm = {
  title: "",
  businessType: "Home improvement",
  platform: "抖音 / TikTok",
  goal: "获客转化",
  productDescription: "",
  audience: "",
  style: "真实质感、商业广告",
  durationSeconds: 30,
  aspectRatio: "9:16" as const,
  language: "zh-CN" as const,
  budgetRange: "待沟通",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "12px 13px",
  border: "1px solid #d5dbe5",
  borderRadius: 10,
  background: "#fff",
  color: "#172033",
  fontSize: 15,
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 13,
  fontWeight: 650,
  marginBottom: 7,
  color: "#344054",
};

type StoryboardScene = {
  id?: string;
  title?: string;
  description?: string;
  narration?: string;
  visualPrompt?: string;
  videoPrompt?: string;
  durationSeconds?: number;
};

type ProductionPlan = {
  storyboard?: StoryboardScene[];
  scenes?: StoryboardScene[];
  warnings?: string[];
  summary?: string;
  [key: string]: unknown;
};

type PlanState = {
  status: "idle" | "loading" | "success" | "error";
  plan?: ProductionPlan;
  error?: string;
};

type RenderAsset = {
  url?: string;
  assetUrl?: string;
  type?: string;
  kind?: string;
  mimeType?: string;
  [key: string]: unknown;
};

type RenderState = {
  status: "idle" | "loading" | "success" | "error";
  videoUrl?: string;
  error?: string;
};

type ProjectAsset = {
  id: string;
  projectId: string;
  kind: "image" | "video" | "voice" | "music";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  createdAt: number;
};

type AssetState = {
  status: "idle" | "loading" | "uploading" | "success" | "error";
  assets: ProjectAsset[];
  uploading?: boolean;
  progressLabel?: string;
  error?: string;
};

function extractVideoAssetUrl(
  data: Record<string, unknown>,
): string {
  const candidates: unknown[] = [];
  const visited = new Set<object>();

  const collect = (value: unknown) => {
    if (!value || typeof value !== "object") {
      return;
    }

    if (visited.has(value)) {
      return;
    }

    visited.add(value);

    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }

    const record = value as Record<string, unknown>;
    candidates.push(record);

    const nestedKeys = [
      "assets",
      "outputs",
      "data",
      "result",
      "render",
      "outputAsset",
      "asset",
    ];

    for (const key of nestedKeys) {
      collect(record[key]);
    }
  };

  collect(data);

  for (const candidate of candidates) {
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      Array.isArray(candidate)
    ) {
      continue;
    }

    const record = candidate as RenderAsset;

    const kind = String(
      record.type ||
      record.kind ||
      record.mimeType ||
      "",
    ).toLowerCase();

    const isVideo =
      kind.includes("video") ||
      kind.includes("mp4") ||
      kind.includes("webm");

    const rawUrl =
      typeof record.url === "string"
        ? record.url
        : typeof record.assetUrl === "string"
          ? record.assetUrl
          : "";

    if (!isVideo || !rawUrl || typeof window === "undefined") {
      continue;
    }

    try {
      const parsed = new URL(
        rawUrl,
        window.location.origin,
      );

      if (
        parsed.origin !== window.location.origin ||
        parsed.pathname !== "/api/media" ||
        !parsed.searchParams.get("assetId")
      ) {
        continue;
      }

      return `${parsed.pathname}${parsed.search}`;
    } catch {
      continue;
    }
  }

  return "";
}

function extractScenes(
  plan: ProductionPlan | undefined,
): StoryboardScene[] {
  if (!plan) {
    return [];
  }

  if (Array.isArray(plan.storyboard)) {
    return plan.storyboard;
  }

  if (Array.isArray(plan.scenes)) {
    return plan.scenes;
  }

  return [];
}

function extractWarnings(
  plan: ProductionPlan | undefined,
): string[] {
  if (!plan) {
    return [];
  }

  if (Array.isArray(plan.warnings)) {
    return plan.warnings.filter(
      (item): item is string =>
        typeof item === "string",
    );
  }

  return [];
}

export default function ContentFactoryPage() {
  const [form, setForm] =
    useState(initialForm);

  const [projects, setProjects] =
    useState<Project[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState("");

  const [notice, setNotice] =
    useState("");

  const [plans, setPlans] =
    useState<Record<string, PlanState>>({});

  const [renders, setRenders] =
    useState<Record<string, RenderState>>({});

  const [assets, setAssets] =
    useState<Record<string, AssetState>>({});

  const refresh = useCallback(
    async () => {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          "/api/content-factory/projects",
          {
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.error || "项目读取失败",
          );
        }

        setProjects(data.projects || []);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "项目读取失败",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function update<
    K extends keyof typeof initialForm
  >(
    key: K,
    value: (typeof initialForm)[K],
  ) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  async function createProject(
    submit: boolean,
  ) {
    if (
      !form.title.trim() ||
      !form.productDescription.trim()
    ) {
      setError(
        "请填写项目名称和产品 / 服务介绍。",
      );
      return;
    }

    setSaving(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        "/api/content-factory/projects",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...form,
            status: submit
              ? "submitted"
              : "draft",
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "项目创建失败",
        );
      }

      setNotice(
        submit
          ? "需求已提交，项目已保存。"
          : "草稿项目已保存。",
      );

      setForm(initialForm);

      await refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "项目创建失败",
      );
    } finally {
      setSaving(false);
    }
  }

  async function planProject(
    project: Project,
  ) {
    setPlans((current) => ({
      ...current,
      [project.id]: {
        status: "loading",
      },
    }));

    try {
      const promptParts = [
        project.productDescription,
        project.audience
          ? `目标受众：${project.audience}`
          : "",
        project.goal
          ? `视频目标：${project.goal}`
          : "",
        project.businessType
          ? `行业：${project.businessType}`
          : "",
      ].filter(
        (part) => part.trim().length > 0,
      );

      const response = await fetch(
        "/api/media",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            operation: "plan",
            projectId: project.id,
            prompt: promptParts.join("\n"),
            title: project.title,
            description:
              project.productDescription,
            language: project.language,
            aspectRatio: project.aspectRatio,
            targetPlatform: project.platform,
            durationSeconds:
              project.durationSeconds,
            style: project.style,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(
          data.error || "制作规划生成失败",
        );
      }

      const plan: ProductionPlan =
        (data.plan as ProductionPlan) ||
        (data.data as ProductionPlan) ||
        (data.result as ProductionPlan) ||
        (data as ProductionPlan);

      setPlans((current) => ({
        ...current,
        [project.id]: {
          status: "success",
          plan,
        },
      }));
    } catch (err) {
      setPlans((current) => ({
        ...current,
        [project.id]: {
          status: "error",
          error:
            err instanceof Error
              ? err.message
              : "制作规划生成失败",
        },
      }));
    }
  }

  async function renderProject(
    project: Project,
  ) {
    if (renders[project.id]?.status === "loading") {
      return;
    }

    const confirmed = window.confirm(
      [
        "确认一键生成成片？",
        "",
        "此操作会调用已配置的真实媒体供应商生成素材并渲染最终视频。",
        "已配置的媒体供应商可能会按实际使用量收费。",
        "实际费用由供应商决定，AIOS 不会伪造或承诺任何价格估算。",
        "",
        "点击“确定”表示你授权本次付费生成。",
      ].join("\n"),
    );

    if (!confirmed) {
      return;
    }

    setRenders((current) => ({
      ...current,
      [project.id]: {
        status: "loading",
      },
    }));

    try {
      const promptParts = [
        project.productDescription,
        project.audience
          ? `目标受众：${project.audience}`
          : "",
        project.goal
          ? `视频目标：${project.goal}`
          : "",
        project.businessType
          ? `行业：${project.businessType}`
          : "",
      ].filter(
        (part) => part.trim().length > 0,
      );

      const response = await fetch(
        "/api/media",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            operation: "render",
            projectId: project.id,
            paidConsent: true,
            prompt: promptParts.join("\n"),
            title: project.title,
            description:
              project.productDescription,
            language: project.language,
            aspectRatio: project.aspectRatio,
            targetPlatform: project.platform,
            durationSeconds:
              project.durationSeconds,
            style: project.style,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(
          data.error ||
            (data.code ===
            "MEDIA_PAID_CONSENT_REQUIRED"
              ? "需要明确授权付费生成后才能继续。"
              : "成片生成失败"),
        );
      }

      const videoUrl = extractVideoAssetUrl(
        data as Record<string, unknown>,
      );

      if (!videoUrl) {
        throw new Error(
          "成片生成未返回可用的持久化视频资产。",
        );
      }

      setRenders((current) => ({
        ...current,
        [project.id]: {
          status: "success",
          videoUrl,
        },
      }));
    } catch (err) {
      setRenders((current) => ({
        ...current,
        [project.id]: {
          status: "error",
          error:
            err instanceof Error
              ? err.message
              : "成片生成失败",
        },
      }));
    }
  }

  const loadAssets = useCallback(
    async (projectId: string) => {
      setAssets((current) => ({
        ...current,
        [projectId]: {
          status: "loading",
          assets: current[projectId]?.assets || [],
        },
      }));

      try {
        const response = await fetch(
          `/api/content-factory/projects/${encodeURIComponent(
            projectId,
          )}/assets`,
          {
            cache: "no-store",
          },
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(
            data.error || "素材读取失败",
          );
        }

        const list: ProjectAsset[] = Array.isArray(
          data.assets,
        )
          ? (data.assets as ProjectAsset[])
          : [];

        setAssets((current) => ({
          ...current,
          [projectId]: {
            status: "success",
            assets: list,
          },
        }));
      } catch (err) {
        setAssets((current) => ({
          ...current,
          [projectId]: {
            status: "error",
            assets: current[projectId]?.assets || [],
            error:
              err instanceof Error
                ? err.message
                : "素材读取失败",
          },
        }));
      }
    },
    [],
  );

  async function uploadAsset(
    project: Project,
    file: File,
    kind: ProjectAsset["kind"],
  ) {
    setAssets((current) => ({
      ...current,
      [project.id]: {
        status: "uploading",
        assets: current[project.id]?.assets || [],
        uploading: true,
        progressLabel: `正在上传 ${file.name}…`,
      },
    }));

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("kind", kind);

      const response = await fetch(
        `/api/content-factory/projects/${encodeURIComponent(
          project.id,
        )}/assets`,
        {
          method: "POST",
          body: formData,
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "素材上传失败",
        );
      }

      const asset = data.asset as ProjectAsset | undefined;

      setAssets((current) => {
        const existing =
          current[project.id]?.assets || [];
        const nextAssets =
          asset &&
          typeof asset.id === "string"
            ? [...existing, asset]
            : existing;

        return {
          ...current,
          [project.id]: {
            status: "success",
            assets: nextAssets,
            uploading: false,
          },
        };
      });
    } catch (err) {
      setAssets((current) => ({
        ...current,
        [project.id]: {
          status: "error",
          assets: current[project.id]?.assets || [],
          uploading: false,
          error:
            err instanceof Error
              ? err.message
              : "素材上传失败",
        },
      }));
    }
  }

  async function removeAsset(
    projectId: string,
    assetId: string,
  ) {
    try {
      const response = await fetch(
        `/api/content-factory/projects/${encodeURIComponent(
          projectId,
        )}/assets?assetId=${encodeURIComponent(assetId)}`,
        {
          method: "DELETE",
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "素材删除失败",
        );
      }

      setAssets((current) => {
        const existing =
          current[projectId]?.assets || [];

        return {
          ...current,
          [projectId]: {
            status: "success",
            assets: existing.filter(
              (item) => item.id !== assetId,
            ),
          },
        };
      });
    } catch (err) {
      setAssets((current) => ({
        ...current,
        [projectId]: {
          status: "error",
          assets: current[projectId]?.assets || [],
          error:
            err instanceof Error
              ? err.message
              : "素材删除失败",
        },
      }));
    }
  }

  async function renderLocalProject(
    project: Project,
  ) {
    if (renders[project.id]?.status === "loading") {
      return;
    }

    const projectAssets =
      assets[project.id]?.assets || [];

    const visualAssets = projectAssets.filter(
      (asset) =>
        asset.kind === "image" ||
        asset.kind === "video",
    );

    if (visualAssets.length === 0) {
      setRenders((current) => ({
        ...current,
        [project.id]: {
          status: "error",
          error:
            "请先上传至少一张图片或一段视频素材，再使用本地素材渲染。",
        },
      }));
      return;
    }

    setRenders((current) => ({
      ...current,
      [project.id]: {
        status: "loading",
      },
    }));

    try {
      const response = await fetch(
        "/api/media",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            operation: "render",
            mode: "local-assets",
            projectId: project.id,
            paidConsent: false,
            assetIds: projectAssets.map(
              (asset) => asset.id,
            ),
            language: project.language,
            aspectRatio: project.aspectRatio,
            targetPlatform: project.platform,
            durationSeconds:
              project.durationSeconds,
            style: project.style,
            title: project.title,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(
          data.error || "本地素材成片生成失败",
        );
      }

      const videoUrl = extractVideoAssetUrl(
        data as Record<string, unknown>,
      );

      if (!videoUrl) {
        throw new Error(
          "成片生成未返回可用的持久化视频资产。",
        );
      }

      setRenders((current) => ({
        ...current,
        [project.id]: {
          status: "success",
          videoUrl,
        },
      }));
    } catch (err) {
      setRenders((current) => ({
        ...current,
        [project.id]: {
          status: "error",
          error:
            err instanceof Error
              ? err.message
              : "本地素材成片生成失败",
        },
      }));
    }
  }

  async function removeProject(
    id: string,
  ) {
    if (
      !window.confirm(
        "确定删除这个项目吗？此操作不可撤销。",
      )
    ) {
      return;
    }

    try {
      const response = await fetch(
        `/api/content-factory/projects?id=${encodeURIComponent(id)}`,
        {
          method: "DELETE",
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "删除失败",
        );
      }

      await refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "删除失败",
      );
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#f5f7fb",
        color: "#182230",
        padding: "28px 16px 56px",
      }}
    >
      <div
        style={{
          maxWidth: 960,
          margin: "0 auto",
        }}
      >
        <header
          style={{
            marginBottom: 26,
          }}
        >
          <nav
            aria-label="Main navigation"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 22,
            }}
          >
            <Link
              href="/"
              prefetch={false}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 13px",
                border: "1px solid #d0d5dd",
                borderRadius: 10,
                background: "#fff",
                color: "#344054",
                fontSize: 14,
                fontWeight: 650,
                textDecoration: "none",
              }}
            >
              <span aria-hidden="true">⌂</span>
              返回 AIOS 首页
            </Link>

            <Link
              href="/workspace"
              prefetch={false}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 13px",
                border: "1px solid #d0d5dd",
                borderRadius: 10,
                background: "#fff",
                color: "#344054",
                fontSize: 14,
                fontWeight: 650,
                textDecoration: "none",
              }}
            >
              ← AIOS Global 工作区
            </Link>

            <Link
              href="/cn"
              prefetch={false}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "9px 13px",
                border: "1px solid #d0d5dd",
                borderRadius: 10,
                background: "#fff",
                color: "#344054",
                fontSize: 14,
                fontWeight: 650,
                textDecoration: "none",
              }}
            >
              ◉ AIOS CN 中国工作区
            </Link>
          </nav>
          
          <p
            style={{
              color: "#475467",
              fontSize: 12,
              letterSpacing: 1.5,
              fontWeight: 700,
            }}
          >
            AIOS ALPHA · CREATIVE WORKSPACE
          </p>

          <h1
            style={{
              fontSize: "clamp(28px, 6vw, 40px)",
              lineHeight: 1.12,
              margin: "8px 0 10px",
            }}
          >
            AI Content Factory
          </h1>

          <p
            style={{
              color: "#667085",
              lineHeight: 1.65,
              margin: 0,
            }}
          >
            创建商业视频制作项目，提交需求并管理项目记录。
            你可以上传自有图片、视频、配音与音乐素材，
            并使用“用本地素材渲染”在不调用任何付费 API 的情况下生成真实 MP4。
          </p>
        </header>

        <section
          style={{
            background: "#fff",
            border: "1px solid #e4e7ec",
            borderRadius: 18,
            padding: 20,
            marginBottom: 22,
          }}
        >
          <h2
            style={{
              fontSize: 20,
              margin: "0 0 18px",
            }}
          >
            创建制作需求
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
              gap: 15,
            }}
          >
            <label>
              <span style={labelStyle}>
                项目名称 *
              </span>

              <input
                style={inputStyle}
                value={form.title}
                maxLength={100}
                onChange={(event) =>
                  update("title", event.target.value)
                }
                placeholder="例如：深圳家装获客短视频"
              />
            </label>

            <label>
              <span style={labelStyle}>
                行业 / 业务类型
              </span>

              <input
                style={inputStyle}
                value={form.businessType}
                maxLength={80}
                onChange={(event) =>
                  update(
                    "businessType",
                    event.target.value,
                  )
                }
              />
            </label>

            <label>
              <span style={labelStyle}>
                发布平台
              </span>

              <input
                style={inputStyle}
                value={form.platform}
                maxLength={80}
                onChange={(event) =>
                  update(
                    "platform",
                    event.target.value,
                  )
                }
              />
            </label>

            <label>
              <span style={labelStyle}>
                视频目标
              </span>

              <input
                style={inputStyle}
                value={form.goal}
                maxLength={120}
                onChange={(event) =>
                  update("goal", event.target.value)
                }
              />
            </label>

            <label
              style={{
                gridColumn: "1 / -1",
              }}
            >
              <span style={labelStyle}>
                产品 / 服务介绍 *
              </span>

              <textarea
                style={{
                  ...inputStyle,
                  minHeight: 100,
                  resize: "vertical",
                }}
                value={form.productDescription}
                maxLength={3000}
                onChange={(event) =>
                  update(
                    "productDescription",
                    event.target.value,
                  )
                }
                placeholder="介绍产品特点、服务内容、核心卖点、价格或优惠信息。"
              />
            </label>

            <label>
              <span style={labelStyle}>
                目标受众
              </span>

              <input
                style={inputStyle}
                value={form.audience}
                maxLength={300}
                onChange={(event) =>
                  update(
                    "audience",
                    event.target.value,
                  )
                }
                placeholder="例如：深圳准备装修的业主"
              />
            </label>

            <label>
              <span style={labelStyle}>
                视觉风格
              </span>

              <input
                style={inputStyle}
                value={form.style}
                maxLength={200}
                onChange={(event) =>
                  update("style", event.target.value)
                }
              />
            </label>

            <label>
              <span style={labelStyle}>
                视频时长
              </span>

              <select
                style={inputStyle}
                value={form.durationSeconds}
                onChange={(event) =>
                  update(
                    "durationSeconds",
                    Number(event.target.value) as
                      | 15
                      | 30
                      | 45
                      | 60,
                  )
                }
              >
                {[15, 30, 45, 60].map((number) => (
                  <option
                    key={number}
                    value={number}
                  >
                    {number} 秒
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span style={labelStyle}>
                画面比例
              </span>

              <select
                style={inputStyle}
                value={form.aspectRatio}
                onChange={(event) =>
                  update(
                    "aspectRatio",
                    event.target.value as
                      typeof form.aspectRatio,
                  )
                }
              >
                <option value="9:16">
                  竖屏 9:16
                </option>
                <option value="16:9">
                  横屏 16:9
                </option>
                <option value="1:1">
                  方形 1:1
                </option>
              </select>
            </label>

            <label>
              <span style={labelStyle}>
                内容语言
              </span>

              <select
                style={inputStyle}
                value={form.language}
                onChange={(event) =>
                  update(
                    "language",
                    event.target.value as
                      typeof form.language,
                  )
                }
              >
                <option value="zh-CN">
                  简体中文
                </option>
                <option value="en">
                  English
                </option>
                <option value="ja">
                  日本語
                </option>
              </select>
            </label>

            <label>
              <span style={labelStyle}>
                预算范围
              </span>

              <input
                style={inputStyle}
                value={form.budgetRange}
                maxLength={100}
                onChange={(event) =>
                  update(
                    "budgetRange",
                    event.target.value,
                  )
                }
              />
            </label>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              marginTop: 20,
            }}
          >
            <button
              disabled={saving}
              onClick={() =>
                void createProject(false)
              }
              style={buttonStyle("secondary")}
            >
              {saving ? "保存中…" : "保存草稿"}
            </button>

            <button
              disabled={saving}
              onClick={() =>
                void createProject(true)
              }
              style={buttonStyle("primary")}
            >
              {saving ? "提交中…" : "提交制作需求"}
            </button>
          </div>

          <p
            style={{
              color: "#667085",
              fontSize: 12,
              lineHeight: 1.6,
              marginBottom: 0,
            }}
          >
            当前阶段仅建立项目与保存需求，不会自动调用付费图片、视频或配音供应商。
          </p>
        </section>

        {error && (
          <p
            role="alert"
            style={{
              background: "#fff1f0",
              color: "#b42318",
              borderRadius: 10,
              padding: 12,
            }}
          >
            {error}
          </p>
        )}

        {notice && (
          <p
            role="status"
            style={{
              background: "#ecfdf3",
              color: "#027a48",
              borderRadius: 10,
              padding: 12,
            }}
          >
            {notice}
          </p>
        )}

        <section>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <h2
              style={{
                fontSize: 20,
                margin: 0,
              }}
            >
              我的项目
            </h2>

            <button
              onClick={() => void refresh()}
              style={buttonStyle("secondary")}
            >
              刷新
            </button>
          </div>

          {loading ? (
            <p style={{ color: "#667085" }}>
              正在读取项目…
            </p>
          ) : projects.length === 0 ? (
            <div
              style={{
                background: "#fff",
                border: "1px dashed #cbd5e1",
                borderRadius: 14,
                padding: 24,
                color: "#667085",
                textAlign: "center",
              }}
            >
              还没有项目。创建第一个视频制作需求吧。
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gap: 12,
              }}
            >
              {projects.map((project) => (
                <article
                  key={project.id}
                  style={{
                    background: "#fff",
                    border: "1px solid #e4e7ec",
                    borderRadius: 14,
                    padding: 17,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div>
                      <h3
                        style={{
                          margin: "0 0 6px",
                          fontSize: 17,
                        }}
                      >
                        {project.title}
                      </h3>

                      <p
                        style={{
                          margin: 0,
                          color: "#667085",
                          fontSize: 13,
                        }}
                      >
                        {project.businessType}
                        {" · "}
                        {project.platform}
                        {" · "}
                        {project.durationSeconds}s
                        {" · "}
                        {project.aspectRatio}
                      </p>
                    </div>

                    <span
                      style={{
                        fontSize: 12,
                        borderRadius: 20,
                        padding: "5px 10px",
                        background:
                          project.status === "submitted"
                            ? "#eff8ff"
                            : "#f2f4f7",
                        color:
                          project.status === "submitted"
                            ? "#175cd3"
                            : "#475467",
                        height: "fit-content",
                      }}
                    >
                      {project.status === "submitted"
                        ? "已提交"
                        : "草稿"}
                    </span>
                  </div>

                  <p
                    style={{
                      color: "#475467",
                      fontSize: 14,
                      lineHeight: 1.55,
                      margin: "12px 0",
                    }}
                  >
                    {project.productDescription}
                  </p>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <small
                      style={{
                        color: "#98a2b3",
                      }}
                    >
                      创建于{" "}
                      {new Date(
                        project.createdAt,
                      ).toLocaleString()}
                    </small>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                        justifyContent: "flex-end",
                      }}
                    >
                      <button
                        disabled={
                          plans[project.id]?.status ===
                          "loading"
                        }
                        onClick={() =>
                          void planProject(project)
                        }
                        style={{
                          ...buttonStyle("primary"),
                          padding: "7px 11px",
                        }}
                      >
                        {plans[project.id]?.status ===
                        "loading"
                          ? "规划中…"
                          : "生成制作规划"}
                      </button>

                      <button
                        disabled={
                          renders[project.id]?.status ===
                          "loading"
                        }
                        onClick={() =>
                          void renderProject(project)
                        }
                        style={{
                          ...buttonStyle("primary"),
                          padding: "7px 11px",
                        }}
                      >
                        {renders[project.id]?.status ===
                        "loading"
                          ? "生成成片中…"
                          : "一键生成成片"}
                      </button>

                      <button
                        disabled={
                          renders[project.id]?.status ===
                          "loading"
                        }
                        onClick={() =>
                          void renderLocalProject(project)
                        }
                        style={{
                          ...buttonStyle("secondary"),
                          padding: "7px 11px",
                        }}
                      >
                        {renders[project.id]?.status ===
                        "loading"
                          ? "渲染中…"
                          : "用本地素材渲染"}
                      </button>

                      <button
                        onClick={() =>
                          void removeProject(project.id)
                        }
                        style={{
                          ...buttonStyle("danger"),
                          padding: "7px 11px",
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      marginTop: 14,
                      borderTop: "1px solid #e4e7ec",
                      paddingTop: 14,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 10,
                      }}
                    >
                      <strong
                        style={{
                          fontSize: 14,
                          color: "#182230",
                        }}
                      >
                        项目素材
                      </strong>

                      <button
                        onClick={() =>
                          void loadAssets(project.id)
                        }
                        style={{
                          ...buttonStyle("secondary"),
                          padding: "5px 10px",
                          fontSize: 12,
                        }}
                      >
                        {assets[project.id]?.status ===
                        "loading"
                          ? "读取中…"
                          : "读取素材"}
                      </button>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                        marginBottom: 10,
                      }}
                    >
                      {(
                        [
                          {
                            kind: "image" as const,
                            label: "上传图片",
                            accept: "image/*",
                          },
                          {
                            kind: "video" as const,
                            label: "上传视频",
                            accept: "video/*",
                          },
                          {
                            kind: "voice" as const,
                            label: "上传配音",
                            accept: "audio/*",
                          },
                          {
                            kind: "music" as const,
                            label: "上传音乐",
                            accept: "audio/*",
                          },
                        ]
                      ).map((entry) => (
                        <label
                          key={entry.kind}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "6px 11px",
                            borderRadius: 10,
                            background: "#f2f4f7",
                            color: "#344054",
                            fontSize: 12,
                            fontWeight: 650,
                            cursor:
                              assets[project.id]
                                ?.uploading
                                ? "not-allowed"
                                : "pointer",
                          }}
                        >
                          {entry.label}
                          <input
                            type="file"
                            accept={entry.accept}
                            disabled={
                              assets[project.id]
                                ?.uploading === true
                            }
                            style={{ display: "none" }}
                            onChange={(event) => {
                              const file =
                                event.target
                                  .files?.[0];
                              event.target.value = "";
                              if (!file) {
                                return;
                              }
                              void uploadAsset(
                                project,
                                file,
                                entry.kind,
                              );
                            }}
                          />
                        </label>
                      ))}
                    </div>

                    {assets[project.id]?.uploading && (
                      <p
                        role="status"
                        style={{
                          margin: "0 0 10px",
                          padding: 10,
                          borderRadius: 10,
                          background: "#f2f4f7",
                          color: "#475467",
                          fontSize: 12,
                        }}
                      >
                        {assets[project.id]
                          ?.progressLabel ||
                          "正在上传素材…"}
                      </p>
                    )}

                    {assets[project.id]?.status ===
                      "error" &&
                      assets[project.id]?.error && (
                      <p
                        role="alert"
                        style={{
                          margin: "0 0 10px",
                          padding: 10,
                          borderRadius: 10,
                          background: "#fff1f0",
                          color: "#b42318",
                          fontSize: 12,
                        }}
                      >
                        {assets[project.id]?.error}
                      </p>
                    )}

                    {(assets[project.id]?.assets || [])
                      .length === 0 ? (
                      <p
                        style={{
                          margin: 0,
                          color: "#98a2b3",
                          fontSize: 12,
                        }}
                      >
                        尚未上传素材。上传图片或视频后可使用“用本地素材渲染”生成零付费 API 的 MP4。
                      </p>
                    ) : (
                      <div
                        style={{
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        {(assets[project.id]?.assets || []).map(
                          (asset) => (
                            <div
                              key={asset.id}
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                justifyContent:
                                  "space-between",
                                alignItems: "center",
                                gap: 8,
                                border:
                                  "1px solid #e4e7ec",
                                borderRadius: 10,
                                padding: 10,
                                background: "#fafbfc",
                              }}
                            >
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "#344054",
                                  minWidth: 0,
                                  wordBreak: "break-all",
                                }}
                              >
                                <strong
                                  style={{
                                    color: "#175cd3",
                                    marginRight: 6,
                                  }}
                                >
                                  {asset.kind === "image"
                                    ? "图片"
                                    : asset.kind ===
                                        "video"
                                      ? "视频"
                                      : asset.kind ===
                                          "voice"
                                        ? "配音"
                                        : "音乐"}
                                </strong>
                                {asset.fileName}
                                <span
                                  style={{
                                    color: "#98a2b3",
                                    marginLeft: 6,
                                  }}
                                >
                                  {Math.max(
                                    1,
                                    Math.round(
                                      asset.sizeBytes /
                                        1024,
                                    ),
                                  )}{" "}
                                  KB
                                </span>
                              </div>

                              <div
                                style={{
                                  display: "flex",
                                  gap: 6,
                                }}
                              >
                                <a
                                  href={asset.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    padding: "5px 10px",
                                    borderRadius: 8,
                                    background: "#f2f4f7",
                                    color: "#344054",
                                    fontSize: 12,
                                    fontWeight: 650,
                                    textDecoration: "none",
                                  }}
                                >
                                  预览
                                </a>

                                <button
                                  onClick={() =>
                                    void removeAsset(
                                      project.id,
                                      asset.id,
                                    )
                                  }
                                  style={{
                                    ...buttonStyle(
                                      "danger",
                                    ),
                                    padding: "5px 10px",
                                    fontSize: 12,
                                  }}
                                >
                                  删除
                                </button>
                              </div>
                            </div>
                          ),
                        )}
                      </div>
                    )}
                  </div>

                  {plans[project.id]?.status ===
                    "loading" && (
                    <p
                      role="status"
                      style={{
                        marginTop: 14,
                        padding: 12,
                        borderRadius: 10,
                        background: "#f2f4f7",
                        color: "#475467",
                        fontSize: 13,
                      }}
                    >
                      正在生成制作规划…
                    </p>
                  )}

                  {plans[project.id]?.status ===
                    "error" && (
                    <p
                      role="alert"
                      style={{
                        marginTop: 14,
                        padding: 12,
                        borderRadius: 10,
                        background: "#fff1f0",
                        color: "#b42318",
                        fontSize: 13,
                      }}
                    >
                      {plans[project.id]?.error ||
                        "制作规划生成失败"}
                    </p>
                  )}

                  {renders[project.id]?.status ===
                    "loading" && (
                    <p
                      role="status"
                      style={{
                        marginTop: 14,
                        padding: 12,
                        borderRadius: 10,
                        background: "#f2f4f7",
                        color: "#475467",
                        fontSize: 13,
                      }}
                    >
                      正在调用媒体供应商生成素材并渲染成片，请稍候…
                    </p>
                  )}

                  {renders[project.id]?.status ===
                    "error" && (
                    <p
                      role="alert"
                      style={{
                        marginTop: 14,
                        padding: 12,
                        borderRadius: 10,
                        background: "#fff1f0",
                        color: "#b42318",
                        fontSize: 13,
                      }}
                    >
                      {renders[project.id]?.error ||
                        "成片生成失败"}
                    </p>
                  )}

                  {renders[project.id]?.status ===
                    "success" &&
                    renders[project.id]?.videoUrl && (
                    <div
                      style={{
                        marginTop: 14,
                        borderTop:
                          "1px solid #e4e7ec",
                        paddingTop: 14,
                      }}
                    >
                      <p
                        style={{
                          margin: "0 0 8px",
                          fontSize: 13,
                          fontWeight: 650,
                          color: "#344054",
                        }}
                      >
                        成片已生成
                      </p>

                      <video
                        controls
                        preload="metadata"
                        src={
                          renders[project.id]?.videoUrl
                        }
                        style={{
                          width: "100%",
                          borderRadius: 12,
                          background: "#000",
                        }}
                      />

                      <a
                        href={
                          renders[project.id]?.videoUrl
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: "inline-block",
                          marginTop: 10,
                          padding: "7px 11px",
                          borderRadius: 10,
                          background: "#f2f4f7",
                          color: "#344054",
                          fontSize: 13,
                          fontWeight: 650,
                          textDecoration: "none",
                        }}
                      >
                        下载成片
                      </a>
                    </div>
                  )}

                  {plans[project.id]?.status ===
                    "success" && (
                    <div
                      style={{
                        marginTop: 14,
                        borderTop:
                          "1px solid #e4e7ec",
                        paddingTop: 14,
                      }}
                    >
                      {(() => {
                        const plan =
                          plans[project.id]?.plan;
                        const scenes =
                          extractScenes(plan);
                        const warnings =
                          extractWarnings(plan);

                        if (
                          !plan ||
                          (scenes.length === 0 &&
                            warnings.length === 0 &&
                            !plan.summary)
                        ) {
                          return (
                            <p
                              style={{
                                color: "#667085",
                                fontSize: 13,
                                margin: 0,
                              }}
                            >
                              规划已返回，但没有可展示的分镜内容。
                            </p>
                          );
                        }

                        return (
                          <>
                            {typeof plan.summary ===
                              "string" &&
                              plan.summary.trim()
                                .length > 0 && (
                              <p
                                style={{
                                  color: "#344054",
                                  fontSize: 14,
                                  lineHeight: 1.6,
                                  margin: "0 0 12px",
                                }}
                              >
                                {plan.summary}
                              </p>
                            )}

                            {scenes.length > 0 && (
                              <div
                                style={{
                                  display: "grid",
                                  gap: 10,
                                }}
                              >
                                {scenes.map(
                                  (scene, index) => (
                                    <div
                                      key={
                                        scene.id ||
                                        `${project.id}-scene-${index}`
                                      }
                                      style={{
                                        border:
                                          "1px solid #e4e7ec",
                                        borderRadius: 12,
                                        padding: 12,
                                        background:
                                          "#fafbfc",
                                      }}
                                    >
                                      <div
                                        style={{
                                          display: "flex",
                                          flexWrap: "wrap",
                                          justifyContent:
                                            "space-between",
                                          alignItems:
                                            "center",
                                          gap: 8,
                                          marginBottom: 8,
                                        }}
                                      >
                                        <strong
                                          style={{
                                            fontSize: 14,
                                            color:
                                              "#182230",
                                          }}
                                        >
                                          {scene.title ||
                                            `分镜 ${
                                              index + 1
                                            }`}
                                        </strong>

                                        {typeof scene.durationSeconds ===
                                          "number" && (
                                          <span
                                            style={{
                                              fontSize: 12,
                                              color:
                                                "#475467",
                                              background:
                                                "#f2f4f7",
                                              borderRadius: 20,
                                              padding:
                                                "3px 9px",
                                            }}
                                          >
                                            {
                                              scene.durationSeconds
                                            }
                                            秒
                                          </span>
                                        )}
                                      </div>

                                      {scene.description && (
                                        <p
                                          style={{
                                            margin:
                                              "0 0 6px",
                                            fontSize: 13,
                                            color:
                                              "#475467",
                                            lineHeight: 1.55,
                                          }}
                                        >
                                          {
                                            scene.description
                                          }
                                        </p>
                                      )}

                                      {scene.narration && (
                                        <p
                                          style={{
                                            margin:
                                              "0 0 6px",
                                            fontSize: 13,
                                            color:
                                              "#344054",
                                            lineHeight: 1.55,
                                          }}
                                        >
                                          <strong>
                                            旁白：
                                          </strong>
                                          {
                                            scene.narration
                                          }
                                        </p>
                                      )}

                                      {scene.visualPrompt && (
                                        <p
                                          style={{
                                            margin:
                                              "0 0 6px",
                                            fontSize: 12,
                                            color:
                                              "#667085",
                                            lineHeight: 1.55,
                                          }}
                                        >
                                          <strong>
                                            画面提示：
                                          </strong>
                                          {
                                            scene.visualPrompt
                                          }
                                        </p>
                                      )}

                                      {scene.videoPrompt && (
                                        <p
                                          style={{
                                            margin: 0,
                                            fontSize: 12,
                                            color:
                                              "#667085",
                                            lineHeight: 1.55,
                                          }}
                                        >
                                          <strong>
                                            视频提示：
                                          </strong>
                                          {
                                            scene.videoPrompt
                                          }
                                        </p>
                                      )}
                                    </div>
                                  ),
                                )}
                              </div>
                            )}

                            {warnings.length > 0 && (
                              <ul
                                style={{
                                  margin:
                                    "12px 0 0",
                                  padding:
                                    "10px 12px 10px 26px",
                                  background:
                                    "#fffaeb",
                                  borderRadius: 10,
                                  color: "#93370d",
                                  fontSize: 12,
                                  lineHeight: 1.55,
                                }}
                              >
                                {warnings.map(
                                  (warning, index) => (
                                    <li
                                      key={`${project.id}-warn-${index}`}
                                    >
                                      {warning}
                                    </li>
                                  ),
                                )}
                              </ul>
                            )}

                            <p
                              style={{
                                margin:
                                  "10px 0 0",
                                fontSize: 11,
                                color: "#98a2b3",
                                lineHeight: 1.5,
                              }}
                            >
                              以上为规划结果，尚未生成任何图片、视频或配音资产。
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <footer
          style={{
            marginTop: 32,
            color: "#98a2b3",
            fontSize: 12,
            lineHeight: 1.6,
          }}
        >
          C176.1 · User Media to MP4 Production Pipeline.
          上传自有素材后可使用“用本地素材渲染”生成零付费 API 的 MP4。
          一键生成成片需要你明确确认后才会调用付费媒体供应商；
          实际费用由供应商决定，AIOS 不提供价格估算。
          项目使用本浏览器匿名会话标识归属；
          清除 Cookie 或更换浏览器可能无法找回原项目。
          正式账户与多设备同步尚未包含。
        </footer>
      </div>
    </main>
  );
}

function buttonStyle(
  kind: "primary" | "secondary" | "danger",
): React.CSSProperties {
  const base: React.CSSProperties = {
    border: 0,
    borderRadius: 10,
    padding: "11px 16px",
    fontSize: 14,
    fontWeight: 650,
    cursor: "pointer",
  };

  if (kind === "primary") {
    return {
      ...base,
      background: "#175cd3",
      color: "#fff",
    };
  }

  if (kind === "danger") {
    return {
      ...base,
      background: "#fff",
      color: "#b42318",
      border: "1px solid #fecdca",
    };
  }

  return {
    ...base,
    background: "#f2f4f7",
    color: "#344054",
  };
}

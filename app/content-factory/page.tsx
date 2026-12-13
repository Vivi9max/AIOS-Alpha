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

type ProjectAsset = {
  id: string;
  projectId: string;
  mediaAssetId: string;
  kind: "image" | "video" | "voice" | "music";
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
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

type RenderState = {
  status: "idle" | "loading" | "success" | "error";
  videoUrl?: string;
  error?: string;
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

const MAX_FILE_BYTES = 250 * 1024 * 1024;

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

const statusStyle: React.CSSProperties = {
  marginTop: 14,
  padding: 12,
  borderRadius: 10,
  background: "#f2f4f7",
  color: "#475467",
  fontSize: 13,
  lineHeight: 1.6,
};

const errorStyle: React.CSSProperties = {
  marginTop: 14,
  padding: 12,
  borderRadius: 10,
  background: "#fff1f0",
  color: "#b42318",
  fontSize: 13,
  whiteSpace: "pre-wrap",
  lineHeight: 1.6,
};

const sceneTextStyle: React.CSSProperties = {
  margin: "7px 0 0",
  fontSize: 13,
  color: "#475467",
  lineHeight: 1.55,
};

function buttonStyle(
  kind: "primary" | "secondary" | "danger" | "success",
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

  if (kind === "success") {
    return {
      ...base,
      background: "#067647",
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAssetKind(kind: ProjectAsset["kind"]): string {
  const labels: Record<ProjectAsset["kind"], string> = {
    image: "图片",
    video: "视频",
    voice: "配音",
    music: "背景音乐",
  };

  return labels[kind];
}

function getScenes(
  plan: ProductionPlan | undefined,
): StoryboardScene[] {
  if (!plan) return [];
  if (Array.isArray(plan.storyboard)) return plan.storyboard;
  if (Array.isArray(plan.scenes)) return plan.scenes;
  return [];
}

function getWarnings(
  plan: ProductionPlan | undefined,
): string[] {
  if (!plan || !Array.isArray(plan.warnings)) return [];

  return plan.warnings.filter(
    (item): item is string => typeof item === "string",
  );
}

function extractVideoUrl(
  data: Record<string, unknown>,
): string {
  const visited = new Set<object>();
  const candidates: Record<string, unknown>[] = [];

  const collect = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (visited.has(value)) return;

    visited.add(value);

    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }

    const record = value as Record<string, unknown>;
    candidates.push(record);

    for (const key of [
      "assets",
      "outputs",
      "data",
      "result",
      "render",
      "outputAsset",
      "asset",
    ]) {
      collect(record[key]);
    }
  };

  collect(data);

  for (const record of candidates) {
    const type = String(
      record.type || record.kind || record.mimeType || "",
    ).toLowerCase();

    const url =
      typeof record.url === "string"
        ? record.url
        : typeof record.assetUrl === "string"
          ? record.assetUrl
          : "";

    if (
      !url ||
      !(type.includes("video") || type.includes("mp4"))
    ) {
      continue;
    }

    try {
      const parsed = new URL(url, window.location.origin);

      if (
        parsed.origin === window.location.origin &&
        parsed.pathname === "/api/media" &&
        parsed.searchParams.has("assetId")
      ) {
        return `${parsed.pathname}${parsed.search}`;
      }
    } catch {
      // Ignore invalid provider output URLs.
    }
  }

  return "";
}

function inferMimeType(file: File): string {
  if (file.type) {
    return file.type.split(";")[0].trim().toLowerCase();
  }

  const extension =
    file.name.split(".").pop()?.toLowerCase() || "";

  const mimeByExtension: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    mp4: "video/mp4",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    m4a: "audio/mp4",
    aac: "audio/aac",
  };

  return mimeByExtension[extension] || "";
}

function validateFile(file: File): string | null {
  if (file.size <= 0) {
    return "文件为空。";
  }

  if (file.size > MAX_FILE_BYTES) {
    return "单个文件不能超过 250 MB。";
  }

  const mime = inferMimeType(file);
  const extension =
    file.name.split(".").pop()?.toLowerCase() || "";

  const allowed: Record<string, string[]> = {
    "image/jpeg": ["jpg", "jpeg"],
    "image/png": ["png"],
    "image/webp": ["webp"],
    "video/mp4": ["mp4"],
    "audio/mpeg": ["mp3"],
    "audio/wav": ["wav"],
    "audio/mp4": ["m4a"],
    "audio/aac": ["aac"],
  };

  if (!allowed[mime]?.includes(extension)) {
    return "不支持此文件格式。";
  }

  return null;
}

function validateAssetSelection(
  assets: ProjectAsset[],
): string | null {
  const visuals = assets.filter(
    (asset) =>
      asset.kind === "image" ||
      asset.kind === "video",
  );

  const voices = assets.filter(
    (asset) => asset.kind === "voice",
  );

  const music = assets.filter(
    (asset) => asset.kind === "music",
  );

  if (visuals.length === 0) {
    return "至少选择一张图片或一个视频。";
  }

  if (voices.length > 1) {
    return "配音最多选择一个文件。";
  }

  if (music.length > 1) {
    return "背景音乐最多选择一个文件。";
  }

  return null;
}

export default function ContentFactoryPage() {
  const [form, setForm] = useState(initialForm);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [plans, setPlans] =
    useState<Record<string, PlanState>>({});

  const [renders, setRenders] =
    useState<Record<string, RenderState>>({});

  const [localRenders, setLocalRenders] =
    useState<Record<string, RenderState>>({});

  const [projectAssets, setProjectAssets] =
    useState<Record<string, ProjectAsset[]>>({});

  const [selectedAssets, setSelectedAssets] =
    useState<Record<string, string[]>>({});

  const [assetBusy, setAssetBusy] =
    useState<Record<string, boolean>>({});

  const [assetErrors, setAssetErrors] =
    useState<Record<string, string>>({});

  const [audioKind, setAudioKind] =
    useState<"voice" | "music">("voice");

  const [transferCode, setTransferCode] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [issuedTransferCode, setIssuedTransferCode] = useState("");
  const [transferNotice, setTransferNotice] = useState("");
  const [transferError, setTransferError] = useState("");
  
  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        "/api/content-factory/projects",
        { cache: "no-store" },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "项目读取失败");
      }

      const nextProjects: Project[] =
        Array.isArray(data.projects) ? data.projects : [];

      setProjects(nextProjects);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "项目读取失败",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProjectAssets = useCallback(
    async (project: Project) => {
      try {
        const response = await fetch(
          `/api/content-factory/projects/${encodeURIComponent(project.id)}/assets`,
          { cache: "no-store" },
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data.error || "素材读取失败");
        }

        const nextAssets: ProjectAsset[] =
          Array.isArray(data.assets) ? data.assets : [];

        setProjectAssets((current) => ({
          ...current,
          [project.id]: nextAssets,
        }));

        setSelectedAssets((current) => {
          const validIds = new Set(
            nextAssets.map((asset) => asset.id),
          );

          return {
            ...current,
            [project.id]: (current[project.id] || []).filter(
              (id) => validIds.has(id),
            ),
          };
        });

        setAssetErrors((current) => ({
          ...current,
          [project.id]: "",
        }));
      } catch (err) {
        setAssetErrors((current) => ({
          ...current,
          [project.id]:
            err instanceof Error ? err.message : "素材读取失败",
        }));
      }
    },
    [],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function issueSessionTransferCode() {
    setTransferBusy(true);
    setTransferError("");
    setTransferNotice("");
    setIssuedTransferCode("");

    try {
      const response = await fetch(
        "/api/content-factory/session-transfer",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "issue",
          }),
          cache: "no-store",
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "迁移码生成失败。",
        );
      }

      setIssuedTransferCode(data.code);
      setTransferNotice(
        "迁移码已生成，有效期 10 分钟。请立即复制并在新 Preview 兑换。",
      );
    } catch (err) {
      setTransferError(
        err instanceof Error
          ? err.message
          : "迁移码生成失败。",
      );
    } finally {
      setTransferBusy(false);
    }
  }

  async function redeemSessionTransfer() {
    const code = transferCode.trim();

    if (!code) {
      setTransferError("请先输入原 Preview 生成的迁移码。");
      return;
    }

    setTransferBusy(true);
    setTransferError("");
    setTransferNotice("");

    try {
      const response = await fetch(
        "/api/content-factory/session-transfer",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "redeem",
            code,
          }),
          cache: "no-store",
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || "迁移兑换失败。",
        );
      }

      setTransferCode("");
      setIssuedTransferCode("");
      setTransferNotice(
        "项目会话迁移成功，正在重新读取原项目和素材。",
      );

      await refresh();
    } catch (err) {
      setTransferError(
        err instanceof Error
          ? err.message
          : "迁移兑换失败。",
      );
    } finally {
      setTransferBusy(false);
    }
  }

  async function copySessionTransferCode() {
    if (!issuedTransferCode) return;

    try {
      await navigator.clipboard.writeText(
        issuedTransferCode,
      );
      setTransferNotice("迁移码已复制。请切换到新 Preview 页面兑换。");
    } catch {
      setTransferNotice(
        "自动复制失败，请长按迁移码文本并手动复制。",
      );
    }
  }

  useEffect(() => {
    if (projects.length === 0) return;

    for (const project of projects) {
      void loadProjectAssets(project);
    }
  }, [projects, loadProjectAssets]);

  function update<K extends keyof typeof initialForm>(
    key: K,
    value: (typeof initialForm)[K],
  ) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  async function createProject(submit: boolean) {
    if (
      !form.title.trim() ||
      !form.productDescription.trim()
    ) {
      setError("请填写项目名称和产品 / 服务介绍。");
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
            status: submit ? "submitted" : "draft",
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "项目创建失败");
      }

      setNotice(
        submit ? "需求已提交，项目已保存。" : "草稿项目已保存。",
      );

      setForm(initialForm);
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "项目创建失败",
      );
    } finally {
      setSaving(false);
    }
  }

  async function uploadProjectFiles(
    project: Project,
    files: FileList | null,
    requestedKind?: "image" | "video" | "voice" | "music",
  ) {
    if (!files || files.length === 0) return;

    const selectedFiles = Array.from(files);

    setAssetBusy((current) => ({
      ...current,
      [project.id]: true,
    }));

    setAssetErrors((current) => ({
      ...current,
      [project.id]: "",
    }));

    setNotice("");

    let successCount = 0;
    const failures: string[] = [];

    try {
      for (const file of selectedFiles) {
        const validationError = validateFile(file);

        if (validationError) {
          failures.push(`${file.name}：${validationError}`);
          continue;
        }

        const mimeType = inferMimeType(file);
        const isImage = mimeType.startsWith("image/");
        const isVideo = mimeType.startsWith("video/");
        const isAudio = mimeType.startsWith("audio/");

        let kind: "image" | "video" | "voice" | "music";

        if (isImage) {
          kind = "image";
        } else if (isVideo) {
          kind = "video";
        } else if (isAudio) {
          kind = requestedKind || "voice";
        } else {
          failures.push(`${file.name}：不支持的文件类型。`);
          continue;
        }

        try {
          const prepareResponse = await fetch(
            `/api/content-factory/projects/${encodeURIComponent(project.id)}/assets`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                action: "prepare",
                fileName: file.name,
                mimeType,
                sizeBytes: file.size,
                kind,
              }),
            },
          );

          const prepareData = await prepareResponse.json();

          if (!prepareResponse.ok || !prepareData.success) {
            throw new Error(
              prepareData.error || "无法创建上传凭证",
            );
          }

          const upload = prepareData.upload;

          if (
            !upload ||
            typeof upload.uploadUrl !== "string" ||
            typeof upload.assetId !== "string"
          ) {
            throw new Error("服务器返回的上传凭证无效。");
          }

          const putResponse = await fetch(upload.uploadUrl, {
            method: "PUT",
            headers: upload.headers || {
              "Content-Type": mimeType,
            },
            body: file,
          });

          if (!putResponse.ok) {
            throw new Error(
              `R2 上传失败，HTTP ${putResponse.status}`,
            );
          }

          const completeResponse = await fetch(
            `/api/content-factory/projects/${encodeURIComponent(project.id)}/assets`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                action: "complete",
                assetId: upload.assetId,
                fileName: file.name,
              }),
            },
          );

          const completeData = await completeResponse.json();

          if (!completeResponse.ok || !completeData.success) {
            throw new Error(
              completeData.error || "素材登记失败",
            );
          }

          successCount += 1;
        } catch (err) {
          failures.push(
            `${file.name}：${
              err instanceof Error ? err.message : "上传失败"
            }`,
          );
        }
      }

      await loadProjectAssets(project);

      if (successCount > 0) {
        setNotice(
          `${project.title}：成功上传 ${successCount} 个素材。`,
        );
      }

      if (failures.length > 0) {
        setAssetErrors((current) => ({
          ...current,
          [project.id]: failures.join("\n"),
        }));
      }
    } finally {
      setAssetBusy((current) => ({
        ...current,
        [project.id]: false,
      }));
    }
  }

  async function removeProjectAsset(
    project: Project,
    asset: ProjectAsset,
  ) {
    if (
      !window.confirm(
        `确定删除素材“${asset.fileName}”吗？`,
      )
    ) {
      return;
    }

    setAssetBusy((current) => ({
      ...current,
      [project.id]: true,
    }));

    setAssetErrors((current) => ({
      ...current,
      [project.id]: "",
    }));

    try {
      const response = await fetch(
        `/api/content-factory/projects/${encodeURIComponent(project.id)}/assets?assetId=${encodeURIComponent(asset.id)}`,
        {
          method: "DELETE",
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "素材删除失败");
      }

      await loadProjectAssets(project);

      setNotice(`已删除素材：${asset.fileName}`);
    } catch (err) {
      setAssetErrors((current) => ({
        ...current,
        [project.id]:
          err instanceof Error ? err.message : "素材删除失败",
      }));
    } finally {
      setAssetBusy((current) => ({
        ...current,
        [project.id]: false,
      }));
    }
  }

  function toggleProjectAsset(
    project: Project,
    asset: ProjectAsset,
    checked: boolean,
  ) {
    const previous = selectedAssets[project.id] || [];

    if (!checked) {
      setAssetErrors((current) => ({
        ...current,
        [project.id]: "",
      }));

      setSelectedAssets((current) => ({
        ...current,
        [project.id]: (current[project.id] || []).filter(
          (id) => id !== asset.id,
        ),
      }));

      return;
    }

    if (previous.includes(asset.id)) {
      return;
    }

    const selected = (projectAssets[project.id] || []).filter(
      (item) => previous.includes(item.id),
    );

    if (
      asset.kind === "voice" &&
      selected.some((item) => item.kind === "voice")
    ) {
      setAssetErrors((current) => ({
        ...current,
        [project.id]: "配音最多选择一个文件，请先取消当前配音。",
      }));
      return;
    }

    if (
      asset.kind === "music" &&
      selected.some((item) => item.kind === "music")
    ) {
      setAssetErrors((current) => ({
        ...current,
        [project.id]: "背景音乐最多选择一个文件，请先取消当前音乐。",
      }));
      return;
    }

    setAssetErrors((current) => ({
      ...current,
      [project.id]: "",
    }));

    setSelectedAssets((current) => {
      const currentIds = current[project.id] || [];

      if (currentIds.includes(asset.id)) {
        return current;
      }

      return {
        ...current,
        [project.id]: [...currentIds, asset.id],
      };
    });
  }

  async function planProject(project: Project) {
    setPlans((current) => ({
      ...current,
      [project.id]: { status: "loading" },
    }));

    try {
      const promptParts = [
        project.productDescription,
        project.audience ? `目标受众：${project.audience}` : "",
        project.goal ? `视频目标：${project.goal}` : "",
        project.businessType ? `行业：${project.businessType}` : "",
      ].filter((part) => part.trim().length > 0);

      const response = await fetch("/api/media", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          operation: "plan",
          projectId: project.id,
          prompt: promptParts.join("\n"),
          title: project.title,
          description: project.productDescription,
          language: project.language,
          aspectRatio: project.aspectRatio,
          targetPlatform: project.platform,
          durationSeconds: project.durationSeconds,
          style: project.style,
        }),
      });

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(data.error || "制作规划生成失败");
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
            err instanceof Error ? err.message : "制作规划生成失败",
        },
      }));
    }
  }

  async function renderLocalProject(project: Project) {
    if (localRenders[project.id]?.status === "loading") return;

    const selectedIds = selectedAssets[project.id] || [];
    const allAssets = projectAssets[project.id] || [];

    const selected = allAssets.filter(
      (asset) => selectedIds.includes(asset.id),
    );

    const selectionError = validateAssetSelection(selected);

    if (selectionError) {
      setAssetErrors((current) => ({
        ...current,
        [project.id]: selectionError,
      }));
      return;
    }

    setLocalRenders((current) => ({
      ...current,
      [project.id]: { status: "loading" },
    }));

    setAssetErrors((current) => ({
      ...current,
      [project.id]: "",
    }));

    setNotice("");

    try {
      const response = await fetch(
        `/api/content-factory/projects/${encodeURIComponent(project.id)}/render-local`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            paidConsent: false,
            assetIds: selectedIds,
            durationSeconds: project.durationSeconds,
            aspectRatio: project.aspectRatio,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "本地视频合成失败");
      }

      const contentUrl = data.output?.contentUrl;

      if (typeof contentUrl !== "string") {
        throw new Error("服务器没有返回成片地址。");
      }

      const parsed = new URL(
        contentUrl,
        window.location.origin,
      );

      if (
        parsed.origin !== window.location.origin ||
        parsed.pathname !== "/api/media" ||
        !parsed.searchParams.has("assetId")
      ) {
        throw new Error("服务器返回的成片地址无效。");
      }

      const videoUrl = `${parsed.pathname}${parsed.search}`;

      setLocalRenders((current) => ({
        ...current,
        [project.id]: {
          status: "success",
          videoUrl,
        },
      }));

      await loadProjectAssets(project);

      setNotice(
        `${project.title}：本地 MP4 已生成并保存至持久化存储。`,
      );
    } catch (err) {
      setLocalRenders((current) => ({
        ...current,
        [project.id]: {
          status: "error",
          error:
            err instanceof Error ? err.message : "本地视频合成失败",
        },
      }));
    }
  }

  async function renderProject(project: Project) {
    if (renders[project.id]?.status === "loading") return;

    const confirmed = window.confirm(
      [
        "确认一键生成成片？",
        "",
        "此操作会调用已配置的真实媒体供应商生成素材并渲染最终视频。",
        "媒体供应商可能按实际使用量收费。",
        "点击“确定”表示你授权本次付费生成。",
      ].join("\n"),
    );

    if (!confirmed) return;

    setRenders((current) => ({
      ...current,
      [project.id]: { status: "loading" },
    }));

    try {
      const promptParts = [
        project.productDescription,
        project.audience ? `目标受众：${project.audience}` : "",
        project.goal ? `视频目标：${project.goal}` : "",
        project.businessType ? `行业：${project.businessType}` : "",
      ].filter((part) => part.trim().length > 0);

      const response = await fetch("/api/media", {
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
          description: project.productDescription,
          language: project.language,
          aspectRatio: project.aspectRatio,
          targetPlatform: project.platform,
          durationSeconds: project.durationSeconds,
          style: project.style,
        }),
      });

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(data.error || "成片生成失败");
      }

      const videoUrl = extractVideoUrl(
        data as Record<string, unknown>,
      );

      if (!videoUrl) {
        throw new Error("成片生成未返回可用的持久化视频资产。");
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
            err instanceof Error ? err.message : "成片生成失败",
        },
      }));
    }
  }

  async function removeProject(id: string) {
    if (!window.confirm("确定删除这个项目吗？此操作不可撤销。")) {
      return;
    }

    try {
      const response = await fetch(
        `/api/content-factory/projects?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "删除失败");
      }

      setProjectAssets((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });

      setSelectedAssets((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });

      setLocalRenders((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });

      setRenders((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });

      setPlans((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });

      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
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
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <header style={{ marginBottom: 26 }}>
          <nav
            aria-label="Main navigation"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 22,
            }}
          >
            {[
              { href: "/", label: "⌂ 返回 AIOS 首页" },
              { href: "/workspace", label: "← AIOS Global 工作区" },
              { href: "/cn", label: "◉ AIOS CN 中国工作区" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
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
                {item.label}
              </Link>
            ))}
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
            创建商业视频项目，上传真实素材，管理制作规划与成片。
            本地合成使用用户上传素材，不调用付费媒体生成服务。
          </p>
        </header>

        <section
          style={{
            background: "#fff",
            border: "1px solid #d0d5dd",
            borderRadius: 14,
            padding: 18,
            marginBottom: 22,
          }}
        >
          <h2 style={{ fontSize: 18, margin: "0 0 8px" }}>
            跨 Preview 项目恢复
          </h2>

          <p
            style={{
              color: "#667085",
              fontSize: 13,
              lineHeight: 1.65,
              margin: "0 0 14px",
            }}
          >
            在原 Preview 生成一次性迁移码，再到新 Preview 输入并兑换。
            成功后即可恢复原项目和 R2 素材，不需要重新上传。
            迁移码 10 分钟有效且只能使用一次。
          </p>

          <button
            type="button"
            disabled={transferBusy}
            onClick={() => void issueSessionTransferCode()}
            style={{
              ...buttonStyle("primary"),
              width: "100%",
            }}
          >
            {transferBusy ? "处理中…" : "在当前 Preview 生成迁移码"}
          </button>

          {issuedTransferCode && (
            <div
              style={{
                marginTop: 12,
                padding: 12,
                borderRadius: 10,
                border: "1px solid #d0d5dd",
                background: "#f9fafb",
              }}
            >
              <label
                style={{
                  ...labelStyle,
                  marginBottom: 8,
                }}
              >
                一次性迁移码
              </label>

              <textarea
                readOnly
                value={issuedTransferCode}
                rows={3}
                style={{
                  ...inputStyle,
                  resize: "vertical",
                  overflowWrap: "anywhere",
                  fontFamily: "monospace",
                  fontSize: 13,
                }}
              />

              <button
                type="button"
                onClick={() => void copySessionTransferCode()}
                style={{
                  ...buttonStyle("success"),
                  width: "100%",
                  marginTop: 10,
                }}
              >
                复制迁移码
              </button>
            </div>
          )}

          <div
            style={{
              borderTop: "1px solid #e4e7ec",
              marginTop: 16,
              paddingTop: 16,
            }}
          >
            <label>
              <span style={labelStyle}>
                在新 Preview 兑换迁移码
              </span>

              <textarea
                value={transferCode}
                onChange={(event) =>
                  setTransferCode(event.target.value)
                }
                rows={3}
                maxLength={100}
                placeholder="粘贴原 Preview 生成的迁移码"
                style={{
                  ...inputStyle,
                  resize: "vertical",
                  fontFamily: "monospace",
                  fontSize: 13,
                }}
              />
            </label>

            <button
              type="button"
              disabled={transferBusy || !transferCode.trim()}
              onClick={() => void redeemSessionTransfer()}
              style={{
                ...buttonStyle("primary"),
                width: "100%",
                marginTop: 10,
                opacity:
                  transferBusy || !transferCode.trim()
                    ? 0.55
                    : 1,
              }}
            >
              {transferBusy ? "正在兑换…" : "兑换迁移码并恢复项目"}
            </button>
          </div>

          {transferNotice && (
            <p
              role="status"
              style={{
                margin: "12px 0 0",
                padding: 10,
                borderRadius: 8,
                background: "#ecfdf3",
                color: "#027a48",
                fontSize: 12,
                lineHeight: 1.6,
              }}
            >
              {transferNotice}
            </p>
          )}

          {transferError && (
            <p
              role="alert"
              style={{
                margin: "12px 0 0",
                padding: 10,
                borderRadius: 8,
                background: "#fff1f0",
                color: "#b42318",
                fontSize: 12,
                lineHeight: 1.6,
              }}
            >
              {transferError}
            </p>
          )}
        </section>

        <section
          style={{
            background: "#fff",
            border: "1px solid #e4e7ec",
            borderRadius: 18,
            padding: 20,
            marginBottom: 22,
          }}
        >
          <h2 style={{ fontSize: 20, margin: "0 0 18px" }}>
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
              <span style={labelStyle}>项目名称 *</span>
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
              <span style={labelStyle}>行业 / 业务类型</span>
              <input
                style={inputStyle}
                value={form.businessType}
                maxLength={80}
                onChange={(event) =>
                  update("businessType", event.target.value)
                }
              />
            </label>

            <label>
              <span style={labelStyle}>发布平台</span>
              <input
                style={inputStyle}
                value={form.platform}
                maxLength={80}
                onChange={(event) =>
                  update("platform", event.target.value)
                }
              />
            </label>

            <label>
              <span style={labelStyle}>视频目标</span>
              <input
                style={inputStyle}
                value={form.goal}
                maxLength={120}
                onChange={(event) =>
                  update("goal", event.target.value)
                }
              />
            </label>

            <label style={{ gridColumn: "1 / -1" }}>
              <span style={labelStyle}>产品 / 服务介绍 *</span>
              <textarea
                style={{
                  ...inputStyle,
                  minHeight: 100,
                  resize: "vertical",
                }}
                value={form.productDescription}
                maxLength={3000}
                onChange={(event) =>
                  update("productDescription", event.target.value)
                }
                placeholder="介绍产品特点、服务内容、核心卖点、价格或优惠信息。"
              />
            </label>

            <label>
              <span style={labelStyle}>目标受众</span>
              <input
                style={inputStyle}
                value={form.audience}
                maxLength={300}
                onChange={(event) =>
                  update("audience", event.target.value)
                }
                placeholder="例如：准备装修的业主"
              />
            </label>

            <label>
              <span style={labelStyle}>视觉风格</span>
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
              <span style={labelStyle}>视频时长</span>
              <select
                style={inputStyle}
                value={form.durationSeconds}
                onChange={(event) =>
                  update(
                    "durationSeconds",
                    Number(event.target.value) as 15 | 30 | 45 | 60,
                  )
                }
              >
                {[15, 30, 45, 60].map((number) => (
                  <option key={number} value={number}>
                    {number} 秒
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span style={labelStyle}>画面比例</span>
              <select
                style={inputStyle}
                value={form.aspectRatio}
                onChange={(event) =>
                  update(
                    "aspectRatio",
                    event.target.value as typeof form.aspectRatio,
                  )
                }
              >
                <option value="9:16">竖屏 9:16</option>
                <option value="16:9">横屏 16:9</option>
                <option value="1:1">方形 1:1</option>
              </select>
            </label>

            <label>
              <span style={labelStyle}>内容语言</span>
              <select
                style={inputStyle}
                value={form.language}
                onChange={(event) =>
                  update(
                    "language",
                    event.target.value as typeof form.language,
                  )
                }
              >
                <option value="zh-CN">简体中文</option>
                <option value="en">English</option>
                <option value="ja">日本語</option>
              </select>
            </label>

            <label>
              <span style={labelStyle}>预算范围</span>
              <input
                style={inputStyle}
                value={form.budgetRange}
                maxLength={100}
                onChange={(event) =>
                  update("budgetRange", event.target.value)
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
              onClick={() => void createProject(false)}
              style={buttonStyle("secondary")}
            >
              {saving ? "保存中…" : "保存草稿"}
            </button>

            <button
              disabled={saving}
              onClick={() => void createProject(true)}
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
            创建项目只保存需求，不会自动调用付费图片、视频或配音供应商。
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
              whiteSpace: "pre-wrap",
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
            <h2 style={{ fontSize: 20, margin: 0 }}>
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
            <div style={{ display: "grid", gap: 12 }}>
              {projects.map((project) => {
                const assets = projectAssets[project.id] || [];
                const selectedIds = selectedAssets[project.id] || [];
                const selected = assets.filter((asset) =>
                  selectedIds.includes(asset.id),
                );

                const busy = Boolean(assetBusy[project.id]);
                const planState = plans[project.id];
                const renderState = renders[project.id];
                const localRenderState = localRenders[project.id];

                const scenes = getScenes(planState?.plan);
                const warnings = getWarnings(planState?.plan);

                const selectionError =
                  selected.length > 0
                    ? validateAssetSelection(selected)
                    : null;

                return (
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
                        <h3 style={{ margin: "0 0 6px", fontSize: 17 }}>
                          {project.title}
                        </h3>

                        <p
                          style={{
                            margin: 0,
                            color: "#667085",
                            fontSize: 13,
                          }}
                        >
                          {project.businessType} · {project.platform} ·{" "}
                          {project.durationSeconds}s · {project.aspectRatio}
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
                        {project.status === "submitted" ? "已提交" : "草稿"}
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

                    <section
                      style={{
                        marginTop: 14,
                        padding: 14,
                        border: "1px solid #e4e7ec",
                        borderRadius: 12,
                        background: "#fafbfc",
                      }}
                    >
                      <h4 style={{ margin: "0 0 8px", fontSize: 15 }}>
                        项目素材
                      </h4>

                      <p
                        style={{
                          margin: "0 0 12px",
                          color: "#667085",
                          fontSize: 12,
                          lineHeight: 1.6,
                        }}
                      >
                        支持 JPG、PNG、WebP 图片，MP4 视频，以及 MP3、WAV、
                        M4A、AAC 音频。单个文件最大 250 MB。
                      </p>

                      <div
                        style={{
                          display: "grid",
                          gap: 10,
                        }}
                      >
                        <label>
                          <span style={labelStyle}>上传图片</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                            multiple
                            disabled={busy}
                            onChange={(event) => {
                              void uploadProjectFiles(
                                project,
                                event.target.files,
                              );
                              event.target.value = "";
                            }}
                            style={{ ...inputStyle, padding: 9 }}
                          />
                        </label>

                        <label>
                          <span style={labelStyle}>上传视频</span>
                          <input
                            type="file"
                            accept="video/mp4,.mp4"
                            multiple
                            disabled={busy}
                            onChange={(event) => {
                              void uploadProjectFiles(
                                project,
                                event.target.files,
                              );
                              event.target.value = "";
                            }}
                            style={{ ...inputStyle, padding: 9 }}
                          />
                        </label>

                        <label>
                          <span style={labelStyle}>音频用途</span>
                          <select
                            style={inputStyle}
                            value={audioKind}
                            disabled={busy}
                            onChange={(event) =>
                              setAudioKind(
                                event.target.value as "voice" | "music",
                              )
                            }
                          >
                            <option value="voice">配音 / 旁白</option>
                            <option value="music">背景音乐</option>
                          </select>
                        </label>

                        <label>
                          <span style={labelStyle}>
                            上传配音 / 背景音乐
                          </span>
                          <input
                            type="file"
                            accept="audio/mpeg,audio/wav,audio/mp4,audio/aac,.mp3,.wav,.m4a,.aac"
                            multiple
                            disabled={busy}
                            onChange={(event) => {
                              void uploadProjectFiles(
                                project,
                                event.target.files,
                                audioKind,
                              );
                              event.target.value = "";
                            }}
                            style={{ ...inputStyle, padding: 9 }}
                          />
                        </label>
                      </div>

                      {busy && (
                        <p
                          role="status"
                          style={{
                            color: "#175cd3",
                            fontSize: 13,
                            margin: "12px 0",
                          }}
                        >
                          正在上传并验证素材，请不要关闭页面…
                        </p>
                      )}

                      {assetErrors[project.id] && (
                        <p
                          role="alert"
                          style={errorStyle}
                        >
                          {assetErrors[project.id]}
                        </p>
                      )}

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 10,
                          margin: "14px 0 8px",
                        }}
                      >
                        <strong style={{ fontSize: 13 }}>
                          已保存素材（{assets.length}）
                        </strong>

                        <button
                          disabled={busy}
                          onClick={() => void loadProjectAssets(project)}
                          style={{
                            ...buttonStyle("secondary"),
                            padding: "6px 10px",
                            fontSize: 12,
                          }}
                        >
                          刷新素材
                        </button>
                      </div>

                      {assets.length === 0 ? (
                        <p
                          style={{
                            margin: 0,
                            color: "#98a2b3",
                            fontSize: 12,
                          }}
                        >
                          尚未上传素材。
                        </p>
                      ) : (
                        <div style={{ display: "grid", gap: 8 }}>
                          {assets.map((asset) => {
                            const checked = selectedIds.includes(asset.id);

                            return (
                              <div
                                key={asset.id}
                                style={{
                                  display: "flex",
                                  flexWrap: "wrap",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 8,
                                  border: checked
                                    ? "1px solid #84caff"
                                    : "1px solid #e4e7ec",
                                  background: checked ? "#eff8ff" : "#fff",
                                  borderRadius: 9,
                                  padding: 10,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 10,
                                    minWidth: 0,
                                    flex: 1,
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={
                                      busy ||
                                      localRenderState?.status === "loading"
                                    }
                                    onChange={(event) =>
                                      toggleProjectAsset(
                                        project,
                                        asset,
                                        event.target.checked,
                                      )
                                    }
                                    aria-label={`选择素材 ${asset.fileName}`}
                                    style={{
                                      width: 18,
                                      height: 18,
                                      flexShrink: 0,
                                    }}
                                  />

                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <strong
                                      style={{
                                        display: "block",
                                        fontSize: 13,
                                        overflowWrap: "anywhere",
                                      }}
                                    >
                                      {asset.fileName}
                                    </strong>

                                    <span
                                      style={{
                                        color: "#667085",
                                        fontSize: 11,
                                      }}
                                    >
                                      {formatAssetKind(asset.kind)} ·{" "}
                                      {formatBytes(asset.sizeBytes)} ·{" "}
                                      {asset.mimeType}
                                    </span>
{asset.kind === "video" && (
  <div style={{ marginTop: 10 }}>
    <video
      controls
      playsInline
      preload="metadata"
      src={`/api/media?assetId=${encodeURIComponent(
        asset.mediaAssetId,
      )}`}
      style={{
        display: "block",
        width: "100%",
        maxWidth: 360,
        maxHeight: 480,
        borderRadius: 10,
        background: "#000",
      }}
    />

    <a
      href={`/api/media?assetId=${encodeURIComponent(
        asset.mediaAssetId,
      )}&download=1`}
      download
      style={{
        display: "inline-block",
        marginTop: 8,
        color: "#175cd3",
        fontSize: 12,
        fontWeight: 650,
      }}
    >
      下载原始视频
    </a>
  </div>
)}
                                  </div>
                                </div>

                                <button
                                  disabled={
                                    busy ||
                                    localRenderState?.status === "loading"
                                  }
                                  onClick={() =>
                                    void removeProjectAsset(project, asset)
                                  }
                                  style={{
                                    ...buttonStyle("danger"),
                                    padding: "6px 10px",
                                    fontSize: 12,
                                  }}
                                >
                                  删除
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div
                        style={{
                          marginTop: 12,
                          padding: 12,
                          borderRadius: 10,
                          background: "#fff",
                          border: "1px solid #e4e7ec",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <strong style={{ fontSize: 13 }}>
                            本地合成素材选择
                          </strong>

                          <span
                            style={{
                              color: "#475467",
                              fontSize: 12,
                            }}
                          >
                            已选 {selected.length} 个
                          </span>
                        </div>

                        <p
                          style={{
                            color: "#667085",
                            fontSize: 12,
                            lineHeight: 1.6,
                            margin: "7px 0 0",
                          }}
                        >
                          至少选择一个图片或视频；配音和背景音乐均为可选项，
                          各最多选择一个。
                        </p>

                        {selectionError && selected.length > 0 && (
                          <p
                            role="alert"
                            style={{
                              color: "#b42318",
                              fontSize: 12,
                              margin: "8px 0 0",
                            }}
                          >
                            {selectionError}
                          </p>
                        )}

                        <button
                          disabled={
                            busy ||
                            localRenderState?.status === "loading" ||
                            Boolean(selectionError) ||
                            selected.length === 0
                          }
                          onClick={() =>
                            void renderLocalProject(project)
                          }
                          style={{
                            ...buttonStyle("success"),
                            width: "100%",
                            marginTop: 12,
                            opacity:
                              busy ||
                              localRenderState?.status === "loading" ||
                              Boolean(selectionError) ||
                              selected.length === 0
                                ? 0.55
                                : 1,
                          }}
                        >
                          {localRenderState?.status === "loading"
                            ? "正在本地合成 MP4…"
                            : `本地免费合成 MP4（${selected.length} 个素材）`}
                        </button>

                        <p
                          style={{
                            color: "#667085",
                            fontSize: 11,
                            lineHeight: 1.5,
                            margin: "8px 0 0",
                          }}
                        >
                          使用服务器 FFmpeg 合成用户上传素材，不调用付费图片、
                          视频或配音生成供应商。
                        </p>
                      </div>
                    </section>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        marginTop: 14,
                      }}
                    >
                      <small style={{ color: "#98a2b3" }}>
                        创建于{" "}
                        {new Date(project.createdAt).toLocaleString()}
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
                          disabled={planState?.status === "loading"}
                          onClick={() => void planProject(project)}
                          style={{
                            ...buttonStyle("primary"),
                            padding: "7px 11px",
                          }}
                        >
                          {planState?.status === "loading"
                            ? "规划中…"
                            : "生成制作规划"}
                        </button>

                        <button
                          disabled={renderState?.status === "loading"}
                          onClick={() => void renderProject(project)}
                          style={{
                            ...buttonStyle("primary"),
                            padding: "7px 11px",
                          }}
                        >
                          {renderState?.status === "loading"
                            ? "付费生成中…"
                            : "付费 AI 生成（需确认）"}
                        </button>

                        <button
                          onClick={() => void removeProject(project.id)}
                          style={{
                            ...buttonStyle("danger"),
                            padding: "7px 11px",
                          }}
                        >
                          删除项目
                        </button>
                      </div>
                    </div>

                    {planState?.status === "loading" && (
                      <p role="status" style={statusStyle}>
                        正在生成制作规划…
                      </p>
                    )}

                    {planState?.status === "error" && (
                      <p role="alert" style={errorStyle}>
                        {planState.error || "制作规划生成失败"}
                      </p>
                    )}

                    {renderState?.status === "loading" && (
                      <p role="status" style={statusStyle}>
                        正在调用已授权的媒体供应商生成素材并渲染成片…
                      </p>
                    )}

                    {renderState?.status === "error" && (
                      <p role="alert" style={errorStyle}>
                        {renderState.error || "成片生成失败"}
                      </p>
                    )}

                    {renderState?.status === "success" &&
                      renderState.videoUrl && (
                        <div
                          style={{
                            marginTop: 14,
                            borderTop: "1px solid #e4e7ec",
                            paddingTop: 14,
                          }}
                        >
                          <p style={{ fontSize: 13, fontWeight: 650 }}>
                            付费成片已生成
                          </p>

                          <video
                            controls
                            preload="metadata"
                            src={renderState.videoUrl}
                            style={{
                              width: "100%",
                              borderRadius: 12,
                              background: "#000",
                            }}
                          />

                          <a
                            href={renderState.videoUrl}
                            download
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
                            下载付费成片
                          </a>
                        </div>
                      )}

                    {localRenderState?.status === "loading" && (
                      <p role="status" style={statusStyle}>
                        正在从 R2 读取已选素材，使用服务器 FFmpeg 合成 MP4。
                        本次不调用付费媒体生成供应商。
                      </p>
                    )}

                    {localRenderState?.status === "error" && (
                      <p role="alert" style={errorStyle}>
                        {localRenderState.error || "本地合成失败"}
                      </p>
                    )}

                    {localRenderState?.status === "success" &&
                      localRenderState.videoUrl && (
                        <div
                          style={{
                            marginTop: 14,
                            borderTop: "1px solid #e4e7ec",
                            paddingTop: 14,
                          }}
                        >
                          <p
                            style={{
                              fontSize: 13,
                              fontWeight: 650,
                              color: "#067647",
                            }}
                          >
                            本地 MP4 合成成功
                          </p>

                          <video
                            controls
                            preload="metadata"
                            src={localRenderState.videoUrl}
                            style={{
                              width: "100%",
                              borderRadius: 12,
                              background: "#000",
                            }}
                          />

                          <a
                            href={`${localRenderState.videoUrl}&download=1`}
                            download
                            style={{
                              display: "inline-block",
                              marginTop: 10,
                              padding: "7px 11px",
                              borderRadius: 10,
                              background: "#ecfdf3",
                              color: "#067647",
                              fontSize: 13,
                              fontWeight: 650,
                              textDecoration: "none",
                            }}
                          >
                            下载本地合成 MP4
                          </a>
                        </div>
                      )}

                    {planState?.status === "success" && (
                      <div
                        style={{
                          marginTop: 14,
                          borderTop: "1px solid #e4e7ec",
                          paddingTop: 14,
                        }}
                      >
                        {planState.plan?.summary && (
                          <p
                            style={{
                              color: "#344054",
                              fontSize: 14,
                              lineHeight: 1.6,
                            }}
                          >
                            {planState.plan.summary}
                          </p>
                        )}

                        {scenes.map((scene, index) => (
                          <div
                            key={
                              scene.id ||
                              `${project.id}-scene-${index}`
                            }
                            style={{
                              border: "1px solid #e4e7ec",
                              borderRadius: 12,
                              padding: 12,
                              marginTop: 10,
                              background: "#fafbfc",
                            }}
                          >
                            <strong style={{ fontSize: 14 }}>
                              {scene.title || `分镜 ${index + 1}`}
                            </strong>

                            {typeof scene.durationSeconds === "number" && (
                              <span
                                style={{
                                  marginLeft: 8,
                                  color: "#667085",
                                  fontSize: 12,
                                }}
                              >
                                {scene.durationSeconds} 秒
                              </span>
                            )}

                            {scene.description && (
                              <p style={sceneTextStyle}>
                                {scene.description}
                              </p>
                            )}

                            {scene.narration && (
                              <p style={sceneTextStyle}>
                                <strong>旁白：</strong>
                                {scene.narration}
                              </p>
                            )}

                            {scene.visualPrompt && (
                              <p style={sceneTextStyle}>
                                <strong>画面提示：</strong>
                                {scene.visualPrompt}
                              </p>
                            )}

                            {scene.videoPrompt && (
                              <p style={sceneTextStyle}>
                                <strong>视频提示：</strong>
                                {scene.videoPrompt}
                              </p>
                            )}
                          </div>
                        ))}

                        {warnings.length > 0 && (
                          <ul
                            style={{
                              marginTop: 12,
                              padding: "10px 12px 10px 26px",
                              background: "#fffaeb",
                              borderRadius: 10,
                              color: "#93370d",
                              fontSize: 12,
                              lineHeight: 1.55,
                            }}
                          >
                            {warnings.map((warning, index) => (
                              <li key={`${project.id}-warning-${index}`}>
                                {warning}
                              </li>
                            ))}
                          </ul>
                        )}

                        <p
                          style={{
                            color: "#98a2b3",
                            fontSize: 11,
                            marginTop: 10,
                          }}
                        >
                          规划结果不代表已生成图片、视频或配音资产。
                        </p>
                      </div>
                    )}
                  </article>
                );
              })}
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
          AIOS Content Factory · User-owned media assets.
          上传素材由用户主动选择；付费媒体生成需要单独确认授权。
          本地合成使用用户上传素材，不触发付费生成。
          项目使用本浏览器匿名会话标识归属；清除 Cookie 或更换浏览器可能无法找回原项目。
        </footer>
      </div>
    </main>
  );
}

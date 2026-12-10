export type ContentFactoryProjectStatus =
  | "draft"
  | "submitted";

export type ContentFactoryAspectRatio =
  | "9:16"
  | "16:9"
  | "1:1";

export type ContentFactoryLanguage =
  | "zh-CN"
  | "en"
  | "ja";

export interface ContentFactoryProjectInput {
  title: string;
  businessType: string;
  platform: string;
  goal: string;
  productDescription: string;
  audience: string;
  style: string;
  durationSeconds: 15 | 30 | 45 | 60;
  aspectRatio: ContentFactoryAspectRatio;
  language: ContentFactoryLanguage;
  budgetRange: string;
}

export interface ContentFactoryProject
  extends ContentFactoryProjectInput {
  id: string;
  ownerId: string;
  status: ContentFactoryProjectStatus;
  createdAt: number;
  updatedAt: number;
}

export interface ContentFactorySession {
  ownerId: string;
  expiresAt: number;
}

export type ContentFactoryMediaKind =
  | "image"
  | "video"
  | "audio"
  | "music";

export interface ContentFactoryMediaAsset {
  id: string;
  projectId: string;
  ownerId: string;
  kind: ContentFactoryMediaKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  createdAt: number;
}

export interface ContentFactoryMediaAssetPublic {
  id: string;
  projectId: string;
  kind: ContentFactoryMediaKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
  url: string;
}

export interface ContentFactorySceneAssetRef {
  assetId: string;
  kind: "image" | "video";
}

export interface ContentFactoryScene {
  index: number;
  durationSeconds: number;
  visualAssetId?: string;
  voiceAssetId?: string;
  musicAssetId?: string;
  caption?: string;
}

export interface ContentFactoryRenderRequest {
  projectId: string;
  scenes: ContentFactoryScene[];
  silent?: boolean;
}

export interface ContentFactoryRenderResult {
  projectId: string;
  assetId: string;
  url: string;
  sizeBytes: number;
  durationSeconds: number;
  silent: boolean;
  createdAt: number;
}

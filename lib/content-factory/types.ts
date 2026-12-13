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

export type ContentFactorySceneType =
  | "image"
  | "video";

export type ContentFactoryCropMode =
  | "cover"
  | "contain";

export type ContentFactoryTransitionType =
  | "none"
  | "fade"
  | "slide-left"
  | "slide-right";

export interface ContentFactoryScene {
  id: string;
  type: ContentFactorySceneType;
  assetId: string;
  durationSeconds: number;
  cropMode: ContentFactoryCropMode;
  transition: ContentFactoryTransitionType;
  order: number;
}

export interface ContentFactorySubtitleTrack {
  id: string;
  label: string;
  language: ContentFactoryLanguage;
  enabled: boolean;
  content: string;
}

export interface ContentFactoryAudioConfig {
  enabled: boolean;
  assetId: string | null;
  volume: number;
  loop: boolean;
}

export interface ContentFactoryCompositionConfig {
  scenes: ContentFactoryScene[];
  subtitles: ContentFactorySubtitleTrack[];
  audio: ContentFactoryAudioConfig;
}

export interface ContentFactoryComposition
  extends ContentFactoryCompositionConfig {
  id: string;
  projectId: string;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
}

export type ContentFactoryCompositionInput =
  ContentFactoryCompositionConfig;

export type ContentFactoryCompositionConfigInput =
  ContentFactoryCompositionConfig;

export interface ContentFactoryCompositionValidationResult {
  valid: boolean;
  errors: string[];
  totalDurationSeconds: number;
}

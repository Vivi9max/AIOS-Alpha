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
  creativeBrief: string;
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

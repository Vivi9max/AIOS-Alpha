export interface StorageAdapter {
  mode: "redis" | "memory";

  get<T>(
    key: string
  ): Promise<T | null>;

  set<T>(
    key: string,
    value: T
  ): Promise<void>;

  delete(
    key: string
  ): Promise<void>;

  health(): Promise<{
    success: boolean;
    mode: "redis" | "memory";
    error?: string;
  }>;
}

export interface MediaAssetRecord {
  id: string;
  ownerUserId: string;
  projectId?: string;
  kind: "image" | "video" | "audio" | "other";
  mimeType: string;
  fileName: string;
  byteSize: number;
  storageKey: string;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown>;
}

export interface MediaAssetIndexEntry {
  assetId: string;
  ownerUserId: string;
  projectId?: string;
  storageKey: string;
  createdAt: string;
}

export interface ProjectMediaIndexEntry {
  assetId: string;
  projectId: string;
  ownerUserId: string;
  createdAt: string;
}
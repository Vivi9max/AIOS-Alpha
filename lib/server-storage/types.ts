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

export interface ProjectMediaIndexEntry {
  assetId: string;
  ownerUserId: string;
  projectId: string;
  createdAt: string;
}

export interface ProjectMediaIndexResult {
  success: boolean;
  entries: ProjectMediaIndexEntry[];
  error?: string;
}

export interface ProjectMediaIndexAdapter {
  addEntry(
    entry: ProjectMediaIndexEntry
  ): Promise<void>;

  removeEntry(
    ownerUserId: string,
    projectId: string,
    assetId: string
  ): Promise<void>;

  listEntries(
    ownerUserId: string,
    projectId: string
  ): Promise<ProjectMediaIndexResult>;
}
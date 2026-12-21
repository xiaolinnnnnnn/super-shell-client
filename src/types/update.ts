/** 与 Rust `update_runtime.rs` 返回结构对应的更新状态类型（camelCase） */

export type UpdatePhase =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "verifying"
  | "installing"
  | "error"
  | "unsupported";

export interface UpdateRelease {
  version: string;
  publishedAt?: string | null;
  mandatory?: boolean;
  notes: string[];
}

export interface UpdateRuntimeStatus {
  currentVersion: string;
  supported: boolean;
  latestVersion: string | null;
  available: boolean;
  mandatory: boolean;
  minSupportedVersion: string | null;
  publishedAt: string | null;
  notes: string[];
  fileName: string | null;
  downloadUrl: string | null;
  size: number | null;
  sha256: string | null;
  phase: string;
  progress: number;
  message: string;
  error: string | null;
  checkedAt: number | null;
  changelog: UpdateRelease[];
}

export interface UpdateCache {
  changelog: UpdateRelease[];
  latestVersion: string | null;
  publishedAt: string | null;
  notes: string[];
  updatedAt: number;
}

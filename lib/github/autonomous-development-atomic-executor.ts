import "server-only";

import {
  getGitHubBridgeConfig,
  resolveGitHubBridgeAuth,
} from "@/lib/github/bridge";

const DEFAULT_REPOSITORY = "Vivi9max/AIOS-Alpha";
const DEFAULT_BASE_BRANCH = "main";
const STAGING_PREFIX = "c169-8-ad-";
const MAX_FILES = 6;
const MAX_FILE_SIZE = 200_000;

const ALLOWED_PREFIXES = [
  "app/",
  "components/",
  "docs/",
  "lib/",
  "scripts/",
  "tests/",
  "test/",
  "public/",
  "styles/",
];

const BLOCKED_PATHS = [
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "vercel.json",
];

interface GitHubResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  status?: number;
}

interface GitHubRefResponse {
  ref?: string;
  object?: {
    sha?: string;
  };
}

/**
 * Git Database API response for:
 * GET /repos/{owner}/{repo}/git/commits/{commit_sha}
 *
 * Unlike the REST commit endpoint, the Git Database endpoint
 * returns `tree` at the top level of the response.
 */
interface GitHubCommitResponse {
  sha?: string;
  tree?: {
    sha?: string;
    url?: string;
  };
  parents?: Array<{
    sha?: string;
  }>;
}

interface GitHubBlobResponse {
  sha?: string;
}

interface GitHubTreeResponse {
  sha?: string;
}

export interface AutonomousAtomicFile {
  path: string;
  content: string;
}

export interface AutonomousAtomicSnapshot {
  repository: string;
  baseBranch: string;
  baseSha: string;
  stagingBranch: string;
  treeSha: string;
  stagingCommitSha: string;
  changedPaths: string[];
  executionBranch?: string;
  startingCommitSha?: string;
  explicitTargetBranch?: boolean;
}

export interface AutonomousAtomicExecutionResult {
  success: boolean;
  code: string;
  reason: string;
  snapshot?: AutonomousAtomicSnapshot;
}

function normalizeRepository(
  repository?: string,
): string {
  return (
    repository?.trim() ||
    process.env.GITHUB_REPOSITORY?.trim() ||
    DEFAULT_REPOSITORY
  ).replace(/^\/+|\/+$/g, "");
}

function normalizeBranch(
  branch?: string,
): string {
  return (
    branch?.trim() ||
    process.env.GITHUB_DEFAULT_BRANCH?.trim() ||
    DEFAULT_BASE_BRANCH
  );
}

function validateExplicitBranchName(
  branch: string,
): boolean {
  if (!branch) {
    return false;
  }

  if (
    branch.length > 255 ||
    branch.startsWith("/") ||
    branch.endsWith("/") ||
    branch.endsWith(".") ||
    branch.includes("..") ||
    branch.includes("//") ||
    branch.includes("@{") ||
    branch.includes("\\") ||
    branch.includes("~") ||
    branch.includes("^") ||
    branch.includes(":") ||
    branch.includes("?") ||
    branch.includes("*") ||
    branch.includes("[") ||
    branch.includes(" ") ||
    branch.includes("\t") ||
    branch.includes("\n") ||
    branch.includes("\r") ||
    /[\x00-\x1f\x7f]/.test(branch)
  ) {
    return false;
  }

  const segments = branch.split("/");

  return segments.every(
    (segment) =>
      segment.length > 0 &&
      !segment.startsWith(".") &&
      !segment.endsWith(".lock"),
  );
}

function normalizePath(
  path: string,
): string {
  return path
    .trim()
    .replace(/^\/+/, "")
    .replace(/\\/g, "/");
}

function isAllowedPath(
  path: string,
): boolean {
  const normalized = normalizePath(path);

  if (!normalized) {
    return false;
  }

  if (
    normalized.includes("..") ||
    normalized.includes("\0") ||
    normalized.startsWith(".git/") ||
    normalized.startsWith(".github/") ||
    normalized.startsWith(".env")
  ) {
    return false;
  }

  if (
    BLOCKED_PATHS.includes(normalized)
  ) {
    return false;
  }

  return ALLOWED_PREFIXES.some(
    (prefix) =>
      normalized.startsWith(prefix),
  );
}

function validateFiles(
  files: AutonomousAtomicFile[],
): AutonomousAtomicFile[] {
  if (
    files.length === 0
  ) {
    throw new Error(
      "AIOS_ATOMIC_NO_FILES",
    );
  }

  if (
    files.length > MAX_FILES
  ) {
    throw new Error(
      "AIOS_ATOMIC_FILE_LIMIT_EXCEEDED",
    );
  }

  const seen = new Set<string>();

  return files.map(
    (file) => {
      const path =
        normalizePath(
          file.path,
        );

      if (
        !isAllowedPath(path)
      ) {
        throw new Error(
          `AIOS_ATOMIC_PATH_REJECTED: ${path}`,
        );
      }

      if (
        seen.has(path)
      ) {
        throw new Error(
          `AIOS_ATOMIC_DUPLICATE_PATH: ${path}`,
        );
      }

      seen.add(path);

      if (
        typeof file.content !==
        "string"
      ) {
        throw new Error(
          `AIOS_ATOMIC_CONTENT_INVALID: ${path}`,
        );
      }

      if (
        file.content.length >
        MAX_FILE_SIZE
      ) {
        throw new Error(
          `AIOS_ATOMIC_FILE_TOO_LARGE: ${path}`,
        );
      }

      if (
        !file.content.trim()
      ) {
        throw new Error(
          `AIOS_ATOMIC_EMPTY_FILE: ${path}`,
        );
      }

      return {
        path,
        content:
          file.content,
      };
    },
  );
}

function buildStagingBranch(
  taskId?: string,
): string {
  const normalized =
    (taskId ||
      `task-${Date.now()}`)
      .trim()
      .replace(
        /[^a-zA-Z0-9_-]+/g,
        "-",
      )
      .replace(
        /^-+|-+$/g,
        "",
      )
      .slice(0, 48);

  return `${STAGING_PREFIX}${
    normalized ||
    `task-${Date.now()}`
  }`;
}

async function githubRequest<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string,
): Promise<GitHubResponse<T>> {
  const config =
    getGitHubBridgeConfig();

  const token =
    accessToken ||
    config.token;

  if (!token) {
    return {
      success: false,
      status: 503,
      error:
        "GitHub authentication is not configured.",
    };
  }

  const response =
    await fetch(
      `${config.apiBaseUrl}${path}`,
      {
        ...options,
        cache: "no-store",
        headers: {
          Accept:
            "application/vnd.github+json",
          Authorization:
            `Bearer ${token}`,
          "X-GitHub-Api-Version":
            "2022-11-28",
          ...(options.body
            ? {
                "Content-Type":
                  "application/json",
              }
            : {}),
          ...(options.headers || {}),
        },
      },
    );

  const body =
    await response.text();

  let data: unknown;

  if (body) {
    try {
      data = JSON.parse(
        body,
      );
    } catch {
      data = body;
    }
  }

  if (!response.ok) {
    let message =
      `GitHub API request failed with ${response.status}.`;

    if (
      typeof data ===
        "object" &&
      data !== null &&
      "message" in data &&
      typeof (
        data as {
          message?: unknown;
        }
      ).message ===
        "string"
    ) {
      message =
        (
          data as {
            message: string;
          }
        ).message;
    }

    return {
      success: false,
      status:
        response.status,
      error: message,
    };
  }

  return {
    success: true,
    status:
      response.status,
    data:
      data as T,
  };
}

async function getBranchSha(
  repository: string,
  branch: string,
  accessToken: string,
): Promise<string> {
  const result =
    await githubRequest<GitHubRefResponse>(
      `/repos/${repository}/git/ref/heads/${encodeURIComponent(
        branch,
      )}`,
      {},
      accessToken,
    );

  const sha =
    result.data?.object?.sha;

  if (
    !result.success ||
    !sha
  ) {
    throw new Error(
      result.error ||
        `AIOS_ATOMIC_BRANCH_READ_FAILED: ${branch}`,
    );
  }

  return sha;
}

async function getCommitTreeSha(
  repository: string,
  commitSha: string,
  accessToken: string,
): Promise<string> {
  const result =
    await githubRequest<GitHubCommitResponse>(
      `/repos/${repository}/git/commits/${encodeURIComponent(
        commitSha,
      )}`,
      {},
      accessToken,
    );

  const treeSha =
    result.data?.tree?.sha;

  if (
    !result.success ||
    !treeSha
  ) {
    throw new Error(
      result.error ||
        "AIOS_ATOMIC_BASE_TREE_READ_FAILED",
    );
  }

  return treeSha;
}

async function createBlob(
  repository: string,
  content: string,
  accessToken: string,
): Promise<string> {
  const result =
    await githubRequest<GitHubBlobResponse>(
      `/repos/${repository}/git/blobs`,
      {
        method: "POST",
        body: JSON.stringify({
          content,
          encoding: "utf-8",
        }),
      },
      accessToken,
    );

  const sha =
    result.data?.sha;

  if (
    !result.success ||
    !sha
  ) {
    throw new Error(
      result.error ||
        "AIOS_ATOMIC_BLOB_CREATE_FAILED",
    );
  }

  return sha;
}

async function createTree(
  repository: string,
  baseTreeSha: string,
  files: AutonomousAtomicFile[],
  accessToken: string,
): Promise<string> {
  const tree = [];

  for (
    const file of files
  ) {
    const blobSha =
      await createBlob(
        repository,
        file.content,
        accessToken,
      );

    tree.push({
      path:
        file.path,
      mode:
        "100644",
      type:
        "blob",
      sha:
        blobSha,
    });
  }

  const result =
    await githubRequest<GitHubTreeResponse>(
      `/repos/${repository}/git/trees`,
      {
        method: "POST",
        body: JSON.stringify({
          base_tree:
            baseTreeSha,
          tree,
        }),
      },
      accessToken,
    );

  const treeSha =
    result.data?.sha;

  if (
    !result.success ||
    !treeSha
  ) {
    throw new Error(
      result.error ||
        "AIOS_ATOMIC_TREE_CREATE_FAILED",
    );
  }

  return treeSha;
}

async function createCommit(
  repository: string,
  objective: string,
  commitMessage: string | undefined,
  treeSha: string,
  parentSha: string,
  accessToken: string,
): Promise<string> {
  const normalizedObjective =
    objective
      .replace(
        /[^a-zA-Z0-9 _-]+/g,
        " ",
      )
      .replace(
        /\s+/g,
        " ",
      )
      .trim()
      .slice(0, 72);

  const message =
    commitMessage?.trim() ||
    `feat(C169.8): autonomous atomic development${
      normalizedObjective
        ? ` ${normalizedObjective}`
        : ""
    }`;

  const result =
    await githubRequest<GitHubCommitResponse>(
      `/repos/${repository}/git/commits`,
      {
        method: "POST",
        body: JSON.stringify({
          message,
          tree:
            treeSha,
          parents: [
            parentSha,
          ],
        }),
      },
      accessToken,
    );

  const commitSha =
    result.data?.sha;

  if (
    !result.success ||
    !commitSha
  ) {
    throw new Error(
      result.error ||
        "AIOS_ATOMIC_COMMIT_CREATE_FAILED",
    );
  }

  return commitSha;
}

async function createBranch(
  repository: string,
  branch: string,
  commitSha: string,
  accessToken: string,
): Promise<void> {
  const result =
    await githubRequest<unknown>(
      `/repos/${repository}/git/refs`,
      {
        method: "POST",
        body: JSON.stringify({
          ref:
            `refs/heads/${branch}`,
          sha:
            commitSha,
        }),
      },
      accessToken,
    );

  if (
    !result.success
  ) {
    throw new Error(
      result.error ||
        `AIOS_ATOMIC_STAGING_BRANCH_CREATE_FAILED: ${branch}`,
    );
  }
}

async function verifyStagingHead(
  repository: string,
  branch: string,
  expectedSha: string,
  accessToken: string,
  reasonCode: string,
): Promise<void> {
  const actualSha =
    await getBranchSha(
      repository,
      branch,
      accessToken,
    );

  if (
    actualSha !==
    expectedSha
  ) {
    throw new Error(
      reasonCode,
    );
  }
}

async function resolveExplicitTargetBranch(
  repository: string,
  targetBranch: string,
  accessToken: string,
): Promise<{
  branch: string;
  headSha: string;
}> {
  const branch = targetBranch.trim();

  if (!validateExplicitBranchName(branch)) {
    throw new Error(
      `BRANCH_RESOLUTION_FAILED: invalid branch name "${branch}".`,
    );
  }

  const result =
    await githubRequest<GitHubRefResponse>(
      `/repos/${repository}/git/ref/heads/${branch
        .split("/")
        .map((segment) =>
          encodeURIComponent(segment),
        )
        .join("/")}`,
      {},
      accessToken,
    );

  if (!result.success) {
    if (result.status === 404) {
      throw new Error(
        `BRANCH_RESOLUTION_FAILED: branch "${branch}" does not exist in ${repository}.`,
      );
    }

    throw new Error(
      `BRANCH_RESOLUTION_FAILED: unable to resolve branch "${branch}" in ${repository}: ${
        result.error ||
        "unknown GitHub error"
      }`,
    );
  }

  const headSha = result.data?.object?.sha;

  if (!headSha) {
    throw new Error(
      `BRANCH_RESOLUTION_FAILED: branch "${branch}" resolved without a HEAD commit.`,
    );
  }

  return {
    branch,
    headSha,
  };
}

async function updateBranchHead(
  repository: string,
  branch: string,
  commitSha: string,
  accessToken: string,
): Promise<void> {
  const result =
    await githubRequest<GitHubRefResponse>(
      `/repos/${repository}/git/refs/heads/${branch
        .split("/")
        .map((segment) =>
          encodeURIComponent(segment),
        )
        .join("/")}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          sha: commitSha,
          force: false,
        }),
      },
      accessToken,
    );

  if (!result.success) {
    throw new Error(
      `WRITE_FAILED: unable to update branch "${branch}" head: ${
        result.error ||
        "unknown GitHub error"
      }`,
    );
  }
}

interface GitHubContentsResponse {
  type?: string;
  encoding?: string;
  content?: string;
  path?: string;
  sha?: string;
}

function decodeBase64Strict(
  value: string,
): Buffer {
  const normalized =
    value.replace(/\s+/g, "");

  if (
    !normalized ||
    normalized.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)
  ) {
    throw new Error(
      "AIOS_ATOMIC_CONTENTS_BASE64_INVALID",
    );
  }

  return Buffer.from(normalized, "base64");
}

function decodeUtf8Strict(
  bytes: Buffer,
): string {
  try {
    return new TextDecoder("utf-8", {
      fatal: true,
    }).decode(bytes);
  } catch {
    throw new Error(
      "AIOS_ATOMIC_CONTENTS_UTF8_INVALID",
    );
  }
}

async function verifyContentsReadback(
  repository: string,
  stagingCommitSha: string,
  files: AutonomousAtomicFile[],
  accessToken: string,
): Promise<void> {
  for (
    const file of files
  ) {
    const result =
      await githubRequest<GitHubContentsResponse>(
        `/repos/${repository}/contents/${file.path
          .split("/")
          .map((segment) =>
            encodeURIComponent(segment),
          )
          .join("/")}?ref=${encodeURIComponent(
          stagingCommitSha,
        )}`,
        {},
        accessToken,
      );

    if (
      !result.success
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_READ_FAILED",
      );
    }

    const data =
      result.data;

    if (
      !data ||
      typeof data !== "object"
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_READ_FAILED",
      );
    }

    if (
      data.type !== "file"
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_TYPE_INVALID",
      );
    }

    if (
      data.path !== file.path
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_PATH_MISMATCH",
      );
    }

    if (
      data.encoding !== "base64"
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_ENCODING_INVALID",
      );
    }

    if (
      typeof data.content !== "string" ||
      !data.content
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_CONTENT_MISSING",
      );
    }

    if (
      typeof data.sha !== "string" ||
      !data.sha
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_BLOB_SHA_MISSING",
      );
    }

    const bytes =
      decodeBase64Strict(
        data.content,
      );

    const decoded =
      decodeUtf8Strict(
        bytes,
      );

    if (
      decoded !== file.content
    ) {
      throw new Error(
        "AIOS_ATOMIC_CONTENTS_CONTENT_MISMATCH",
      );
    }
  }
}

export async function executeAtomicStaging(
  input: {
    objective: string;
    taskId: string;
    repository?: string;
    baseBranch?: string;
    targetBranch?: string;
    files: AutonomousAtomicFile[];
    accessToken?: string;
    commitMessage?: string;
  },
): Promise<AutonomousAtomicExecutionResult> {
  const repository =
    normalizeRepository(
      input.repository,
    );

  const explicitTargetBranch =
    typeof input.targetBranch === "string" &&
    input.targetBranch.trim().length > 0;

  const baseBranch =
    explicitTargetBranch
      ? input.targetBranch!.trim()
      : normalizeBranch(
          input.baseBranch,
        );

  let files:
    AutonomousAtomicFile[];

  try {
    files =
      validateFiles(
        input.files,
      );
  } catch (error) {
    return {
      success: false,
      code:
        "AIOS_ATOMIC_INPUT_REJECTED",
      reason:
        error instanceof Error
          ? error.message
          : "Atomic staging input rejected.",
    };
  }

  const auth =
    input.accessToken
      ? {
          accessToken:
            input.accessToken,
        }
      : await resolveGitHubBridgeAuth();

  if (
    !auth.accessToken
  ) {
    return {
      success: false,
      code:
        "AIOS_ATOMIC_AUTH_UNAVAILABLE",
      reason:
        "AIOS does not have an authenticated GitHub execution context.",
    };
  }

  if (explicitTargetBranch) {
    try {
      const resolved =
        await resolveExplicitTargetBranch(
          repository,
          baseBranch,
          auth.accessToken,
        );

      const baseSha =
        resolved.headSha;

      const baseTreeSha =
        await getCommitTreeSha(
          repository,
          baseSha,
          auth.accessToken,
        );

      const treeSha =
        await createTree(
          repository,
          baseTreeSha,
          files,
          auth.accessToken,
        );

      const stagingCommitSha =
        await createCommit(
          repository,
          input.objective,
          input.commitMessage,
          treeSha,
          baseSha,
          auth.accessToken,
        );

      await updateBranchHead(
        repository,
        resolved.branch,
        stagingCommitSha,
        auth.accessToken,
      );

      await verifyStagingHead(
        repository,
        resolved.branch,
        stagingCommitSha,
        auth.accessToken,
        "BRANCH_HEAD_MISMATCH: target branch head did not match the new commit after write.",
      );

      await verifyContentsReadback(
        repository,
        stagingCommitSha,
        files,
        auth.accessToken,
      );

      await verifyStagingHead(
        repository,
        resolved.branch,
        stagingCommitSha,
        auth.accessToken,
        "BRANCH_HEAD_MISMATCH: target branch head did not match the new commit after contents readback.",
      );

      return {
        success: true,
        code:
          "AIOS_ATOMIC_TARGET_BRANCH_READY",
        reason:
          "AIOS committed atomically to the explicitly requested target branch without creating or switching to another branch.",
        snapshot: {
          repository,
          baseBranch:
            resolved.branch,
          baseSha,
          stagingBranch:
            resolved.branch,
          treeSha,
          stagingCommitSha,
          changedPaths:
            files.map(
              (file) =>
                file.path,
            ),
          executionBranch:
            resolved.branch,
          startingCommitSha:
            baseSha,
          explicitTargetBranch: true,
        },
      };
    } catch (error) {
      return {
        success: false,
        code:
          "AIOS_ATOMIC_STAGING_FAILED",
        reason:
          error instanceof Error
            ? error.message
            : "Atomic staging execution failed on explicit target branch.",
      };
    }
  }

  try {
    const baseSha =
      await getBranchSha(
        repository,
        baseBranch,
        auth.accessToken,
      );

    const baseTreeSha =
      await getCommitTreeSha(
        repository,
        baseSha,
        auth.accessToken,
      );

    const stagingBranch =
      buildStagingBranch(
        input.taskId,
      );

    const treeSha =
      await createTree(
        repository,
        baseTreeSha,
        files,
        auth.accessToken,
      );

    const stagingCommitSha =
      await createCommit(
        repository,
        input.objective,
        input.commitMessage,
        treeSha,
        baseSha,
        auth.accessToken,
      );

    await createBranch(
      repository,
      stagingBranch,
      stagingCommitSha,
      auth.accessToken,
    );

    await verifyStagingHead(
      repository,
      stagingBranch,
      stagingCommitSha,
      auth.accessToken,
      "AIOS_ATOMIC_STAGING_HEAD_BEFORE_CONTENTS_FAILED",
    );

    await verifyContentsReadback(
      repository,
      stagingCommitSha,
      files,
      auth.accessToken,
    );

    await verifyStagingHead(
      repository,
      stagingBranch,
      stagingCommitSha,
      auth.accessToken,
      "AIOS_ATOMIC_STAGING_HEAD_AFTER_CONTENTS_FAILED",
    );

    return {
      success: true,
      code:
        "AIOS_ATOMIC_STAGING_READY",
      reason:
        "AIOS created one atomic tree and one staging commit without modifying main.",
      snapshot: {
        repository,
        baseBranch,
        baseSha,
        stagingBranch,
        treeSha,
        stagingCommitSha,
        changedPaths:
          files.map(
            (file) =>
              file.path,
          ),
        executionBranch:
          stagingBranch,
        startingCommitSha:
          baseSha,
        explicitTargetBranch: false,
      },
    };
  } catch (error) {
    return {
      success: false,
      code:
        "AIOS_ATOMIC_STAGING_FAILED",
      reason:
        error instanceof Error
          ? error.message
          : "Atomic staging execution failed.",
    };
  }
}

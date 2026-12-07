import "server-only";

import { NextRequest, NextResponse } from "next/server";
import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";
import { resolveGitHubBridgeAuth } from "@/lib/github/bridge";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const REPOSITORY = "Vivi9max/AIOS-Alpha";
const GITHUB_API = "https://api.github.com";

function json(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function requireFounder(request: NextRequest) {
  if (!isFounderConfigured()) {
    return {
      ok: false as const,
      response: json(
        {
          ok: false,
          code: "FOUNDER_NOT_CONFIGURED",
          error: "Founder access is not configured.",
        },
        503,
      ),
    };
  }

  if (!isFounderRequest(request)) {
    return {
      ok: false as const,
      response: json(
        {
          ok: false,
          code: "FOUNDER_UNAUTHORIZED",
          error: "Founder authorization failed.",
        },
        401,
      ),
    };
  }

  return { ok: true as const };
}

function isValidBranchName(value: string) {
  return Boolean(
    value &&
    value.length <= 120 &&
    /^[A-Za-z0-9._/-]+$/.test(value) &&
    !value.startsWith("/") &&
    !value.endsWith("/") &&
    !value.includes("//") &&
    !value.includes("..") &&
    !value.endsWith(".") &&
    !value.endsWith(".lock") &&
    !/(^|\/)\./.test(value) &&
    !/(^|\/)\.lock($|\/)/.test(value),
  );
}

async function githubRequest<T>(
  path: string,
  token: string,
  init?: RequestInit,
): Promise<{
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}> {
  try {
    const response = await fetch(
      `${GITHUB_API}${path}`,
      {
        ...init,
        cache: "no-store",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          ...(init?.body
            ? { "Content-Type": "application/json" }
            : {}),
          ...init?.headers,
        },
      },
    );

    const text = await response.text();

    let data: unknown;

    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }

    if (!response.ok) {
      const message =
        data &&
        typeof data === "object" &&
        "message" in data &&
        typeof data.message === "string"
          ? data.message
          : `GitHub API returned HTTP ${response.status}.`;

      return {
        ok: false,
        status: response.status,
        error: message,
      };
    }

    return {
      ok: true,
      status: response.status,
      data: data as T,
    };
  } catch (error) {
    return {
      ok: false,
      status: 502,
      error:
        error instanceof Error
          ? error.message
          : "GitHub request failed.",
    };
  }
}

export async function GET(request: NextRequest) {
  const auth = requireFounder(request);

  if (!auth.ok) {
    return auth.response;
  }

  const githubAuth =
    await resolveGitHubBridgeAuth(request);

  if (!githubAuth.accessToken) {
    return json(
      {
        ok: false,
        code: "AUTONOMOUS_GITHUB_AUTH_REQUIRED",
        error: "Connect GitHub or configure a server-side GitHub token.",
      },
      503,
    );
  }

  const result = await githubRequest<
    Array<{
      name: string;
      protected?: boolean;
      commit?: {
        sha: string;
      };
    }>
  >(
    `/repos/${REPOSITORY}/branches?per_page=100`,
    githubAuth.accessToken,
  );

  if (!result.ok || !result.data) {
    return json(
      {
        ok: false,
        code: "GITHUB_BRANCH_LIST_FAILED",
        error: result.error || "Unable to list branches.",
      },
      result.status,
    );
  }

  return json({
    ok: true,
    repository: REPOSITORY,
    branches: result.data.map((item) => ({
      name: item.name,
      protected: item.protected === true,
      commitSha: item.commit?.sha,
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = requireFounder(request);

  if (!auth.ok) {
    return auth.response;
  }

  let body: Record<string, unknown>;

  try {
    body = await request.json();
  } catch {
    return json(
      {
        ok: false,
        code: "INVALID_JSON",
        error: "A valid JSON body is required.",
      },
      400,
    );
  }

  const branch = String(
    body.branch || body.newBranchName || "",
  ).trim();
  const baseBranch = String(body.baseBranch || "").trim();

  if (
    !isValidBranchName(branch) ||
    !isValidBranchName(baseBranch)
  ) {
    return json(
      {
        ok: false,
        code: "INVALID_BRANCH_NAME",
        error: "Both branch names must be valid Git branch names.",
      },
      400,
    );
  }

  if (branch === "main" || branch === baseBranch) {
    return json(
      {
        ok: false,
        code: "BRANCH_CREATION_NOT_ALLOWED",
        error: "Choose a new branch name different from main and the selected base branch.",
      },
      400,
    );
  }

  const githubAuth =
    await resolveGitHubBridgeAuth(request);

  if (!githubAuth.accessToken) {
    return json(
      {
        ok: false,
        code: "AUTONOMOUS_GITHUB_AUTH_REQUIRED",
        error: "Connect GitHub or configure a server-side GitHub token.",
      },
      503,
    );
  }

  const encodedBranch = encodeURIComponent(branch);
  const encodedBase = encodeURIComponent(baseBranch);

  const existing = await githubRequest(
    `/repos/${REPOSITORY}/branches/${encodedBranch}`,
    githubAuth.accessToken,
  );

  if (existing.ok) {
    return json(
      {
        ok: false,
        code: "BRANCH_ALREADY_EXISTS",
        error: "That branch already exists.",
      },
      409,
    );
  }

  if (existing.status !== 404) {
    return json(
      {
        ok: false,
        code: "GITHUB_BRANCH_CHECK_FAILED",
        error: existing.error || "Unable to verify branch name.",
      },
      existing.status,
    );
  }

  const base = await githubRequest<{
    commit?: {
      sha?: string;
    };
  }>(
    `/repos/${REPOSITORY}/branches/${encodedBase}`,
    githubAuth.accessToken,
  );

  const baseSha = base.data?.commit?.sha;

  if (!base.ok || !baseSha) {
    return json(
      {
        ok: false,
        code: "GITHUB_BASE_BRANCH_NOT_FOUND",
        error: base.error || "The selected base branch does not exist.",
      },
      base.status || 404,
    );
  }

  const created = await githubRequest(
    `/repos/${REPOSITORY}/git/refs`,
    githubAuth.accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        ref: `refs/heads/${branch}`,
        sha: baseSha,
      }),
    },
  );

  if (!created.ok) {
    return json(
      {
        ok: false,
        code: "GITHUB_BRANCH_CREATE_FAILED",
        error: created.error || "GitHub could not create the branch.",
      },
      created.status,
    );
  }

  return json(
    {
      ok: true,
      repository: REPOSITORY,
      branch,
      baseBranch,
      message: "Branch created successfully.",
    },
    201,
  );
}

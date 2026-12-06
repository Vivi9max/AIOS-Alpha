import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  assertSameOrigin,
  createContentFactorySession,
  readContentFactorySession,
  setContentFactorySessionCookie,
} from "@/lib/content-factory/auth";

import {
  createProject,
  deleteOwnerProject,
  listOwnerProjects,
} from "@/lib/content-factory/store";

import type {
  ContentFactoryProjectInput,
  ContentFactoryProjectStatus,
} from "@/lib/content-factory/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function json(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(
    body,
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type":
          "application/json; charset=utf-8",
      },
    },
  );
}

function cleanText(
  value: unknown,
  max: number,
  fallback = "",
): string | null {
  if (typeof value !== "string") {
    return fallback;
  }

  const result = value.trim();

  if (result.length > max) {
    return null;
  }

  return result || fallback;
}

function parseInput(
  value: unknown,
): {
  input: ContentFactoryProjectInput;
  status: ContentFactoryProjectStatus;
} | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const data =
    value as Record<string, unknown>;

  const title =
    cleanText(data.title, 100);

  const businessType =
    cleanText(data.businessType, 80, "Other");

  const platform =
    cleanText(data.platform, 80, "Not specified");

  const goal =
    cleanText(data.goal, 120, "Not specified");

  const productDescription =
    cleanText(data.productDescription, 3000);

  const audience =
    cleanText(data.audience, 300, "");

  const style =
    cleanText(data.style, 200, "Commercial");

  const budgetRange =
    cleanText(data.budgetRange, 100, "To be discussed");

  const creativeBrief =
    cleanText(data.creativeBrief, 5000, "");

  const duration =
    Number(data.durationSeconds);

  const aspectRatio =
    data.aspectRatio;

  const language =
    data.language;

  const status =
    data.status === "submitted"
      ? "submitted"
      : data.status === "draft" ||
          data.status === undefined
        ? "draft"
        : null;

  if (
    !title ||
    !productDescription ||
    businessType === null ||
    platform === null ||
    goal === null ||
    audience === null ||
    style === null ||
    budgetRange === null ||
    creativeBrief === null ||
    ![15, 30, 45, 60].includes(duration) ||
    !["9:16", "16:9", "1:1"].includes(
      String(aspectRatio),
    ) ||
    !["zh-CN", "en", "ja"].includes(
      String(language),
    ) ||
    !status
  ) {
    return null;
  }

  return {
    input: {
      title,
      businessType,
      platform,
      goal,
      productDescription,
      audience,
      style,
      durationSeconds:
        duration as 15 | 30 | 45 | 60,
      aspectRatio:
        aspectRatio as "9:16" | "16:9" | "1:1",
      language:
        language as "zh-CN" | "en" | "ja",
      budgetRange,
      creativeBrief,
    },
    status,
  };
}

function storeError(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "Content Factory storage failed.";

  const unavailable =
    message.includes(
      "CONTENT_FACTORY_REQUIRES_REDIS",
    );

  return json(
    {
      success: false,
      code: unavailable
        ? "REDIS_REQUIRED"
        : "CONTENT_FACTORY_STORAGE_ERROR",
      error: unavailable
        ? "项目存储暂不可用。请管理员检查 Redis 配置与连接。"
        : "项目存储失败，请稍后重试。",
    },
    unavailable ? 503 : 500,
  );
}

export async function GET(
  request: NextRequest,
) {
  let session =
    readContentFactorySession(request);

  if (!session) {
    try {
      const created =
        createContentFactorySession();

      const response = json({
        success: true,
        projects: [],
      });

      setContentFactorySessionCookie(
        response,
        created.token,
      );

      return response;
    } catch {
      return json(
        {
          success: false,
          code: "SESSION_SECRET_REQUIRED",
          error: "客户会话服务尚未配置。",
        },
        503,
      );
    }
  }

  try {
    const projects =
      await listOwnerProjects(session.ownerId);

    return json({
      success: true,
      projects,
    });
  } catch (error) {
    return storeError(error);
  }
}

export async function POST(
  request: NextRequest,
) {
  if (!assertSameOrigin(request)) {
    return json(
      {
        success: false,
        error: "Invalid request origin.",
      },
      403,
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return json(
      {
        success: false,
        error: "Invalid JSON body.",
      },
      400,
    );
  }

  const parsed =
    parseInput(body);

  if (!parsed) {
    return json(
      {
        success: false,
        error: "请检查必填字段和输入长度。",
      },
      400,
    );
  }

  let session =
    readContentFactorySession(request);

  let newSessionToken: string | null = null;

  if (!session) {
    try {
      const created =
        createContentFactorySession();

      session = created.session;
      newSessionToken = created.token;
    } catch {
      return json(
        {
          success: false,
          code: "SESSION_SECRET_REQUIRED",
          error: "客户会话服务尚未配置。",
        },
        503,
      );
    }
  }

  try {
    const project =
      await createProject(
        session.ownerId,
        parsed.input,
        parsed.status,
      );

    const response = json(
      {
        success: true,
        project,
      },
      201,
    );

    if (newSessionToken) {
      setContentFactorySessionCookie(
        response,
        newSessionToken,
      );
    }

    return response;
  } catch (error) {
    return storeError(error);
  }
}

export async function DELETE(
  request: NextRequest,
) {
  if (!assertSameOrigin(request)) {
    return json(
      {
        success: false,
        error: "Invalid request origin.",
      },
      403,
    );
  }

  const session =
    readContentFactorySession(request);

  if (!session) {
    return json(
      {
        success: false,
        error: "Customer session required.",
      },
      401,
    );
  }

  const id =
    request.nextUrl.searchParams.get("id") ?? "";

  try {
    const deleted =
      await deleteOwnerProject(
        session.ownerId,
        id,
      );

    return json({
      success: true,
      deleted,
    });
  } catch (error) {
    return storeError(error);
  }
}

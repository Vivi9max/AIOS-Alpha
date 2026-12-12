import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  assertSameOrigin,
  createContentFactorySessionForOwner,
  readContentFactorySession,
  setContentFactorySessionCookie,
} from "@/lib/content-factory/auth";

import {
  createSessionTransferCode,
  redeemSessionTransferCode,
} from "@/lib/content-factory/session-transfer";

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
        "Content-Type": "application/json; charset=utf-8",
      },
    },
  );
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

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body)
  ) {
    return json(
      {
        success: false,
        error: "Invalid request body.",
      },
      400,
    );
  }

  const data = body as Record<string, unknown>;

  if (data.action === "issue") {
    const session = readContentFactorySession(request);

    if (!session) {
      return json(
        {
          success: false,
          code: "SOURCE_SESSION_REQUIRED",
          error: "当前浏览器没有有效的原项目会话。请在原 Preview 页面生成迁移码。",
        },
        401,
      );
    }

    try {
      const transfer =
        await createSessionTransferCode(session.ownerId);

      return json({
        success: true,
        code: transfer.code,
        expiresInSeconds: transfer.expiresInSeconds,
      });
    } catch {
      return json(
        {
          success: false,
          code: "TRANSFER_ISSUE_FAILED",
          error: "迁移码生成失败。请检查 Preview 的 Redis 配置。",
        },
        503,
      );
    }
  }

  if (data.action === "redeem") {
    const code =
      typeof data.code === "string"
        ? data.code.trim()
        : "";

    if (!code) {
      return json(
        {
          success: false,
          error: "请输入迁移码。",
        },
        400,
      );
    }

    try {
      const ownerId =
        await redeemSessionTransferCode(code);

      if (!ownerId) {
        return json(
          {
            success: false,
            code: "TRANSFER_CODE_INVALID",
            error: "迁移码无效、已使用或已过期。请返回原 Preview 重新生成。",
          },
          400,
        );
      }

      const created =
        createContentFactorySessionForOwner(ownerId);

      const response = json({
        success: true,
        message: "项目会话迁移成功。",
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
          code: "TRANSFER_REDEEM_FAILED",
          error: "迁移兑换失败。请检查两个 Preview 的 Redis 和会话密钥配置。",
        },
        503,
      );
    }
  }

  return json(
    {
      success: false,
      error: "Unsupported session-transfer action.",
    },
    400,
  );
}

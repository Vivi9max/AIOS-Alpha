import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  getStorageHealth,
  getStorageMode,
  getWorkspaceId,
} from "@/lib/server-storage";

import {
  listFounderProjects,
} from "@/lib/content-factory/store";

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

export async function GET(
  request: NextRequest,
) {
  if (!isFounderConfigured()) {
    return json(
      {
        success: false,
        error: "Founder access is not configured.",
      },
      503,
    );
  }

  if (!isFounderRequest(request)) {
    return json(
      {
        success: false,
        error: "Founder authorization failed.",
      },
      401,
    );
  }

  try {
    const [
      projects,
      health,
    ] = await Promise.all([
      listFounderProjects(),
      getStorageHealth(),
    ]);

    return json({
      success: true,
      founder: true,

      storage: {
        mode: getStorageMode(),
        workspaceId: getWorkspaceId(),
        health,
      },

      projects,
      total: projects.length,

      limitations: [
        "Anonymous browser sessions are not verified customer accounts.",
        "Project creation does not trigger media generation, payment, or file delivery.",
      ],

      timestamp: Date.now(),
    });
  } catch (error) {
    const unavailable =
      error instanceof Error &&
      error.message.includes(
        "CONTENT_FACTORY_REQUIRES_REDIS",
      );

    const health =
      await getStorageHealth();

    return json(
      {
        success: false,

        code: unavailable
          ? "REDIS_REQUIRED"
          : "FOUNDER_CONTENT_FACTORY_ERROR",

        error: unavailable
          ? "Redis storage is unavailable."
          : "Founder project overview failed.",

        storage: {
          mode: getStorageMode(),
          health,
        },
      },
      unavailable ? 503 : 500,
    );
  }
}

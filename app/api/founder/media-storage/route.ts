import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  getDurableMediaStorageStatus,
  verifyDurableMediaStorage,
} from "@/lib/runtime/media/durable-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: NextRequest) {
  if (!isFounderConfigured()) {
    return jsonResponse(
      {
        success: false,
        code: "FOUNDER_ACCESS_NOT_CONFIGURED",
      },
      503,
    );
  }

  if (!isFounderRequest(request)) {
    return jsonResponse(
      {
        success: false,
        code: "FOUNDER_UNAUTHORIZED",
      },
      401,
    );
  }

  const startedAt = Date.now();

  try {
    const status = getDurableMediaStorageStatus();

    if (!status.configured) {
      return jsonResponse(
        {
          success: false,
          code: "DURABLE_STORAGE_NOT_CONFIGURED",
          checks: {
            r2RedisRoundTrip: "NOT_RUN",
          },
          configuration: {
            durableStorage: false,
            metadataStoreReady: status.metadataStoreReady,
          },
          durationMs: Date.now() - startedAt,
          timestamp: Date.now(),
        },
        503,
      );
    }

    const verification = await verifyDurableMediaStorage();

    if (!verification.success) {
      return jsonResponse(
        {
          success: false,
          code: "DURABLE_STORAGE_ROUND_TRIP_FAILED",
          checks: {
            r2RedisRoundTrip: "FAIL",
          },
          configuration: {
            durableStorage: true,
            metadataStoreReady: true,
          },
          durationMs: Date.now() - startedAt,
          timestamp: Date.now(),
        },
        503,
      );
    }

    return jsonResponse({
      success: true,
      code: "DURABLE_STORAGE_ROUND_TRIP_PASSED",
      checks: {
        r2RedisRoundTrip: "PASS",
      },
      configuration: {
        durableStorage: true,
        metadataStoreReady: true,
      },
      durationMs: Date.now() - startedAt,
      timestamp: Date.now(),
    });
  } catch {
    return jsonResponse(
      {
        success: false,
        code: "DURABLE_STORAGE_DIAGNOSTIC_FAILED",
        checks: {
          r2RedisRoundTrip: "FAIL",
        },
        durationMs: Date.now() - startedAt,
        timestamp: Date.now(),
      },
      500,
    );
  }
}

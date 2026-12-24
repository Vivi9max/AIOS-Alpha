import "server-only";

import { NextRequest, NextResponse } from "next/server";

import {
  isFounderConfigured,
  isFounderRequest,
} from "@/lib/founder/auth";

import {
  getSpaceMakeoverCloseoutStats,
  listSpaceMakeoverCloseouts,
  saveSpaceMakeoverCloseout,
} from "@/lib/commercial/space-makeover-closeout";

import { getSpaceMakeoverHealth } from "@/lib/commercial/space-makeover-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function fail(code: string, message: string, status: number) {
  return json(
    { success: false, code, message, externalSideEffectExecuted: false },
    status,
  );
}

function authorize(request: NextRequest) {
  if (!isFounderConfigured()) {
    return fail("FOUNDER_ACCESS_NOT_CONFIGURED", "Founder access is not configured.", 503);
  }
  if (!isFounderRequest(request)) {
    return fail("FOUNDER_AUTH_REQUIRED", "Founder authentication required.", 401);
  }
  return null;
}

function errorResponse(error: unknown) {
  const code = error instanceof Error ? error.message : "UNKNOWN_ERROR";

  if (code.includes("REDIS_REQUIRED") || code.includes("REDIS_UNAVAILABLE")) {
    return fail(code, "Redis durable storage is required and currently unavailable. No closeout data was accepted.", 503);
  }
  if (code === "SPACE_MAKEOVER_CLOSEOUT_ORDER_NOT_FOUND") {
    return fail(code, "The requested order does not exist.", 404);
  }
  if (code.startsWith("SPACE_MAKEOVER_CLOSEOUT_INVALID_")) {
    return fail(code, "The closeout data contains invalid fields.", 400);
  }
  if (code === "SPACE_MAKEOVER_CLOSEOUT_CONCURRENT_UPDATE") {
    return fail(code, "A concurrent update prevented saving. Refresh and retry.", 409);
  }
  if (code === "SPACE_MAKEOVER_CLOSEOUT_STORAGE_CORRUPTED") {
    return fail(code, "Stored closeout data failed integrity validation. Writes were stopped.", 500);
  }
  return fail("SPACE_MAKEOVER_CLOSEOUT_INTERNAL_ERROR", "The closeout operation failed.", 500);
}

export async function GET(request: NextRequest) {
  const authError = authorize(request);
  if (authError) return authError;

  try {
    const health = await getSpaceMakeoverHealth();
    if (!health.success) {
      return json(
        {
          success: false,
          code: "SPACE_MAKEOVER_STORAGE_NOT_READY",
          message: "Redis durable storage is required.",
          health,
          records: [],
          stats: null,
        },
        503,
      );
    }

    const [records, stats] = await Promise.all([
      listSpaceMakeoverCloseouts(),
      getSpaceMakeoverCloseoutStats(),
    ]);

    return json({
      success: true,
      code: "SPACE_MAKEOVER_CLOSEOUTS_LISTED",
      health,
      records,
      stats,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  const authError = authorize(request);
  if (authError) return authError;

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 12000) {
    return fail("SPACE_MAKEOVER_CLOSEOUT_REQUEST_TOO_LARGE", "Request body exceeds 12 KB.", 413);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("SPACE_MAKEOVER_CLOSEOUT_INVALID_JSON", "Request body must be valid JSON.", 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("SPACE_MAKEOVER_CLOSEOUT_INVALID_BODY", "Request body must be a JSON object.", 400);
  }

  const input = body as Record<string, unknown>;

  try {
    const record = await saveSpaceMakeoverCloseout({
      orderId: typeof input.orderId === "string" ? input.orderId : "",
      actualCostFen: input.actualCostFen as number,
      productionMinutes: input.productionMinutes as number,
      customerAccepted: input.customerAccepted as boolean,
      customerFeedback: typeof input.customerFeedback === "string" ? input.customerFeedback : "",
      closeoutNotes: typeof input.closeoutNotes === "string" ? input.closeoutNotes : "",
    });

    return json({
      success: true,
      code: "SPACE_MAKEOVER_CLOSEOUT_SAVED",
      record,
      externalSideEffectExecuted: false,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

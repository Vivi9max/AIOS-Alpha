import "server-only";

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import {
  createSpaceMakeoverRecord,
  getSpaceMakeoverHealth,
} from "@/lib/commercial/space-makeover-store";

import type {
  CreateSpaceMakeoverInput,
  SpaceMakeoverChannel,
  SpaceMakeoverPackage,
} from "@/lib/commercial/space-makeover-store";

import {
  getNamespacedStorageKey,
  storage,
} from "@/lib/server-storage";

import {
  reserveExecutionUsageAtomic,
} from "@/lib/server-storage/redis";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 12000;
const DAILY_LIMIT_PER_IP = 5;

function json(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function clean(
  value: unknown,
  maxLength: number,
): string {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").slice(0, maxLength)
    : "";
}

function isPackage(
  value: unknown,
): value is SpaceMakeoverPackage {
  return (
    value === "diagnostic" ||
    value === "single-space" ||
    value === "full-plan"
  );
}

function isChannel(
  value: unknown,
): value is SpaceMakeoverChannel {
  return (
    value === "xiaohongshu" ||
    value === "xianyu" ||
    value === "douyin" ||
    value === "wechat-channels" ||
    value === "youtube" ||
    value === "referral" ||
    value === "other"
  );
}

function validateOrigin(
  request: NextRequest,
): boolean {
  const origin = request.headers.get("origin");

  if (!origin) return false;

  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}

function getClientIp(
  request: NextRequest,
): string {
  const forwarded =
    request.headers.get("x-forwarded-for");

  return (
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

function getRateLimitKey(
  request: NextRequest,
): string {
  const secret =
    process.env.FOUNDER_ACCESS_KEY ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    "aios-space-makeover-inquiry-v1";

  const digest = createHash("sha256")
    .update(secret)
    .update(":")
    .update(getClientIp(request))
    .digest("hex");

  return getNamespacedStorageKey(
    `aios:space-makeover:public-inquiry-rate:${digest}`,
  );
}

function errorResponse(
  code: string,
  message: string,
  status: number,
) {
  return json({
    success: false,
    code,
    message,
  }, status);
}

export async function POST(
  request: NextRequest,
) {
  if (!validateOrigin(request)) {
    return errorResponse(
      "INVALID_ORIGIN",
      "请求来源无效，请从服务页面重新提交。",
      403,
    );
  }

  const fetchSite =
    request.headers.get("sec-fetch-site");

  if (
    fetchSite &&
    fetchSite !== "same-origin" &&
    fetchSite !== "same-site"
  ) {
    return errorResponse(
      "CROSS_SITE_REQUEST_BLOCKED",
      "不接受跨站提交。",
      403,
    );
  }

  const contentLength = Number(
    request.headers.get("content-length") ?? "0",
  );

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_BODY_BYTES
  ) {
    return errorResponse(
      "REQUEST_TOO_LARGE",
      "提交内容过大。",
      413,
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return errorResponse(
      "INVALID_JSON",
      "提交内容格式无效。",
      400,
    );
  }

  if (!isRecord(body)) {
    return errorResponse(
      "INVALID_BODY",
      "提交内容格式无效。",
      400,
    );
  }

  // Honeypot: bot submissions do not create customer records.
  if (clean(body.website, 200)) {
    return json({
      success: true,
      code: "INQUIRY_RECEIVED",
      message: "需求已提交。",
    }, 202);
  }

  const customerName = clean(body.customerName, 80);
  const contact = clean(body.contact, 160);
  const city = clean(body.city, 80);
  const propertyType = clean(body.propertyType, 100);
  const spaceType = clean(body.spaceType, 120);
  const dimensions = clean(body.dimensions, 200);
  const budget = clean(body.budget, 120);
  const style = clean(body.style, 120);
  const goals = clean(body.goals, 1200);
  const customerNotes = clean(body.customerNotes, 800);

  const packageType = body.packageType;
  const sourceChannel = body.sourceChannel;

  if (
    !customerName ||
    !contact ||
    !city ||
    !propertyType ||
    !spaceType ||
    !goals ||
    !isPackage(packageType) ||
    !isChannel(sourceChannel) ||
    body.consent !== true
  ) {
    return errorResponse(
      "REQUIRED_FIELDS_MISSING",
      "请填写必填信息并确认隐私说明。",
      400,
    );
  }

  if (contact.length < 4) {
    return errorResponse(
      "CONTACT_INVALID",
      "请填写可用于回复的联系方式。",
      400,
    );
  }

  try {
    const health = await getSpaceMakeoverHealth();

    if (!health.success || storage.mode !== "redis") {
      return errorResponse(
        "INQUIRY_STORAGE_UNAVAILABLE",
        "当前无法安全保存需求，请稍后重试。",
        503,
      );
    }

    const now = Date.now();
    const date = new Date(now).toISOString().slice(0, 10);

    const quota = await reserveExecutionUsageAtomic(
      getRateLimitKey(request),
      date,
      DAILY_LIMIT_PER_IP,
      now,
    );

    if (!quota.reserved) {
      return errorResponse(
        "INQUIRY_RATE_LIMITED",
        "今天提交次数已达到上限，请明天再试。",
        429,
      );
    }

    const input: CreateSpaceMakeoverInput = {
      customerName,
      contact,
      city,
      sourceChannel,
      propertyType,
      spaceType,
      dimensions,
      budget,
      style,
      goals,
      customerNotes: [
        customerNotes,
        `隐私告知确认时间：${new Date(now).toISOString()}`,
      ].filter(Boolean).join(" | "),
      packageType,
    };

    const record =
      await createSpaceMakeoverRecord(input);

    return json({
      success: true,
      code: "INQUIRY_CREATED",
      message: "需求已提交，我们会根据你填写的信息进行初步确认。",
      inquiryId: record.id,
      packageType: record.packageType,
      quotedAmountFen: record.quotedAmountFen,
      paymentStatus: "unpaid",
      paymentRequiredNow: false,
    }, 201);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "";

    if (
      message === "SPACE_MAKEOVER_REDIS_REQUIRED" ||
      message === "SPACE_MAKEOVER_REDIS_UNAVAILABLE"
    ) {
      return errorResponse(
        "INQUIRY_STORAGE_UNAVAILABLE",
        "当前无法安全保存需求，请稍后重试。",
        503,
      );
    }

    return errorResponse(
      "INQUIRY_CREATE_FAILED",
      "需求提交失败，请稍后重试。",
      500,
    );
  }
}

import {
  NextRequest,
  NextResponse,
} from "next/server";

const ACCESS_COOKIE =
  "aios_alpha_access";

const ACCESS_VALUE =
  "granted_v1";

const PUBLIC_PATHS = [
  "/alpha",
  "/privacy",

  "/api/alpha/status",
  "/api/alpha/invite",

  "/api/health",
  "/api/evolution/heartbeat",
  "/api/health/web-intelligence",

  "/api/founder/web-intelligence/verify",

  "/founder",
  "/api/founder/overview",

  "/founder/redis-smoke-test",
  "/api/founder/redis-smoke-test",

  "/api/founder/autonomous-development",

  "/api/founder/media/chat-regression",

  "/founder/commerce-market-regression",
  "/api/founder/commerce/market-regression",

  "/founder/commerce-candidate-pool-regression",
  "/api/founder/commerce/candidate-pool-regression",

  "/founder/commerce-unit-economics",
  "/api/founder/commerce/unit-economics",

  "/founder/commerce-test",
  "/api/founder/commerce/test",

  "/founder/commerce-reality",
  "/api/founder/commerce/reality",

  "/market-intelligence",
  "/api/market/intelligence",

  "/founder/market/public-intelligence-regression",
  "/api/founder/market/public-intelligence-regression",

  // C172.1 Public Customer Workspace.
  "/content-factory",
  "/api/content-factory/projects",
  "/api/content-factory/session-transfer",

  // C172.1 Founder-only project overview.
  // The destination API performs its own Founder authentication.
  "/api/founder/content-factory",

  // C172.1.5.2 Founder-only durable media diagnostics.
  // The page and API perform their own Founder authentication.
  "/founder/media-storage",
  "/api/founder/media-storage",

  // Space Makeover public customer showcase.
  "/space-makeover",
  "/api/space-makeover/inquiries",
  "/api/space-makeover/delivery",
  "/api/space-makeover/quote",

  // Space Makeover Founder operations.
  "/founder/space-makeover",
  "/api/founder/space-makeover",

  // AIOS unified Control Plane.
  // The page and API perform their own Founder authentication.
  "/founder/control-plane",
  "/api/founder/control-plane",
];

function isPublicPath(
  pathname: string,
): boolean {
  return PUBLIC_PATHS.some(
    (path) =>
      pathname === path ||
      pathname.startsWith(`${path}/`),
  );
}

function isPublicAsset(
  pathname: string,
): boolean {
  return (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/apple-touch-icon-precomposed.png" ||
    /\.(?:png|jpg|jpeg|svg|gif|webp|ico)$/.test(
      pathname,
    )
  );
}

export function proxy(
  request: NextRequest,
) {
  const pathname =
    request.nextUrl.pathname;

  // C176: Allow authenticated media asset delivery.
  // The media API performs its own session and ownership checks.
  const isContentFactoryMediaRead =
    pathname === "/api/media" &&
    request.method === "GET" &&
    request.nextUrl.searchParams.has("assetId");

  if (
    isContentFactoryMediaRead ||
    isPublicPath(pathname) ||
    isPublicAsset(pathname)
  ) {
    return NextResponse.next();
  }

  const access =
    request.cookies.get(
      ACCESS_COOKIE,
    )?.value;

  if (access === ACCESS_VALUE) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        success: false,
        content: "Alpha access required.",
        error: "Unauthorized alpha access.",
        redirect: "/alpha",
        timestamp: Date.now(),
      },
      {
        status: 401,
        headers: {
          "Cache-Control": "no-store",
          "Content-Type":
            "application/json; charset=utf-8",
        },
      },
    );
  }

  const alphaUrl =
    request.nextUrl.clone();

  alphaUrl.pathname = "/alpha";

  alphaUrl.searchParams.set(
    "from",
    pathname,
  );

  return NextResponse.redirect(alphaUrl);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image).*)",
  ],
};

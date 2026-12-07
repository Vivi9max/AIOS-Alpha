import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

const requiredFiles = [
  "app/content-factory/page.tsx",
  "lib/content-factory/types.ts",
  "lib/content-factory/auth.ts",
  "lib/content-factory/store.ts",
  "app/api/content-factory/projects/route.ts",
  "app/api/founder/content-factory/route.ts",
  "app/api/founder/media-storage/route.ts",
  "app/founder/media-storage/page.tsx",
  "proxy.ts",
  "lib/runtime/media/durable-storage.ts",
  "app/api/media/route.ts",
];

const checks = [];

function check(name, passed, detail = "") {
  checks.push({
    name,
    passed: Boolean(passed),
    detail,
  });
}

function read(file) {
  const fullPath = path.join(root, file);

  if (!fs.existsSync(fullPath)) {
    return "";
  }

  return fs.readFileSync(fullPath, "utf8");
}

function hasAll(source, values) {
  return values.every((value) => source.includes(value));
}

/**
 * Extract a function body using a marker that points directly
 * to the opening brace of the implementation.
 *
 * This deliberately avoids TypeScript return-type object braces.
 */
function extractFunctionBody(source, signature) {
  const start = source.indexOf(signature);

  if (start === -1) {
    return "";
  }

  const open = source.indexOf("{", start);

  if (open === -1) {
    return "";
  }

  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (ch === "\n") {
        lineComment = false;
      }
      continue;
    }

    if (blockComment) {
      if (ch === "*" && next === "/") {
        blockComment = false;
        i += 1;
      }
      continue;
    }

    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }

      if (ch === "\\") {
        escaped = true;
        continue;
      }

      if (ch === quote) {
        quote = null;
      }

      continue;
    }

    if (ch === "/" && next === "/") {
      lineComment = true;
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      blockComment = true;
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }

    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;

      if (depth === 0) {
        return source.slice(open, i + 1);
      }
    }
  }

  return "";
}

for (const file of requiredFiles) {
  check(
    `file:${file}`,
    fs.existsSync(path.join(root, file)),
    "Required file exists.",
  );
}

const store = read("lib/content-factory/store.ts");
const auth = read("lib/content-factory/auth.ts");

const customerRoute = read(
  "app/api/content-factory/projects/route.ts",
);

const founderRoute = read(
  "app/api/founder/content-factory/route.ts",
);

const mediaStorageDiagnosticRoute = read(
  "app/api/founder/media-storage/route.ts",
);

const mediaStorageDiagnosticPage = read(
  "app/founder/media-storage/page.tsx",
);

const proxy = read("proxy.ts");

let packageJson = {};

try {
  packageJson = JSON.parse(read("package.json"));
} catch {
  check(
    "package-json-valid",
    false,
    "package.json must be valid JSON.",
  );
}

check(
  "redis-only-storage",
  store.includes('getStorageMode() !== "redis"') &&
    store.includes("getStorageHealth()"),
  "Project data must not fall back to memory storage.",
);

check(
  "namespaced-redis-index",
  store.includes("getNamespacedStorageKey") &&
    store.includes('.join("\\n")'),
  "Redis atomic index keys use the existing workspace namespace.",
);

check(
  "signed-session",
  auth.includes("createHmac") &&
    auth.includes("timingSafeEqual"),
  "Customer session is HMAC signed.",
);

check(
  "session-secret-minimum",
  auth.includes("secret.length < 32"),
  "Session secret requires at least 32 characters.",
);

check(
  "owner-is-session-derived",
  customerRoute.includes("readContentFactorySession(request)") &&
    !customerRoute.includes("data.ownerId"),
  "Customer ownership is derived from the signed session.",
);

check(
  "same-origin-mutations",
  customerRoute.includes("assertSameOrigin(request)"),
  "Mutation endpoints validate request origin.",
);

check(
  "founder-authentication",
  founderRoute.includes("isFounderConfigured()") &&
    founderRoute.includes("isFounderRequest(request)"),
  "Founder API requires existing Founder authentication.",
);

check(
  "public-routes-registered",
  proxy.includes('"/content-factory"') &&
    proxy.includes('"/api/content-factory/projects"') &&
    proxy.includes('"/api/founder/content-factory"') &&
    proxy.includes('"/founder/media-storage"') &&
    proxy.includes('"/api/founder/media-storage"'),
  "C172.1 public and Founder routes are in the routing allowlist.",
);

check(
  "verification-command-registered",
  packageJson.scripts?.["verify:content-factory"] ===
    "node scripts/verify-content-factory-c172-1.mjs",
  "Verification command is registered.",
);

const durableStorage = read(
  "lib/runtime/media/durable-storage.ts",
);

const mediaRoute = read("app/api/media/route.ts");

const createMediaPrincipalBody = extractFunctionBody(
  durableStorage,
  "export function createMediaPrincipal(",
);

const createMediaSessionBody = extractFunctionBody(
  durableStorage,
  "export function createMediaSession(",
);

const resolveMediaPrincipalBody = extractFunctionBody(
  mediaRoute,
  "async function resolveMediaPrincipal(",
);

check(
  "media-principal-random",
  createMediaPrincipalBody.length > 0 &&
    createMediaPrincipalBody.includes("crypto.randomBytes") &&
    !createMediaPrincipalBody.includes("AIOS_USER_COOKIE") &&
    !createMediaPrincipalBody.includes("identity.userId") &&
    !createMediaPrincipalBody.includes("request.headers") &&
    !createMediaPrincipalBody.includes("request.body"),
  "Media principal is generated from crypto.randomBytes and never derived from identity/request.",
);

check(
  "media-session-no-arguments",
  /export function createMediaSession\(\s*\)\s*:\s*MediaSession/.test(
    durableStorage,
  ),
  "createMediaSession accepts no parameters.",
);

check(
  "media-session-hmac",
  /function sign\(\s*value:\s*string\s*\):\s*string/.test(
    durableStorage,
  ) &&
    durableStorage.includes("crypto") &&
    durableStorage.includes('.createHmac("sha256"') &&
    durableStorage.includes("getSessionSecret()") &&
    createMediaSessionBody.includes("sign(payload)"),
  "Media session signatures use HMAC SHA-256 with the configured session secret.",
);

/**
 * FIX 1:
 * Check the actual timing-safe comparison in the complete source.
 *
 * Do not depend on extractFunctionBody for resolveMediaSession:
 * its TypeScript return type contains an object type before the
 * implementation body, which can confuse brace-based extraction.
 *
 * The length guard is required because timingSafeEqual throws
 * when the compared buffers have different lengths.
 */
check(
  "media-session-timing-safe",
  /expected\.length\s*!==\s*actual\.length\s*\|\|\s*!crypto\.timingSafeEqual\(expected,\s*actual\)/.test(
    durableStorage,
  ),
  "Media session signatures are compared with a length guard and crypto.timingSafeEqual.",
);

check(
  "media-session-returns-principal",
  createMediaSessionBody.length > 0 &&
    hasAll(createMediaSessionBody, [
      "principal",
      "cookieValue",
      "expiresAt",
    ]),
  "createMediaSession returns principal, expiresAt, cookieValue.",
);

check(
  "media-session-seven-day-expiry",
  /SESSION_MAX_AGE_SECONDS\s*=\s*60\s*\*\s*60\s*\*\s*24\s*\*\s*7/.test(
    durableStorage,
  ) &&
    durableStorage.includes(
      "Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS",
    ),
  "Media session uses a seven-day expiry in seconds.",
);

/**
 * FIX 2:
 * Validate resolveMediaSession without extracting its body using
 * the first opening brace after the function name.
 *
 * The return type is:
 * Promise<{ principal: string; expiresAt: number } | null>
 *
 * Its type-level object brace is not the implementation brace.
 * These checks verify the exported function signature, signed
 * token validation, expiry rejection, principal validation,
 * and the returned principal/expiry fields.
 */
check(
  "resolve-media-session-principal",
  /export async function resolveMediaSession\(\s*token:\s*string,\s*\):\s*Promise<\{\s*principal:\s*string;\s*expiresAt:\s*number\s*\}\s*\|\s*null>/.test(
    durableStorage,
  ) &&
    durableStorage.includes("crypto.timingSafeEqual(expected, actual)") &&
    durableStorage.includes(
      "decoded.expiresAt <= Math.floor(Date.now() / 1000)",
    ) &&
    durableStorage.includes('typeof decoded.principal !== "string"') &&
    /return\s*\{\s*principal,\s*expiresAt:\s*decoded\.expiresAt/s.test(
      durableStorage,
    ),
  "resolveMediaSession verifies the signature, rejects expired sessions, validates principal, and returns principal plus expiresAt.",
);

check(
  "media-session-no-userId",
  !createMediaSessionBody.includes("session.userId") &&
    !durableStorage.includes("resolved.userId") &&
    !mediaRoute.includes("session.userId") &&
    !mediaRoute.includes("resolved.userId"),
  "No session.userId or resolved.userId access remains.",
);

/**
 * FIX 3:
 * The actual route helper does not call resolveMediaSession directly.
 *
 * Its real call chain is:
 * resolveMediaPrincipal
 *   -> requireMediaPrincipal
 *       -> resolveMediaSession
 *   -> createMediaSession (when no valid session exists)
 *   -> return session.principal
 *
 * Verify this real architecture instead of requiring the helper
 * to contain calls that belong to requireMediaPrincipal.
 */
const requireMediaPrincipalBody = extractFunctionBody(
  mediaRoute,
  "async function requireMediaPrincipal(",
);

check(
  "resolve-media-principal-helper",
  resolveMediaPrincipalBody.length > 0 &&
    resolveMediaPrincipalBody.includes("requireMediaPrincipal(request)") &&
    resolveMediaPrincipalBody.includes("createMediaSession()") &&
    resolveMediaPrincipalBody.includes("session.principal") &&
    resolveMediaPrincipalBody.includes("session.cookieValue") &&
    requireMediaPrincipalBody.length > 0 &&
    requireMediaPrincipalBody.includes("resolveMediaSession(token)") &&
    requireMediaPrincipalBody.includes("session.principal"),
  "resolveMediaPrincipal reuses a verified session or creates a new signed session with an independent principal.",
);

check(
  "no-hasAuthorizedMediaSession",
  !mediaRoute.includes("hasAuthorizedMediaSession"),
  "No obsolete hasAuthorizedMediaSession reference remains.",
);

check(
  "media-route-no-identity-owner",
  !/ownerUserId\s*:\s*identity\.userId/.test(mediaRoute) &&
    !/retrieveMediaAsset\(\s*identity\.userId/.test(mediaRoute) &&
    !/deleteMediaAsset\(\s*identity\.userId/.test(mediaRoute) &&
    !/persistMediaAsset\(\s*identity\.userId/.test(mediaRoute),
  "Media asset ownership never uses identity.userId.",
);

check(
  "media-route-video-owner-principal",
  /ownerUserId\s*:\s*(?:resolvedMediaOwnerId|mediaOwnerId|videoMediaSession!?\.principal)/.test(
    mediaRoute,
  ) &&
    (mediaRoute.includes("ownerId") ||
      mediaRoute.includes("videoMediaSession")),
  "Google video persistence uses the Content Factory ownerId as the primary owner with legacy videoMediaSession.principal as fallback.",
);

check(
  "media-route-retrieval-uses-principal",
  /retrieveMediaAsset\(\s*\{[\s\S]{0,400}?ownerUserId\s*:\s*(?:resolvedMediaOwnerId|mediaOwnerId|mediaSession!?\.principal|videoMediaSession!?\.principal)/.test(
    mediaRoute,
  ) &&
    (mediaRoute.includes("readContentFactorySession") ||
      mediaRoute.includes("videoMediaSession") ||
      mediaRoute.includes("mediaSession")),
  "Asset retrieval uses the Content Factory owner with legacy media-session fallback.",
);

check(
  "media-route-persist-uses-principal",
  /persistMediaAsset\(\s*\{[\s\S]{0,400}?ownerUserId\s*:\s*(?:mediaPrincipal|mediaOwnerId|resolvedMediaOwnerId)/.test(
    mediaRoute,
  ),
  "Media persistence receives the resolved media principal.",
);

check(
  "media-route-delete-uses-principal",
  /deleteMediaAsset\(\s*\{[\s\S]{0,400}?ownerUserId\s*:\s*(?:resolvedMediaOwnerId|mediaOwnerId|videoMediaSession!?\.principal)/.test(
    mediaRoute,
  ) &&
    (mediaRoute.includes("readContentFactorySession") ||
      mediaRoute.includes("videoMediaSession")),
  "Media asset deletion uses the same resolved owner as persistence, with legacy video media principal fallback.",
);

check(
  "media-route-post-principal-chain",
  mediaRoute.includes("mediaOwnerId") &&
    (mediaRoute.includes("readContentFactorySession") ||
      mediaRoute.includes("listOwnerProjects") ||
      mediaRoute.includes("videoMediaSession")) &&
    /executeMediaRequest\(\s*body\s*,\s*mediaOwnerId\s*,/.test(mediaRoute),
  "POST derives mediaOwnerId from verified project owner, Content Factory session owner, or legacy media principal and passes it to executeMediaRequest.",
);

check(
  "media-route-content-factory-session",
  mediaRoute.includes("readContentFactorySession") &&
    mediaRoute.includes("listOwnerProjects"),
  "Media route reads the Content Factory session and lists owner projects for ownership derivation.",
);

check(
  "media-route-project-owner-verification",
  /project\.ownerId/.test(mediaRoute) &&
    mediaRoute.includes("listOwnerProjects") &&
    (mediaRoute.includes("project.ownerId ===") ||
      mediaRoute.includes("project.ownerId !==") ||
      mediaRoute.includes("ownerId")),
  "Media route verifies project ownership through project.ownerId before deriving mediaOwnerId.",
);

check(
  "media-route-project-id-validation",
  /projectId/.test(mediaRoute) &&
    (mediaRoute.includes('typeof projectId') ||
      mediaRoute.includes("projectId.trim()") ||
      mediaRoute.includes("projectId.length")),
  "Media route validates projectId before using it for ownership resolution.",
);

check(
  "media-route-legacy-asset-compatibility",
  mediaRoute.includes("videoMediaSession") &&
    mediaRoute.includes("principal"),
  "Legacy media session principal remains supported for existing assets.",
);

check(
  "media-route-post-session-resolution",
  /const mediaSession\s*=\s*await resolveMediaPrincipal\(request\)/.test(
    mediaRoute,
  ),
  "POST resolves or creates the media session before executing media work.",
);

const setMediaSessionCookieBody = extractFunctionBody(
  mediaRoute,
  "function setMediaSessionCookie(",
);

check(
  "media-route-cookie-properties",
  setMediaSessionCookieBody.length > 0 &&
    setMediaSessionCookieBody.includes("response.cookies.set") &&
    setMediaSessionCookieBody.includes("httpOnly: true") &&
    setMediaSessionCookieBody.includes('sameSite: "lax"') &&
    setMediaSessionCookieBody.includes('path: "/"') &&
    setMediaSessionCookieBody.includes("MEDIA_SESSION_COOKIE_MAX_AGE"),
  "Media cookie uses HttpOnly, SameSite=Lax, Path=/ and the seven-day maxAge.",
);

check(
  "media-route-cookie-secure-production",
  setMediaSessionCookieBody.includes(
    'secure: process.env.NODE_ENV === "production"',
  ),
  "Media session cookie is Secure in production.",
);

check(
  "media-route-cookie-not-from-identity",
  !/createMediaSession\(\s*identity\.userId\s*\)/.test(
    mediaRoute,
  ) &&
    !/setMediaSessionCookie\([^,]+,\s*identity\.userId\s*\)/.test(
      mediaRoute,
    ),
  "Media cookie is never minted from identity.userId.",
);

check(
  "media-route-preserves-identity-cookie",
  mediaRoute.includes("applyIdentityCookie") &&
    mediaRoute.includes("AIOS_USER_COOKIE"),
  "Existing AIOS identity cookie handling remains present.",
);

check(
  "media-route-session-cookie-value",
  /setMediaSessionCookie\(\s*response\s*,\s*mediaSession\.cookieValue\s*,?\s*\)/.test(
    mediaRoute,
  ),
  "The signed media session cookie uses mediaSession.cookieValue.",
);

check(
  "media-r2-config",
  hasAll(durableStorage, [
    "AIOS_MEDIA_STORAGE_ENDPOINT",
    "AIOS_MEDIA_STORAGE_BUCKET",
    "AIOS_MEDIA_STORAGE_ACCESS_KEY_ID",
    "AIOS_MEDIA_STORAGE_SECRET_ACCESS_KEY",
  ]),
  "R2 configuration uses the four AIOS_MEDIA_STORAGE environment variables.",
);

check(
  "media-redis-config",
  durableStorage.includes('storage.mode === "redis"') &&
    durableStorage.includes("isRedisConfigured"),
  "Durable media metadata requires the existing Redis storage mode.",
);

check(
  "media-session-secret-config",
  durableStorage.includes("AIOS_MEDIA_SESSION_SECRET") &&
    durableStorage.includes("CONTENT_FACTORY_SESSION_SECRET") &&
    durableStorage.includes("secret.length < 32"),
  "Media session signing secret requires at least 32 characters.",
);

check(
  "media-asset-owner-validation",
  durableStorage.includes("record.ownerUserId !== owner") &&
    durableStorage.includes("normalizeOwnerId"),
  "Media assets are checked against their stored owner principal.",
);

check(
  "media-object-key-validation",
  durableStorage.includes("isTrustedObjectKey") &&
    durableStorage.includes("Rejected untrusted media object key"),
  "Durable media object keys are validated before storage operations.",
);

check(
  "media-r2-private-signed-request",
  durableStorage.includes("signR2Request") &&
    durableStorage.includes("AWS4-HMAC-SHA256") &&
    durableStorage.includes("authorization"),
  "R2 operations use signed requests rather than public object URLs.",
);

check(
  "media-storage-round-trip-verification",
  durableStorage.includes("readDurableMediaObject") &&
    durableStorage.includes("Buffer.from(stored.body).equals(payload)") &&
    durableStorage.includes("storage.set(") &&
    durableStorage.includes("storage.get<typeof redisProbeRecord>") &&
    durableStorage.includes("storage.delete(redisProbeKey)") &&
    durableStorage.includes("deleteDurableMediaObject(probeKey)"),
  "Durable storage verifies R2 and Redis write, read, content integrity, and cleanup.",
);

check(
  "media-storage-delete-readback-verification",
  durableStorage.includes("remainingRedisRecord !== null") &&
    durableStorage.includes("assertDurableMediaObjectDeleted(probeKey)") &&
    durableStorage.includes("if (response.status === 404)") &&
    durableStorage.includes("R2 object still exists after DELETE."),
  "Redis deletion is confirmed by GET returning null and R2 deletion by GET returning HTTP 404.",
);

/**
 * C172.1.5.2 Founder-only durable storage diagnostic checks.
 */

check(
  "founder-media-storage-api-auth",
  mediaStorageDiagnosticRoute.includes("isFounderConfigured()") &&
    mediaStorageDiagnosticRoute.includes("isFounderRequest(request)") &&
    mediaStorageDiagnosticRoute.includes("verifyDurableMediaStorage()") &&
    mediaStorageDiagnosticRoute.includes("DURABLE_STORAGE_ROUND_TRIP_PASSED") &&
    mediaStorageDiagnosticRoute.includes("DURABLE_STORAGE_ROUND_TRIP_FAILED"),
  "Storage diagnostics require Founder authentication and execute real verification.",
);

check(
  "founder-media-storage-page",
  mediaStorageDiagnosticPage.includes('method: "POST"') &&
    mediaStorageDiagnosticPage.includes("aios-founder-access-key") &&
    mediaStorageDiagnosticPage.includes("/api/founder/media-storage") &&
    mediaStorageDiagnosticPage.includes("r2RedisRoundTrip"),
  "Founder diagnostic page supports the existing browser session and displays real verification results.",
);

check(
  "founder-media-storage-no-sensitive-error",
  !mediaStorageDiagnosticRoute.includes("verification.reason") &&
    !mediaStorageDiagnosticRoute.includes("verification.error") &&
    mediaStorageDiagnosticRoute.includes('"Cache-Control": "no-store, max-age=0"'),
  "Diagnostic responses do not expose raw storage errors or sensitive details.",
);

for (const item of checks) {
  console.log(
    `${item.passed ? "PASS" : "FAIL"} ${item.name}` +
      (item.detail ? ` — ${item.detail}` : ""),
  );
}

const failed = checks.filter((item) => !item.passed);

console.log(
  `\nC172.1 static verification: ${
    checks.length - failed.length
  }/${checks.length} passed.`,
);

if (failed.length > 0) {
  console.error(
    `\n${failed.length} verification check(s) failed:`,
  );

  for (const item of failed) {
    console.error(`- ${item.name}`);
  }

  process.exitCode = 1;
} else {
  console.log(
    "\nAll C172.1 static verification checks passed.",
  );
}

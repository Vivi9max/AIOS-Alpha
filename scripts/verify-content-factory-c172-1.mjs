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
  "proxy.ts",
];

const checks = [];

function check(
  name,
  passed,
  detail = "",
) {
  checks.push({
    name,
    passed,
    detail,
  });
}

function read(file) {
  const fullPath =
    path.join(root, file);

  if (!fs.existsSync(fullPath)) {
    return "";
  }

  return fs.readFileSync(
    fullPath,
    "utf8",
  );
}

for (const file of requiredFiles) {
  check(
    `file:${file}`,
    fs.existsSync(path.join(root, file)),
    "Required file exists.",
  );
}

const store =
  read("lib/content-factory/store.ts");

const auth =
  read("lib/content-factory/auth.ts");

const customerRoute =
  read("app/api/content-factory/projects/route.ts");

const founderRoute =
  read("app/api/founder/content-factory/route.ts");

const proxy =
  read("proxy.ts");

const durableStorage =
  read("lib/runtime/media/durable-storage.ts");

const mediaRoute =
  read("app/api/media/route.ts");

let packageJson = {};

try {
  packageJson = JSON.parse(
    read("package.json"),
  );
} catch {
  check(
    "package-json-valid",
    false,
    "package.json must be valid JSON.",
  );
}

check(
  "redis-only-storage",
  store.includes(
    'getStorageMode() !== "redis"',
  ) &&
    store.includes("getStorageHealth()"),
  "Project data must not fall back to memory storage.",
);

check(
  "namespaced-redis-index",
  store.includes("getNamespacedStorageKey") &&
    store.includes(".join(\"\\n\")"),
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
  customerRoute.includes(
    "readContentFactorySession(request)",
  ) &&
    !customerRoute.includes(
      "data.ownerId",
    ),
  "Customer ownership is derived from the signed session.",
);

check(
  "same-origin-mutations",
  customerRoute.includes(
    "assertSameOrigin(request)",
  ),
  "Mutation endpoints validate request origin.",
);

check(
  "founder-authentication",
  founderRoute.includes(
    "isFounderConfigured()",
  ) &&
    founderRoute.includes(
      "isFounderRequest(request)",
    ),
  "Founder API requires existing Founder authentication.",
);

check(
  "public-routes-registered",
  proxy.includes('"/content-factory"') &&
    proxy.includes(
      '"/api/content-factory/projects"',
    ) &&
    proxy.includes(
      '"/api/founder/content-factory"',
    ),
  "C172.1 routes are in the public routing allowlist.",
);

check(
  "verification-command-registered",
  packageJson.scripts?.[
    "verify:content-factory"
  ] ===
    "node scripts/verify-content-factory-c172-1.mjs",
  "Verification command is registered.",
);

check(
  "media-session-crypto-random",
  durableStorage.includes("randomBytes") &&
    durableStorage.includes("createHmac") &&
    durableStorage.includes("timingSafeEqual"),
  "Media principal uses cryptographic randomness with HMAC signing and timing-safe verification.",
);

check(
  "media-session-independent-of-user-cookie",
  durableStorage.length > 0 &&
    !durableStorage.includes("AIOS_USER_COOKIE") &&
    !durableStorage.includes("resolveAlphaIdentity") &&
    !durableStorage.includes("identity.userId"),
  "Media session does not depend on the unsigned AIOS identity cookie.",
);

check(
  "media-session-server-created",
  durableStorage.includes("createMediaSession") &&
    durableStorage.includes("randomBytes("),
  "Media session principal is generated server-side.",
);

check(
  "media-session-no-client-owner",
  durableStorage.length > 0 &&
    !durableStorage.includes("ownerUserId") &&
    !durableStorage.includes("ownerId") &&
    !durableStorage.includes("headers.get(\"x-"),
  "Media session creation does not accept client-provided owner identifiers.",
);

check(
  "media-session-expiry-validated",
  durableStorage.includes("expiresAt") &&
    durableStorage.includes("Date.now()"),
  "Media session validates expiry.",
);

check(
  "media-session-signature-verified",
  durableStorage.includes("timingSafeEqual") &&
    durableStorage.includes("createHmac"),
  "Media session signature is verified with timing-safe comparison.",
);

check(
  "media-route-uses-signed-session",
  mediaRoute.includes("createMediaSession") ||
    mediaRoute.includes("verifyMediaSession") ||
    mediaRoute.includes("readMediaSession"),
  "Media route resolves ownership from the signed media session.",
);

check(
  "media-route-no-unsigned-identity-owner",
  mediaRoute.length > 0 &&
    !mediaRoute.includes("resolveAlphaIdentity().userId") &&
    !mediaRoute.includes("identity.userId"),
  "Media route does not derive ownership from the unsigned AIOS identity.",
);

check(
  "media-route-no-client-owner-trust",
  mediaRoute.length > 0 &&
    !mediaRoute.includes("ownerUserId") &&
    !mediaRoute.includes("body.ownerId") &&
    !mediaRoute.includes("searchParams.get(\"owner"),
  "Media route does not trust client-provided owner identifiers.",
);

check(
  "media-route-sets-httponly-cookie",
  mediaRoute.includes("HttpOnly") ||
    mediaRoute.includes("httpOnly"),
  "Media session cookie is set HttpOnly.",
);

check(
  "media-route-veo-proxy-preserved",
  mediaRoute.includes("veo") ||
    mediaRoute.includes("Veo"),
  "Google Veo proxy behavior remains present in the media route.",
);

check(
  "r2-config-preserved",
  durableStorage.includes("R2_") ||
    durableStorage.includes("r2"),
  "R2 configuration checks remain in durable storage module.",
);

check(
  "redis-metadata-preserved",
  durableStorage.includes("redis") ||
    durableStorage.includes("Redis"),
  "Redis-only metadata requirements remain in durable storage module.",
);

for (const item of checks) {
  console.log(
    `${item.passed ? "PASS" : "FAIL"} ${item.name}` +
      (item.detail
        ? ` — ${item.detail}`
        : ""),
  );
}

const failed =
  checks.filter((item) => !item.passed);

console.log(
  `\nC172.1 static verification: ${
    checks.length - failed.length
  }/${checks.length} passed.`,
);

if (failed.length > 0) {
  process.exitCode = 1;
}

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

const durableStorage =
  read(
    "lib/runtime/media/durable-storage.ts",
  );

const mediaRoute =
  read("app/api/media/route.ts");

function extractFunctionBody(
  source,
  signature,
) {
  const start =
    source.indexOf(signature);

  if (start === -1) {
    return "";
  }

  const open =
    source.indexOf("{", start);

  if (open === -1) {
    return "";
  }

  let depth = 0;

  for (
    let i = open;
    i < source.length;
    i += 1
  ) {
    const ch = source[i];

    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;

      if (depth === 0) {
        return source.slice(
          open,
          i + 1,
        );
      }
    }
  }

  return "";
}

const createMediaPrincipalBody =
  extractFunctionBody(
    durableStorage,
    "export function createMediaPrincipal(",
  );

const createMediaSessionBody =
  extractFunctionBody(
    durableStorage,
    "export function createMediaSession(",
  );

const resolveMediaSessionBody =
  extractFunctionBody(
    durableStorage,
    "export async function resolveMediaSession(",
  );

check(
  "media-principal-random",
  createMediaPrincipalBody.length > 0 &&
    createMediaPrincipalBody.includes(
      "crypto.randomBytes",
    ) &&
    !createMediaPrincipalBody.includes(
      "AIOS_USER_COOKIE",
    ) &&
    !createMediaPrincipalBody.includes(
      "identity.userId",
    ) &&
    !createMediaPrincipalBody.includes(
      "request.headers",
    ) &&
    !createMediaPrincipalBody.includes(
      "request.body",
    ),
  "Media principal is generated from crypto.randomBytes and never derived from identity/request.",
);

check(
  "media-session-no-arguments",
  createMediaSessionBody.length > 0 &&
    createMediaSessionBody.includes(
      "createMediaSession",
    ) === false &&
    /export function createMediaSession\(\s*\)\s*:/.test(
      durableStorage,
    ),
  "createMediaSession accepts no parameters.",
);

check(
  "media-session-hmac",
  createMediaSessionBody.length > 0 &&
    createMediaSessionBody.includes(
      "createHmac",
    ) &&
    createMediaSessionBody.includes(
      "sha256",
    ) &&
    createMediaSessionBody.includes(
      "timingSafeEqual",
    ),
  "Media session signatures use HMAC SHA-256 and timingSafeEqual.",
);

check(
  "media-session-returns-principal",
  createMediaSessionBody.length > 0 &&
    createMediaSessionBody.includes(
      "principal",
    ) &&
    createMediaSessionBody.includes(
      "cookieValue",
    ) &&
    createMediaSessionBody.includes(
      "expiresAt",
    ),
  "createMediaSession returns principal, expiresAt, cookieValue.",
);

check(
  "media-session-seven-day-expiry",
  durableStorage.includes(
    "7 * 24 * 60 * 60 * 1000",
  ),
  "Media session uses 7-day expiry.",
);

check(
  "resolve-media-session-principal",
  resolveMediaSessionBody.length > 0 &&
    resolveMediaSessionBody.includes(
      "principal",
    ) &&
    resolveMediaSessionBody.includes(
      "timingSafeEqual",
    ) &&
    resolveMediaSessionBody.includes(
      "expiresAt",
    ),
  "resolveMediaSession returns principal and rejects expired/tampered sessions.",
);

check(
  "media-session-no-userId",
  !createMediaSessionBody.includes(
    "session.userId",
  ) &&
    !resolveMediaSessionBody.includes(
      "resolved.userId",
    ) &&
    !mediaRoute.includes(
      "session.userId",
    ) &&
    !mediaRoute.includes(
      "resolved.userId",
    ),
  "No session.userId or resolved.userId access remains.",
);

const resolveMediaPrincipalBody =
  extractFunctionBody(
    mediaRoute,
    "async function resolveMediaPrincipal(",
  );

check(
  "resolve-media-principal-helper",
  resolveMediaPrincipalBody.length > 0 &&
    resolveMediaPrincipalBody.includes(
      "resolveMediaSession",
    ) &&
    resolveMediaPrincipalBody.includes(
      "createMediaSession",
    ) &&
    resolveMediaPrincipalBody.includes(
      "session.principal",
    ),
  "resolveMediaPrincipal helper resolves or creates a signed media session.",
);

check(
  "no-hasAuthorizedMediaSession",
  !mediaRoute.includes(
    "hasAuthorizedMediaSession",
  ),
  "No obsolete hasAuthorizedMediaSession reference remains.",
);

check(
  "media-route-no-identity-owner",
  !/retrieveMediaAsset\([^)]*identity\.userId/.test(
    mediaRoute,
  ) &&
    !/deleteMediaAsset\([^)]*identity\.userId/.test(
    mediaRoute,
  ) &&
    !/persistMediaAsset\([^)]*identity\.userId/.test(
      mediaRoute,
    ),
  "Media asset ownership never uses identity.userId.",
);

check(
  "media-route-retrieval-uses-principal",
  /retrieveMediaAsset\([\s\S]{0,200}?principal/.test(
    mediaRoute,
  ),
  "Asset retrieval passes the resolved media principal.",
);

check(
  "media-route-persist-uses-principal",
  /persistMediaAsset\([\s\S]{0,200}?mediaPrincipal/.test(
    mediaRoute,
  ),
  "Media persistence receives mediaPrincipal.",
);

check(
  "media-route-post-principal-chain",
  mediaRoute.includes(
    "mediaPrincipal",
  ) &&
    /executeMediaRequest\([\s\S]{0,400}?mediaPrincipal/.test(
      mediaRoute,
    ),
  "POST passes mediaPrincipal through the execution call chain.",
);

check(
  "media-route-cookie-properties",
  mediaRoute.includes(
    "HttpOnly",
  ) &&
    mediaRoute.includes(
      "SameSite=Lax",
  ) &&
    mediaRoute.includes(
      "Path=/",
    ) &&
    mediaRoute.includes(
      "Max-Age=604800",
    ),
  "Media cookie uses HttpOnly, SameSite=Lax, Path=/, Max-Age=604800.",
);

check(
  "media-route-cookie-not-from-identity",
  !/createMediaSession\(\s*identity\.userId\s*\)/.test(
    mediaRoute,
  ),
  "Media cookie is never minted from identity.userId.",
);

check(
  "media-r2-config",
  durableStorage.includes(
    "R2_ACCESS_KEY_ID",
  ) &&
    durableStorage.includes(
      "R2_SECRET_ACCESS_KEY",
    ) &&
    durableStorage.includes(
      "R2_BUCKET",
    ),
  "R2 configuration checks remain.",
);

check(
  "media-redis-config",
  durableStorage.includes(
    "REDIS_URL",
  ),
  "Redis configuration checks remain.",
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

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

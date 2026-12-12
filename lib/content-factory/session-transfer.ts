import {
  createHash,
  randomBytes,
} from "node:crypto";

import {
  getNamespacedStorageKey,
} from "@/lib/server-storage";

const TRANSFER_TTL_SECONDS = 10 * 60;
const TRANSFER_KEY_PREFIX =
  "aios:content-factory:session-transfer:";

const OWNER_ID_PATTERN = /^cf_[a-f0-9]{36}$/;

interface RedisResponse<T> {
  result?: T;
  error?: string;
}

function getRedisConfig(): {
  url: string;
  token: string;
} {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ?? "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? "";

  if (!url || !token) {
    throw new Error(
      "Content Factory session transfer requires Redis.",
    );
  }

  return { url, token };
}

async function executeRedis<T>(
  command: string[],
): Promise<T> {
  const { url, token } = getRedisConfig();

  const response = await fetch(
    url.replace(/\/+$/, ""),
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    },
  );

  const body = await response.text();
  let data: RedisResponse<T>;

  try {
    data = JSON.parse(body) as RedisResponse<T>;
  } catch {
    throw new Error(
      "Redis returned an invalid session-transfer response.",
    );
  }

  if (!response.ok || data.error) {
    throw new Error(
      "Redis session-transfer operation failed.",
    );
  }

  return data.result as T;
}

function hashCode(code: string): string {
  return createHash("sha256")
    .update(code, "utf8")
    .digest("hex");
}

function getTransferKey(hash: string): string {
  return getNamespacedStorageKey(
    `${TRANSFER_KEY_PREFIX}${hash}`,
  );
}

export async function createSessionTransferCode(
  ownerId: string,
): Promise<{
  code: string;
  expiresInSeconds: number;
}> {
  if (!OWNER_ID_PATTERN.test(ownerId)) {
    throw new Error("Invalid Content Factory owner ID.");
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = randomBytes(32).toString("base64url");
    const hash = hashCode(code);
    const key = getTransferKey(hash);

    const result = await executeRedis<string | null>([
      "SET",
      key,
      ownerId,
      "EX",
      String(TRANSFER_TTL_SECONDS),
      "NX",
    ]);

    if (result === "OK") {
      return {
        code,
        expiresInSeconds: TRANSFER_TTL_SECONDS,
      };
    }
  }

  throw new Error(
    "Unable to allocate a unique session-transfer code.",
  );
}

export async function redeemSessionTransferCode(
  code: string,
): Promise<string | null> {
  if (
    typeof code !== "string" ||
    !/^[A-Za-z0-9_-]{40,50}$/.test(code)
  ) {
    return null;
  }

  const hash = hashCode(code);
  const key = getTransferKey(hash);

  const script = [
    "local value = redis.call('GET', KEYS[1])",
    "if not value then return false end",
    "redis.call('DEL', KEYS[1])",
    "return value",
  ].join("\n");

  const result = await executeRedis<string | null | false>([
    "EVAL",
    script,
    "1",
    key,
  ]);

  if (
    typeof result !== "string" ||
    !OWNER_ID_PATTERN.test(result)
  ) {
    return null;
  }

  return result;
}

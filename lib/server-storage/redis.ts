import type { StorageAdapter } from "./types";

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

function getRedisConfig() {
  if (!REDIS_URL || !REDIS_TOKEN) {
    throw new Error("REDIS_CONFIGURATION_MISSING");
  }

  return {
    url: REDIS_URL.replace(/\/+$/, ""),
    token: REDIS_TOKEN,
  };
}

async function executeRedis<T>(command: string[]): Promise<T> {
  const config = getRedisConfig();

  let response: Response;

  try {
    response = await fetch(config.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      cache: "no-store",
    });
  } catch {
    throw new Error("REDIS_CONNECTION_FAILED");
  }

  if (!response.ok) {
    throw new Error(`REDIS_HTTP_ERROR:${response.status}`);
  }

  let payload: {
    result?: T;
    error?: string;
  };

  try {
    payload = await response.json();
  } catch {
    throw new Error("REDIS_INVALID_RESPONSE");
  }

  if (payload.error) {
    throw new Error(`REDIS_COMMAND_FAILED:${payload.error}`);
  }

  if (!("result" in payload)) {
    throw new Error("REDIS_RESULT_MISSING");
  }

  return payload.result as T;
}

/**
 * Atomic revision compare-and-set.
 *
 * expectedRevision = 0:
 *   The key must not exist.
 *
 * expectedRevision >= 1:
 *   The stored record must contain the exact revision.
 *
 * Corrupted records are rejected instead of overwritten.
 */
const COMPARE_AND_SET_REVISION_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "local expected = tonumber(ARGV[1])",
  "if not expected or expected < 0 or expected ~= math.floor(expected) then return redis.error_reply('INVALID_EXPECTED_REVISION') end",
  "if not raw then",
  "  if expected ~= 0 then return 0 end",
  "  redis.call('SET', KEYS[1], ARGV[2])",
  "  return 1",
  "end",
  "local ok, record = pcall(cjson.decode, raw)",
  "if not ok or type(record) ~= 'table' then return redis.error_reply('STORAGE_REVISION_RECORD_CORRUPTED') end",
  "local revision = record.revision",
  "if type(revision) ~= 'number' or revision < 1 or revision ~= math.floor(revision) then return redis.error_reply('STORAGE_REVISION_RECORD_CORRUPTED') end",
  "if revision ~= expected then return 0 end",
  "redis.call('SET', KEYS[1], ARGV[2])",
  "return 1",
].join("\n");

export const redisStorage: StorageAdapter = {
  mode: "redis",

  async get<T>(key: string): Promise<T | null> {
    const result = await executeRedis<string | null>([
      "GET",
      key,
    ]);

    if (result === null) {
      return null;
    }

    try {
      return JSON.parse(result) as T;
    } catch {
      return null;
    }
  },

  async set<T>(key: string, value: T): Promise<void> {
    await executeRedis<string>([
      "SET",
      key,
      JSON.stringify(value),
    ]);
  },

  async compareAndSetRevision<T>(
    key: string,
    expectedRevision: number,
    value: T
  ): Promise<boolean> {
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0
    ) {
      throw new Error("INVALID_EXPECTED_REVISION");
    }

    const result = await executeRedis<number>([
      "EVAL",
      COMPARE_AND_SET_REVISION_SCRIPT,
      "1",
      key,
      String(expectedRevision),
      JSON.stringify(value),
    ]);

    if (result === 1) {
      return true;
    }

    if (result === 0) {
      return false;
    }

    throw new Error("REDIS_INVALID_COMPARE_AND_SET_RESULT");
  },

  async delete(key: string): Promise<void> {
    await executeRedis<number>([
      "DEL",
      key,
    ]);
  },

  async health(): Promise<{
    success: boolean;
    mode: "redis" | "memory";
    error?: string;
  }> {
    try {
      await executeRedis<string>(["PING"]);

      return {
        success: true,
        mode: "redis",
      };
    } catch (error) {
      return {
        success: false,
        mode: "redis",
        error:
          error instanceof Error
            ? error.message
            : "REDIS_HEALTH_CHECK_FAILED",
      };
    }
  },
};

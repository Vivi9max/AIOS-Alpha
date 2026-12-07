import type {
  StorageAdapter,
} from "./types";

interface RedisResponse<T> {
  result?: T;
  error?: string;
}

const redisURL =
  process.env.UPSTASH_REDIS_REST_URL?.trim() ?? "";

const redisToken =
  process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ?? "";

function sanitizeRedisDiagnostic(
  value: string,
): string {
  let sanitized = value;

  if (redisToken) {
    sanitized = sanitized.split(redisToken).join("[REDACTED]");
  }

  if (redisURL) {
    sanitized = sanitized.split(redisURL).join("[REDIS_URL_REDACTED]");
  }

  sanitized = sanitized
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(
      /(token|authorization|password|secret)\s*[:=]\s*["']?[^"'\s,}]+/gi,
      "$1=[REDACTED]",
    );

  return sanitized.slice(0, 240);
}

function getRedisResponsePreview(
  body: string,
): string {
  const normalized =
    body.replace(/\s+/g, " ").trim();

  if (!normalized) {
    return "(empty response body)";
  }

  return sanitizeRedisDiagnostic(
    normalized.slice(0, 160),
  );
}

function getRedisHostname(): string {
  try {
    return new URL(redisURL).hostname;
  } catch {
    return "(invalid Redis REST URL)";
  }
}

function getRedisEndpointPathLength(): number {
  try {
    return new URL(redisURL).pathname.length;
  } catch {
    return 0;
  }
}

function getRedisOperation(
  command: string[],
): string {
  const operation =
    command[0]?.toUpperCase() ?? "UNKNOWN";

  return [
    "GET",
    "SET",
    "DEL",
    "EVAL",
    "PING",
  ].includes(operation)
    ? operation
    : "OTHER";
}

function getUtf8Bytes(
  value: string,
): number {
  return new TextEncoder().encode(value).length;
}

function buildRedisRequestDiagnostics(
  command: string[],
  authorization: string,
  commandBody: string,
  durationMs?: number,
): string[] {
  const argumentSizes =
    command.slice(1).map(getUtf8Bytes);

  return [
    `Operation: ${getRedisOperation(command)}.`,
    `Hostname: ${getRedisHostname()}.`,
    `Authorization header bytes: ${getUtf8Bytes(authorization)}.`,
    `Endpoint path length: ${getRedisEndpointPathLength()}.`,
    `Command argument count: ${command.length - 1}.`,
    `Largest command argument bytes: ${Math.max(0, ...argumentSizes)}.`,
    `Command body bytes: ${getUtf8Bytes(commandBody)}.`,
    ...(typeof durationMs === "number"
      ? [`Request duration: ${durationMs}ms.`]
      : []),
  ];
}

async function executeRedis<T>(
  command: string[],
): Promise<T> {
  if (!redisURL || !redisToken) {
    throw new Error(
      "Redis environment variables are missing.",
    );
  }

  const endpoint =
    redisURL.replace(/\/+$/, "");

  const authorization =
    `Bearer ${redisToken}`;

  const commandBody =
    JSON.stringify(command);

  const startedAt =
    Date.now();

  let response: Response;

  try {
    response =
      await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: commandBody,
        cache: "no-store",
      });
  } catch (error) {
    const durationMs =
      Date.now() - startedAt;

    const errorName =
      error instanceof Error
        ? error.name
        : "UnknownError";

    throw new Error(
      [
        "Redis REST request failed before receiving an HTTP response.",
        ...buildRedisRequestDiagnostics(
          command,
          authorization,
          commandBody,
          durationMs,
        ),
        `Fetch error type: ${sanitizeRedisDiagnostic(errorName)}.`,
      ].join(" "),
    );
  }

  const durationMs =
    Date.now() - startedAt;

  const contentType =
    response.headers.get("content-type") ?? "unknown";

  const body =
    await response.text();

  let data: RedisResponse<T>;

  try {
    data =
      JSON.parse(body) as RedisResponse<T>;
  } catch {
    const safeContentType =
      sanitizeRedisDiagnostic(contentType);

    const preview =
      getRedisResponsePreview(body);

    throw new Error(
      [
        "Redis REST returned a non-JSON response.",
        ...buildRedisRequestDiagnostics(
          command,
          authorization,
          commandBody,
          durationMs,
        ),
        `HTTP status: ${response.status}.`,
        `Content-Type: ${safeContentType}.`,
        `Response preview: ${preview}.`,
      ].join(" "),
    );
  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data)
  ) {
    throw new Error(
      [
        "Redis REST returned an invalid JSON response.",
        ...buildRedisRequestDiagnostics(
          command,
          authorization,
          commandBody,
          durationMs,
        ),
        `HTTP status: ${response.status}.`,
        `Content-Type: ${sanitizeRedisDiagnostic(contentType)}.`,
      ].join(" "),
    );
  }

  if (!response.ok || data.error) {
    const errorMessage =
      typeof data.error === "string"
        ? sanitizeRedisDiagnostic(data.error)
        : `Redis request failed with HTTP ${response.status}.`;

    throw new Error(
      [
        "Redis REST request failed.",
        ...buildRedisRequestDiagnostics(
          command,
          authorization,
          commandBody,
          durationMs,
        ),
        `HTTP status: ${response.status}.`,
        errorMessage,
      ].join(" "),
    );
  }

  return data.result as T;
}

export interface AtomicMarketResearchUsageResult {
  month: string;
  count: number;
  updatedAt: number;
  reserved: boolean;
}

const RESERVE_MARKET_RESEARCH_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "local record = nil",
  "if raw then local ok, parsed = pcall(cjson.decode, raw); if ok and type(parsed) == 'table' then record = parsed end end",
  "if not record or record.month ~= ARGV[1] or type(record.count) ~= 'number' then record = {month=ARGV[1], count=0, updatedAt=tonumber(ARGV[3])} end",
  "local limit = tonumber(ARGV[2])",
  "if limit and limit >= 0 and record.count >= limit then record.reserved = false; return cjson.encode(record) end",
  "record.count = math.floor(math.max(0, record.count)) + 1",
  "record.updatedAt = tonumber(ARGV[3])",
  "record.reserved = true",
  "redis.call('SET', KEYS[1], cjson.encode({month=record.month, count=record.count, updatedAt=record.updatedAt}))",
  "return cjson.encode(record)",
].join("\n");

const RELEASE_MARKET_RESEARCH_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "if not raw then return '0' end",
  "local ok, record = pcall(cjson.decode, raw)",
  "if not ok or type(record) ~= 'table' or record.month ~= ARGV[1] or type(record.count) ~= 'number' then return '0' end",
  "record.count = math.max(0, math.floor(record.count) - 1)",
  "record.updatedAt = tonumber(ARGV[2])",
  "redis.call('SET', KEYS[1], cjson.encode(record))",
  "return '1'",
].join("\n");

export async function reserveMarketResearchUsageAtomic(
  key: string,
  month: string,
  limit: number | null,
  now: number,
): Promise<AtomicMarketResearchUsageResult> {
  const result =
    await executeRedis<string>([
      "EVAL",
      RESERVE_MARKET_RESEARCH_SCRIPT,
      "1",
      key,
      month,
      limit === null ? "-1" : String(limit),
      String(now),
    ]);

  if (typeof result !== "string") {
    throw new Error(
      "Redis returned an invalid atomic usage result.",
    );
  }

  const parsed =
    JSON.parse(result) as Partial<AtomicMarketResearchUsageResult>;

  if (
    typeof parsed.month !== "string" ||
    typeof parsed.count !== "number" ||
    typeof parsed.updatedAt !== "number" ||
    typeof parsed.reserved !== "boolean"
  ) {
    throw new Error(
      "Redis returned an invalid atomic usage record.",
    );
  }

  return {
    month: parsed.month,
    count: Math.max(0, Math.floor(parsed.count)),
    updatedAt: parsed.updatedAt,
    reserved: parsed.reserved,
  };
}

export async function releaseMarketResearchUsageAtomic(
  key: string,
  month: string,
  now: number,
): Promise<boolean> {
  const result =
    await executeRedis<string>([
      "EVAL",
      RELEASE_MARKET_RESEARCH_SCRIPT,
      "1",
      key,
      month,
      String(now),
    ]);

  return result === "1";
}

export interface AtomicExecutionUsageResult {
  date: string;
  count: number;
  updatedAt: number;
  reserved: boolean;
}

const RESERVE_EXECUTION_USAGE_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "local record = nil",
  "if raw then local ok, parsed = pcall(cjson.decode, raw); if ok and type(parsed) == 'table' then record = parsed end end",
  "if not record or record.date ~= ARGV[1] or type(record.count) ~= 'number' then record = {date=ARGV[1], count=0, updatedAt=tonumber(ARGV[3])} end",
  "local limit = tonumber(ARGV[2])",
  "if limit and limit >= 0 and record.count >= limit then record.reserved = false; return cjson.encode(record) end",
  "record.count = math.floor(math.max(0, record.count)) + 1",
  "record.updatedAt = tonumber(ARGV[3])",
  "record.reserved = true",
  "redis.call('SET', KEYS[1], cjson.encode({date=record.date, count=record.count, updatedAt=record.updatedAt}))",
  "return cjson.encode(record)",
].join("\n");

export async function reserveExecutionUsageAtomic(
  key: string,
  date: string,
  limit: number | null,
  now: number,
): Promise<AtomicExecutionUsageResult> {
  const result =
    await executeRedis<string>([
      "EVAL",
      RESERVE_EXECUTION_USAGE_SCRIPT,
      "1",
      key,
      date,
      limit === null ? "-1" : String(limit),
      String(now),
    ]);

  if (typeof result !== "string") {
    throw new Error(
      "Redis returned an invalid atomic execution usage result.",
    );
  }

  const parsed =
    JSON.parse(result) as Partial<AtomicExecutionUsageResult>;

  if (
    typeof parsed.date !== "string" ||
    typeof parsed.count !== "number" ||
    typeof parsed.updatedAt !== "number" ||
    typeof parsed.reserved !== "boolean"
  ) {
    throw new Error(
      "Redis returned an invalid atomic execution usage record.",
    );
  }

  return {
    date: parsed.date,
    count: Math.max(0, Math.floor(parsed.count)),
    updatedAt: parsed.updatedAt,
    reserved: parsed.reserved,
  };
}

export interface AtomicProjectAssetIndexResult {
  assetIds: string[];
  added: boolean;
  removed: boolean;
}

const ADD_PROJECT_ASSET_INDEX_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "local list = {}",
  "if raw then local ok, parsed = pcall(cjson.decode, raw); if ok and type(parsed) == 'table' then list = parsed end end",
  "local target = ARGV[1]",
  "local found = false",
  "for _, item in ipairs(list) do if item == target then found = true end end",
  "if not found then table.insert(list, target) end",
  "redis.call('SET', KEYS[1], cjson.encode(list))",
  "return cjson.encode(list)",
].join("\n");

const REMOVE_PROJECT_ASSET_INDEX_SCRIPT = [
  "local raw = redis.call('GET', KEYS[1])",
  "if not raw then return cjson.encode({}) end",
  "local ok, list = pcall(cjson.decode, raw)",
  "if not ok or type(list) ~= 'table' then return cjson.encode({}) end",
  "local target = ARGV[1]",
  "local nextList = {}",
  "for _, item in ipairs(list) do if item ~= target then table.insert(nextList, item) end end",
  "redis.call('SET', KEYS[1], cjson.encode(nextList))",
  "return cjson.encode(nextList)",
].join("\n");

function parseAssetIdList(
  value: unknown,
): string[] {
  if (typeof value !== "string") {
    return [];
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const seen = new Set<string>();
  const ids: string[] = [];

  for (const item of parsed) {
    if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      ids.push(item);
    }
  }

  return ids;
}

export async function addProjectAssetIndexAtomic(
  key: string,
  assetId: string,
): Promise<AtomicProjectAssetIndexResult> {
  const result =
    await executeRedis<string>([
      "EVAL",
      ADD_PROJECT_ASSET_INDEX_SCRIPT,
      "1",
      key,
      assetId,
    ]);

  const assetIds = parseAssetIdList(result);

  return {
    assetIds,
    added: assetIds.includes(assetId),
    removed: false,
  };
}

export async function removeProjectAssetIndexAtomic(
  key: string,
  assetId: string,
): Promise<AtomicProjectAssetIndexResult> {
  const result =
    await executeRedis<string>([
      "EVAL",
      REMOVE_PROJECT_ASSET_INDEX_SCRIPT,
      "1",
      key,
      assetId,
    ]);

  const assetIds = parseAssetIdList(result);

  return {
    assetIds,
    added: false,
    removed: !assetIds.includes(assetId),
  };
}

export async function getProjectAssetIndex(
  key: string,
): Promise<string[]> {
  const result =
    await executeRedis<string | null>([
      "get",
      key,
    ]);

  return parseAssetIdList(result);
}

export const redisStorage: StorageAdapter = {
  mode: "redis",

  async get<T>(key: string): Promise<T | null> {
    const result =
      await executeRedis<string | null>([
        "get",
        key,
      ]);

    if (typeof result !== "string") {
      return null;
    }

    try {
      return JSON.parse(result) as T;
    } catch {
      return null;
    }
  },

  async set<T>(key: string, value: T): Promise<void> {
    await executeRedis([
      "set",
      key,
      JSON.stringify(value),
    ]);
  },

  async delete(key: string): Promise<void> {
    await executeRedis([
      "del",
      key,
    ]);
  },

  async health() {
    try {
      const result =
        await executeRedis<string>([
          "ping",
        ]);

      return {
        success: result === "PONG",
        mode: "redis" as const,
      };
    } catch (error) {
      return {
        success: false,
        mode: "redis" as const,
        error: error instanceof Error
          ? error.message
          : "Redis health check failed.",
      };
    }
  },
};

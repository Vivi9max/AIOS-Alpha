import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import * as ts from "typescript";

const root = process.cwd();

function pass(message) {
  process.stdout.write(`PASS ${message}\n`);
}

function compileTypeScript(source, filename) {
  const result = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      verbatimModuleSyntax: false,
    },
    reportDiagnostics: true,
  });

  const errors = (result.diagnostics ?? []).filter(
    (item) => item.category === ts.DiagnosticCategory.Error,
  );

  if (errors.length > 0) {
    throw new Error(
      ts.formatDiagnosticsWithColorAndContext(errors, {
        getCurrentDirectory: () => root,
        getCanonicalFileName: (name) => name,
        getNewLine: () => "\n",
      }),
    );
  }

  return result.outputText;
}

async function importTypeScriptModule(path, source) {
  const javascript = compileTypeScript(source, path);
  const encoded = Buffer.from(javascript).toString("base64");
  return import(`data:text/javascript;base64,${encoded}`);
}

function expectThrowsMessage(action, expected) {
  assert.throws(action, (error) => {
    assert.ok(
      error instanceof Error,
      "Expected an Error instance.",
    );
    assert.ok(
      error.message.includes(expected),
      `Expected error containing "${expected}", received "${error.message}".`,
    );
    return true;
  });
}

async function expectRejectMessage(action, expected) {
  await assert.rejects(action, (error) => {
    assert.ok(
      error instanceof Error,
      "Expected an Error instance.",
    );
    assert.ok(
      error.message.includes(expected),
      `Expected error containing "${expected}", received "${error.message}".`,
    );
    return true;
  });
}

const compositionPath = resolve(
  root,
  "lib/content-factory/composition.ts",
);
const routePath = resolve(
  root,
  "app/api/content-factory/projects/[projectId]/composition/route.ts",
);
const memoryPath = resolve(
  root,
  "lib/server-storage/memory.ts",
);
const redisPath = resolve(
  root,
  "lib/server-storage/redis.ts",
);

const [
  compositionSource,
  routeSource,
  memorySource,
  redisSource,
] = await Promise.all([
  readFile(compositionPath, "utf8"),
  readFile(routePath, "utf8"),
  readFile(memoryPath, "utf8"),
  readFile(redisPath, "utf8"),
]);

assert.match(
  compositionSource,
  /expectedRevision:\s*number/,
  "Composition save function must accept expectedRevision.",
);
assert.match(
  compositionSource,
  /currentRevision\s*!==\s*expectedRevision/,
  "Composition must reject stale client revisions.",
);
assert.match(
  compositionSource,
  /revision:\s*expectedRevision\s*\+\s*1/,
  "New revision must be derived from expectedRevision.",
);
assert.match(
  compositionSource,
  /compareAndSetRevision\(\s*key,\s*expectedRevision,\s*composition,/s,
  "CAS must use the caller's expectedRevision.",
);
assert.match(
  routeSource,
  /payload\.expectedRevision/,
  "PUT route must read expectedRevision from the request.",
);
assert.match(
  routeSource,
  /payload\.config/,
  "PUT route must pass the config envelope.",
);
assert.match(
  routeSource,
  /COMPOSITION_REVISION_CONFLICT[\s\S]*?409/,
  "Revision conflicts must map to HTTP 409.",
);
pass("Composition and route revision contract");

const memoryModule = await importTypeScriptModule(
  memoryPath,
  memorySource,
);
const memoryStorage = memoryModule.memoryStorage;

assert.ok(memoryStorage, "Memory adapter export is missing.");

const memoryPrefix = `cas-memory-${process.pid}-${Date.now()}`;
const memoryKey = `${memoryPrefix}-record`;

assert.equal(
  await memoryStorage.compareAndSetRevision(
    memoryKey,
    1,
    { revision: 2 },
  ),
  false,
  "A missing key must reject expectedRevision > 0.",
);

assert.equal(
  await memoryStorage.compareAndSetRevision(
    memoryKey,
    0,
    { revision: 1 },
  ),
  true,
  "Initial memory CAS must succeed at revision 0.",
);

assert.equal(
  await memoryStorage.compareAndSetRevision(
    memoryKey,
    0,
    { revision: 1, marker: "stale" },
  ),
  false,
  "Memory CAS must reject a stale revision.",
);

assert.equal(
  await memoryStorage.compareAndSetRevision(
    memoryKey,
    1,
    { revision: 2 },
  ),
  true,
  "Memory CAS must accept the current revision.",
);

const memoryConcurrentKey = `${memoryPrefix}-concurrent`;

assert.equal(
  await memoryStorage.compareAndSetRevision(
    memoryConcurrentKey,
    0,
    { revision: 1 },
  ),
  true,
);

const memoryConcurrentResults = await Promise.all([
  memoryStorage.compareAndSetRevision(
    memoryConcurrentKey,
    1,
    { revision: 2, writer: "A" },
  ),
  memoryStorage.compareAndSetRevision(
    memoryConcurrentKey,
    1,
    { revision: 2, writer: "B" },
  ),
]);

assert.equal(
  memoryConcurrentResults.filter(Boolean).length,
  1,
  "Exactly one concurrent memory CAS must succeed.",
);

const memoryCorruptKey = `${memoryPrefix}-corrupt`;

await memoryStorage.set(memoryCorruptKey, {
  revision: "not-a-number",
});

expectRejectMessage(
  () => memoryStorage.compareAndSetRevision(
    memoryCorruptKey,
    1,
    { revision: 2 },
  ),
  "STORAGE_REVISION_RECORD_CORRUPTED",
);

expectRejectMessage(
  () => memoryStorage.compareAndSetRevision(
    `${memoryPrefix}-invalid`,
    -1,
    { revision: 1 },
  ),
  "INVALID_EXPECTED_REVISION",
);

await Promise.all([
  memoryStorage.delete(memoryKey),
  memoryStorage.delete(memoryConcurrentKey),
  memoryStorage.delete(memoryCorruptKey),
]);

pass("Memory adapter create, update, stale rejection, concurrency and corruption");

assert.match(
  redisSource,
  /local raw = redis\.call\('GET', KEYS\[1\]\)/,
);
assert.match(
  redisSource,
  /if expected ~= 0 then return 0 end/,
);
assert.match(
  redisSource,
  /if revision ~= expected then return 0 end/,
);
assert.match(
  redisSource,
  /STORAGE_REVISION_RECORD_CORRUPTED/,
);
assert.match(
  redisSource,
  /"EVAL",\s*COMPARE_AND_SET_REVISION_SCRIPT,\s*"1",\s*key,\s*String\(expectedRevision\),\s*JSON\.stringify\(value\)/s,
  "Redis adapter must pass the expected revision and serialized value to EVAL.",
);
pass("Redis Lua source and adapter invocation contract");

process.env.UPSTASH_REDIS_REST_URL =
  "https://cas-verification.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN =
  "cas-verification-token";

const redisRecords = new Map();
const originalFetch = globalThis.fetch;

function redisMockResponse(payload) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

globalThis.fetch = async (url, options = {}) => {
  assert.equal(
    String(url),
    "https://cas-verification.invalid",
    "Redis adapter must use the configured REST endpoint.",
  );

  assert.equal(options.method, "POST");

  const headers = new Headers(options.headers);
  assert.equal(
    headers.get("authorization"),
    "Bearer cas-verification-token",
  );

  const command = JSON.parse(options.body);

  assert.ok(Array.isArray(command));
  assert.equal(command[0], "EVAL");

  const script = command[1];
  const keyCount = command[2];
  const key = command[3];
  const expectedRevision = Number(command[4]);
  const serializedValue = command[5];

  assert.equal(keyCount, "1");
  assert.equal(typeof key, "string");
  assert.ok(script.includes("redis.call('GET', KEYS[1])"));
  assert.ok(script.includes("redis.call('SET', KEYS[1], ARGV[2])"));

  if (
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0
  ) {
    return redisMockResponse({
      error: "INVALID_EXPECTED_REVISION",
    });
  }

  const raw = redisRecords.get(key);

  if (raw === undefined) {
    if (expectedRevision !== 0) {
      return redisMockResponse({ result: 0 });
    }

    redisRecords.set(key, serializedValue);
    return redisMockResponse({ result: 1 });
  }

  let record;

  try {
    record = JSON.parse(raw);
  } catch {
    return redisMockResponse({
      error: "STORAGE_REVISION_RECORD_CORRUPTED",
    });
  }

  if (
    !record ||
    typeof record !== "object" ||
    Array.isArray(record) ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 1
  ) {
    return redisMockResponse({
      error: "STORAGE_REVISION_RECORD_CORRUPTED",
    });
  }

  if (record.revision !== expectedRevision) {
    return redisMockResponse({ result: 0 });
  }

  redisRecords.set(key, serializedValue);
  return redisMockResponse({ result: 1 });
};

try {
  const redisModule = await importTypeScriptModule(
    redisPath,
    redisSource,
  );
  const redisStorage = redisModule.redisStorage;

  assert.ok(redisStorage, "Redis adapter export is missing.");

  const redisPrefix = `cas-redis-${process.pid}-${Date.now()}`;
  const redisKey = `${redisPrefix}-record`;

  assert.equal(
    await redisStorage.compareAndSetRevision(
      redisKey,
      1,
      { revision: 2 },
    ),
    false,
    "A missing Redis key must reject expectedRevision > 0.",
  );

  assert.equal(
    await redisStorage.compareAndSetRevision(
      redisKey,
      0,
      { revision: 1 },
    ),
    true,
    "Initial Redis adapter CAS must succeed at revision 0.",
  );

  assert.equal(
    await redisStorage.compareAndSetRevision(
      redisKey,
      0,
      { revision: 1, marker: "stale" },
    ),
    false,
    "Redis adapter must reject stale revisions.",
  );

  assert.equal(
    await redisStorage.compareAndSetRevision(
      redisKey,
      1,
      { revision: 2 },
    ),
    true,
    "Redis adapter must accept the current revision.",
  );

  const redisConcurrentKey = `${redisPrefix}-concurrent`;

  assert.equal(
    await redisStorage.compareAndSetRevision(
      redisConcurrentKey,
      0,
      { revision: 1 },
    ),
    true,
  );

  const redisConcurrentResults = await Promise.all([
    redisStorage.compareAndSetRevision(
      redisConcurrentKey,
      1,
      { revision: 2, writer: "A" },
    ),
    redisStorage.compareAndSetRevision(
      redisConcurrentKey,
      1,
      { revision: 2, writer: "B" },
    ),
  ]);

  assert.equal(
    redisConcurrentResults.filter(Boolean).length,
    1,
    "Exactly one concurrent mocked Redis CAS must succeed.",
  );

  const redisCorruptKey = `${redisPrefix}-corrupt`;

  redisRecords.set(redisCorruptKey, JSON.stringify({
    revision: "corrupted",
  }));

  await expectRejectMessage(
    () => redisStorage.compareAndSetRevision(
      redisCorruptKey,
      1,
      { revision: 2 },
    ),
    "STORAGE_REVISION_RECORD_CORRUPTED",
  );

  await expectRejectMessage(
    () => redisStorage.compareAndSetRevision(
      `${redisPrefix}-invalid`,
      -1,
      { revision: 1 },
    ),
    "INVALID_EXPECTED_REVISION",
  );

  pass("Redis adapter mock: create, update, stale rejection, concurrency and corruption");
} finally {
  globalThis.fetch = originalFetch;
}

process.stdout.write(
  "\nCOMPOSITION CAS VERIFICATION PASSED\n" +
  "Note: Redis behavior above uses a mocked REST/EVAL response. " +
  "It does not execute the Lua script on a live Upstash Redis instance.\n",
);

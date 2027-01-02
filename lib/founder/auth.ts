import type { NextRequest } from "next/server";

const FOUNDER_HEADERS = [
  "x-aios-founder-key",
  "x-founder-access-key",
  "x-access-key",
] as const;

export type FounderAuthFailure =
  | "not-configured"
  | "missing-key"
  | "invalid-key";

export interface FounderAuthDiagnostics {
  configured: boolean;
  authenticated: boolean;
  failure: FounderAuthFailure | null;
  source: string;
  configuredSource: string;
}

function getConfiguredFounderKey(): {
  key: string;
  source: string;
} {
  const primary = process.env.FOUNDER_ACCESS_KEY?.trim();

  if (primary) {
    return {
      key: primary,
      source: "FOUNDER_ACCESS_KEY",
    };
  }

  const legacy = process.env.AIOS_FOUNDER_ACCESS_KEY?.trim();

  if (legacy) {
    return {
      key: legacy,
      source: "AIOS_FOUNDER_ACCESS_KEY",
    };
  }

  return {
    key: "",
    source: "none",
  };
}

function getRequestFounderKey(
  request: NextRequest,
): {
  key: string;
  source: string;
} {
  for (const header of FOUNDER_HEADERS) {
    const value = request.headers.get(header)?.trim();

    if (value) {
      return {
        key: value,
        source: header,
      };
    }
  }

  const authorization = request.headers
    .get("authorization")
    ?.trim();

  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return {
      key: authorization.slice(7).trim(),
      source: "authorization",
    };
  }

  return {
    key: "",
    source: "none",
  };
}

function secureCompare(
  first: string,
  second: string,
): boolean {
  if (!first || !second) return false;

  const encoder = new TextEncoder();
  const a = encoder.encode(first);
  const b = encoder.encode(second);

  if (a.length !== b.length) return false;

  let difference = 0;

  for (let index = 0; index < a.length; index += 1) {
    difference |= a[index] ^ b[index];
  }

  return difference === 0;
}

export function getFounderAuthDiagnostics(
  request: NextRequest,
): FounderAuthDiagnostics {
  const configured = getConfiguredFounderKey();
  const received = getRequestFounderKey(request);

  if (!configured.key) {
    return {
      configured: false,
      authenticated: false,
      failure: "not-configured",
      source: received.source,
      configuredSource: configured.source,
    };
  }

  if (!received.key) {
    return {
      configured: true,
      authenticated: false,
      failure: "missing-key",
      source: received.source,
      configuredSource: configured.source,
    };
  }

  const authenticated = secureCompare(
    configured.key,
    received.key,
  );

  return {
    configured: true,
    authenticated,
    failure: authenticated ? null : "invalid-key",
    source: received.source,
    configuredSource: configured.source,
  };
}

export function isFounderConfigured(): boolean {
  return Boolean(getConfiguredFounderKey().key);
}

export function isFounderRequest(
  request: NextRequest,
): boolean {
  return getFounderAuthDiagnostics(request).authenticated;
}

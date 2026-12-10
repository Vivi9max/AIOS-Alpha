import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import type {
  NextRequest,
  NextResponse,
} from "next/server";

import type {
  ContentFactorySession,
} from "./types";

import {
  getProject,
} from "./store";

const COOKIE_NAME =
  "aios_cf_session";

const SESSION_TTL_SECONDS =
  60 * 60 * 24 * 30;

function getSecret(): string {
  const secret =
    process.env.CONTENT_FACTORY_SESSION_SECRET?.trim() ?? "";

  if (secret.length < 32) {
    throw new Error(
      "CONTENT_FACTORY_SESSION_SECRET must contain at least 32 characters.",
    );
  }

  return secret;
}

function sign(value: string): string {
  return createHmac(
    "sha256",
    getSecret(),
  )
    .update(value)
    .digest("base64url");
}

function safeEqual(
  first: string,
  second: string,
): boolean {
  const left = Buffer.from(first);
  const right = Buffer.from(second);

  return (
    left.length === right.length &&
    timingSafeEqual(left, right)
  );
}

export function createContentFactorySession(): {
  session: ContentFactorySession;
  token: string;
} {
  const ownerId =
    `cf_${randomBytes(18).toString("hex")}`;

  const expiresAt =
    Math.floor(Date.now() / 1000) +
    SESSION_TTL_SECONDS;

  const payload =
    `${ownerId}.${expiresAt}`;

  const token =
    `${payload}.${sign(payload)}`;

  return {
    session: {
      ownerId,
      expiresAt,
    },
    token,
  };
}

export function setContentFactorySessionCookie(
  response: NextResponse,
  token: string,
): void {
  response.cookies.set(
    COOKIE_NAME,
    token,
    {
      httpOnly: true,
      secure:
        process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    },
  );
}

export function readContentFactorySession(
  request: NextRequest,
): ContentFactorySession | null {
  const token =
    request.cookies.get(COOKIE_NAME)?.value;

  if (!token) {
    return null;
  }

  const parts = token.split(".");

  if (parts.length !== 3) {
    return null;
  }

  const [
    ownerId,
    expiryText,
    signature,
  ] = parts;

  if (
    !/^cf_[a-f0-9]{36}$/.test(ownerId) ||
    !/^\d{10,}$/.test(expiryText)
  ) {
    return null;
  }

  const expiresAt =
    Number(expiryText);

  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  try {
    const expected =
      sign(`${ownerId}.${expiryText}`);

    if (!safeEqual(expected, signature)) {
      return null;
    }
  } catch {
    return null;
  }

  return {
    ownerId,
    expiresAt,
  };
}

export async function requireProjectOwnership(
  request: NextRequest,
  projectId: string,
): Promise<
  | { ok: true; session: ContentFactorySession }
  | { ok: false; status: number; error: string }
> {
  const session =
    readContentFactorySession(request);

  if (!session) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required.",
    };
  }

  const trimmedProjectId =
    projectId.trim();

  if (!trimmedProjectId) {
    return {
      ok: false,
      status: 400,
      error: "Project ID is required.",
    };
  }

  const project =
    await getProject(trimmedProjectId);

  if (!project) {
    return {
      ok: false,
      status: 404,
      error: "Project not found.",
    };
  }

  if (project.ownerId !== session.ownerId) {
    return {
      ok: false,
      status: 403,
      error: "Project access denied.",
    };
  }

  return {
    ok: true,
    session,
  };
}

export function assertSameOrigin(
  request: NextRequest,
): boolean {
  const origin =
    request.headers.get("origin");

  if (!origin) {
    return false;
  }

  try {
    return (
      new URL(origin).origin ===
      request.nextUrl.origin
    );
  } catch {
    return false;
  }
}

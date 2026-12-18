import {
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { IncomingMessage } from "node:http";
import { parse, type SerializeOptions, serialize } from "cookie";
import { jwtVerify, SignJWT } from "jose";

/*
 * Ask AI sessions, using the same client contract as hosted docs.page
 * (`components/agent/chat.tsx`): an HttpOnly session cookie scoped to the agent
 * endpoint, a readable CSRF cookie, and the CSRF token echoed back in the
 * `X-Agent-Session` header.
 */
export const AGENT_SESSION_COOKIE_NAME = "agent_session";
export const AGENT_CSRF_COOKIE_NAME = "agent_session_csrf";
export const AGENT_SESSION_HEADER_NAME = "x-agent-session";

const AUDIENCE = "docs.page-export-agent";
const TTL_SECONDS = 60 * 60;

export type SessionConfig = {
  secret: Uint8Array;
  basePath: string;
  site: string;
};

export function createSessionSecret(
  env: NodeJS.ProcessEnv,
  warn: (message: string) => void,
) {
  const configured = env.AGENT_SESSION_SECRET?.trim();
  if (configured) {
    return new TextEncoder().encode(configured);
  }
  if (env.NODE_ENV === "production") {
    warn(
      "AGENT_SESSION_SECRET is not set; using a random secret. Sessions reset on restart and fail across replicas.",
    );
  }
  return new Uint8Array(randomBytes(32));
}

function csrfFor(config: SessionConfig, sid: string) {
  return createHmac("sha256", config.secret)
    .update(`csrf:${sid}`)
    .digest("base64url");
}

/** Whether the request reached us over HTTPS (honouring proxies when trusted). */
export function isSecureRequest(req: IncomingMessage, trustedProxies: number) {
  if ((req.socket as { encrypted?: boolean }).encrypted) {
    return true;
  }
  if (trustedProxies > 0) {
    // The nearest proxy's value is the last entry.
    const proto = String(req.headers["x-forwarded-proto"] ?? "")
      .split(",")
      .at(-1)
      ?.trim()
      .toLowerCase();
    return proto === "https";
  }
  return false;
}

function cookie(
  name: string,
  value: string,
  options: SerializeOptions,
  secure: boolean,
) {
  return serialize(name, value, { ...options, sameSite: "lax", secure });
}

export async function createSessionCookies(
  config: SessionConfig,
  secure: boolean,
): Promise<string[]> {
  const sid = randomUUID();
  const token = await new SignJWT({ sid, site: config.site })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${TTL_SECONDS}s`)
    .sign(config.secret);

  return [
    cookie(
      AGENT_SESSION_COOKIE_NAME,
      token,
      {
        httpOnly: true,
        maxAge: TTL_SECONDS,
        path: `${config.basePath}/api/agent`,
      },
      secure,
    ),
    cookie(
      AGENT_CSRF_COOKIE_NAME,
      csrfFor(config, sid),
      { maxAge: TTL_SECONDS, path: config.basePath || "/" },
      secure,
    ),
  ];
}

export type SessionCheck =
  | { ok: true; sid: string }
  | { ok: false; status: 401 | 403; error: string };

export async function verifySession(
  config: SessionConfig,
  req: IncomingMessage,
): Promise<SessionCheck> {
  const cookies = parse(req.headers.cookie ?? "");
  const token = cookies[AGENT_SESSION_COOKIE_NAME];
  let sid: string | undefined;

  if (token) {
    try {
      const { payload, protectedHeader } = await jwtVerify(
        token,
        config.secret,
        {
          audience: AUDIENCE,
        },
      );
      if (protectedHeader.alg === "HS256" && typeof payload.sid === "string") {
        sid = payload.sid;
      }
    } catch {
      sid = undefined;
    }
  }

  if (!sid) {
    return {
      ok: false,
      status: 401,
      error:
        "Invalid, missing, or expired agent session. Refresh the page and try again.",
    };
  }

  const header = req.headers[AGENT_SESSION_HEADER_NAME];
  const provided = Array.isArray(header) ? header[0] : header;
  const expected = csrfFor(config, sid);
  if (
    !provided ||
    provided.length !== expected.length ||
    !timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  ) {
    return { ok: false, status: 403, error: "Invalid agent session header." };
  }

  return { ok: true, sid };
}

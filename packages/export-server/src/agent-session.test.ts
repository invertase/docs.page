import { describe, expect, test } from "bun:test";
import type { IncomingMessage } from "node:http";
import { clientIp, parseTrustProxy } from "./agent";
import {
  createSessionCookies,
  isSecureRequest,
  type SessionConfig,
  verifySession,
} from "./session";

function request(
  headers: Record<string, string>,
  remoteAddress = "10.0.0.1",
  encrypted = false,
): IncomingMessage {
  return { headers, socket: { remoteAddress, encrypted } } as never;
}

describe("clientIp", () => {
  test("ignores X-Forwarded-For without trusted proxies", () => {
    expect(clientIp(request({ "x-forwarded-for": "1.1.1.1" }), 0)).toBe(
      "10.0.0.1",
    );
  });

  test("uses the entry added by the trusted proxy, not a spoofed one", () => {
    // Client sent "6.6.6.6"; the proxy appended the real client address.
    const req = request({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" });
    expect(clientIp(req, 1)).toBe("2.2.2.2");
    expect(
      clientIp(request({ "x-forwarded-for": "6.6.6.6, 2.2.2.2, 3.3.3.3" }), 2),
    ).toBe("2.2.2.2");
  });

  test("parses TRUST_PROXY", () => {
    expect(parseTrustProxy(undefined)).toBe(0);
    expect(parseTrustProxy("0")).toBe(0);
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy("true")).toBe(1);
    expect(parseTrustProxy("2")).toBe(2);
    expect(parseTrustProxy("nope")).toBe(0);
  });
});

describe("isSecureRequest", () => {
  test("direct TLS", () => {
    expect(isSecureRequest(request({}, "x", true), 0)).toBe(true);
  });

  test("forwarded proto only counts behind a trusted proxy", () => {
    const req = request({ "x-forwarded-proto": "https" });
    expect(isSecureRequest(req, 0)).toBe(false);
    expect(isSecureRequest(req, 1)).toBe(true);
    expect(
      isSecureRequest(request({ "x-forwarded-proto": "https, http" }), 1),
    ).toBe(false);
  });
});

describe("sessions", () => {
  const config: SessionConfig = {
    secret: new TextEncoder().encode("test-secret"),
    basePath: "/docs",
    site: "Test",
  };

  test("cookies are scoped and only Secure over HTTPS", async () => {
    const plain = await createSessionCookies(config, false);
    expect(plain[0]).toContain("Path=/docs/api/agent");
    expect(plain[0]).toContain("HttpOnly");
    expect(plain[1]).toContain("Path=/docs");
    expect(plain.some((cookie) => /;\s*Secure/i.test(cookie))).toBe(false);
    const secure = await createSessionCookies(config, true);
    expect(secure.every((cookie) => /;\s*Secure/i.test(cookie))).toBe(true);
  });

  test("verifies the session cookie and CSRF header", async () => {
    const cookies = await createSessionCookies(config, false);
    const cookieHeader = cookies
      .map((cookie) => cookie.split(";")[0])
      .join("; ");
    const csrf = cookies[1]?.split(";")[0]?.split("=")[1] ?? "";

    expect((await verifySession(config, request({}))).ok).toBe(false);
    const noHeader = await verifySession(
      config,
      request({ cookie: cookieHeader }),
    );
    expect(noHeader.ok ? 200 : noHeader.status).toBe(403);
    const wrong = await verifySession(
      config,
      request({
        cookie: cookieHeader,
        "x-agent-session": "x".repeat(csrf.length),
      }),
    );
    expect(wrong.ok).toBe(false);
    const ok = await verifySession(
      config,
      request({ cookie: cookieHeader, "x-agent-session": csrf }),
    );
    expect(ok.ok).toBe(true);

    const otherSecret = {
      ...config,
      secret: new TextEncoder().encode("other"),
    };
    expect(
      (
        await verifySession(
          otherSecret,
          request({ cookie: cookieHeader, "x-agent-session": csrf }),
        )
      ).ok,
    ).toBe(false);
  });
});

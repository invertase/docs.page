import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { acceptPrefersMarkdown } from "@docs.page/renderer/core";

/** Build a Web `Headers` from Node request headers (for `resolveDocsRoute` and similar). */
export function incomingHttpHeadersToWebHeaders(
  incoming: IncomingHttpHeaders,
): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    const values = Array.isArray(value) ? value : [value];
    for (const v of values) headers.append(key, v);
  }
  return headers;
}

function firstHeaderValue(value: string | string[] | null | undefined) {
  if (value == null) {
    return undefined;
  }

  return Array.isArray(value) ? value[0] : value;
}

/**
 * Cloudflare and Railway each append `X-Forwarded-*`. Web `Headers#get`
 * joins those hops with `", "`, which is not a valid URL origin.
 */
function firstForwardedToken(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const token = value.split(",")[0]?.trim();
  return token || undefined;
}

function isWebHeaders(
  headers: Headers | IncomingHttpHeaders,
): headers is Headers {
  return "get" in headers && typeof headers.get === "function";
}

function getHeaderValue(headers: Headers | IncomingHttpHeaders, name: string) {
  if (isWebHeaders(headers)) {
    return headers.get(name) ?? undefined;
  }

  return firstHeaderValue(
    headers[name.toLowerCase() as keyof IncomingHttpHeaders],
  );
}

/** Public site origin, honoring reverse-proxy forwarding headers when present. */
export function getRequestOriginFromHeaders(
  headers: Headers | IncomingHttpHeaders,
) {
  const protocol =
    firstForwardedToken(getHeaderValue(headers, "x-forwarded-proto")) ?? "http";
  const host =
    firstForwardedToken(getHeaderValue(headers, "x-forwarded-host")) ??
    firstForwardedToken(getHeaderValue(headers, "host")) ??
    "localhost";

  return `${protocol}://${host}`;
}

export function getRequestOrigin(
  request: Pick<IncomingMessage, "headers">,
): string {
  return getRequestOriginFromHeaders(request.headers);
}

export function getAbsoluteRequestUrl(
  request: Pick<IncomingMessage, "headers" | "url">,
): string {
  return new URL(request.url ?? "/", getRequestOrigin(request)).toString();
}

export { acceptPrefersMarkdown };

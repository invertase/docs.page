import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { Accept } from "@mjackson/headers";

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

/** Page URLs return HTML or markdown depending on these request headers. */
export const DOCS_PAGE_VARY = "Accept, User-Agent";

/**
 * AI tools fetching a page because a person asked, as documented by each
 * vendor. Search and training crawlers are left out so they index the HTML.
 */
const AI_FETCHER_USER_AGENT =
  /\b(?:ChatGPT-User|Claude-User|MistralAI-User|Perplexity-User)\b/i;

/**
 * Whether a docs page request should get raw markdown instead of HTML.
 *
 * Naming a markdown type in `Accept` decides it, by weight against HTML.
 * Otherwise only known AI fetchers get markdown, unless their `Accept` rules it
 * out. They may send a browser-style list, so naming HTML alongside a
 * wildcard does not opt out. Wildcards mean HTML for everyone else.
 */
export function prefersMarkdown(headers: Headers): boolean {
  const accept = new Accept(headers.get("accept") ?? "");
  const markdown = accept.get("text/markdown") ?? accept.get("text/x-markdown");

  if (markdown !== null) {
    const html = Math.max(
      accept.getWeight("text/html"),
      accept.getWeight("application/xhtml+xml"),
    );

    return markdown > 0 && markdown >= html;
  }

  return (
    AI_FETCHER_USER_AGENT.test(headers.get("user-agent") ?? "") &&
    (accept.size === 0 || accept.accepts("text/markdown"))
  );
}

import { describe, expect, test } from "bun:test";
import type { IncomingHttpHeaders } from "node:http";
import {
  getRequestOriginFromHeaders,
  incomingHttpHeadersToWebHeaders,
  prefersMarkdown,
} from "./incoming-http-headers";

describe("getRequestOriginFromHeaders", () => {
  test("uses a single forwarded proto and host", () => {
    expect(
      getRequestOriginFromHeaders(
        new Headers({
          "x-forwarded-proto": "https",
          "x-forwarded-host": "docs.page",
        }),
      ),
    ).toBe("https://docs.page");
  });

  test("takes the first hop when Cloudflare and Railway both append proto", () => {
    const incoming: IncomingHttpHeaders = {
      "x-forwarded-proto": ["https", "https"],
      host: "docs.page",
    };

    const origin = getRequestOriginFromHeaders(
      incomingHttpHeadersToWebHeaders(incoming),
    );

    expect(origin).toBe("https://docs.page");
    expect(new URL("/invertase/docs.page/llms.txt", origin).toString()).toBe(
      "https://docs.page/invertase/docs.page/llms.txt",
    );
  });

  test("takes the first hop from a comma-joined forwarded host", () => {
    expect(
      getRequestOriginFromHeaders({
        "x-forwarded-proto": "https, http",
        "x-forwarded-host": "docs.page, docs.page",
      }),
    ).toBe("https://docs.page");
  });
});

describe("prefersMarkdown", () => {
  const BROWSER_ACCEPT =
    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";
  const CHATGPT_USER =
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)";

  const negotiate = (accept?: string, userAgent?: string) => {
    const headers = new Headers();
    if (accept !== undefined) headers.set("accept", accept);
    if (userAgent !== undefined) headers.set("user-agent", userAgent);
    return prefersMarkdown(headers);
  };

  test.each([
    [undefined],
    [""],
    ["*/*"],
    ["text/*"],
    ["text/plain"],
    ["text/html"],
    [BROWSER_ACCEPT],
    ["text/html, text/markdown;q=0.5"],
    ["text/markdown;q=0, */*"],
  ])("serves HTML for Accept %p", (accept) => {
    expect(negotiate(accept)).toBe(false);
    expect(negotiate(accept, "curl/8.7.1")).toBe(false);
  });

  test.each([
    ["text/markdown"],
    ["text/x-markdown"],
    ["text/markdown, */*"],
    ["text/markdown, text/html, */*"],
    ["text/markdown, text/html;q=0.9"],
  ])("serves markdown for Accept %p", (accept) => {
    expect(negotiate(accept)).toBe(true);
  });

  test.each([
    [CHATGPT_USER],
    ["Claude-User (claude-code/2.1.107; +https://support.anthropic.com/)"],
    ["Mozilla/5.0 (compatible; MistralAI-User/1.0)"],
    ["Mozilla/5.0 (compatible; Perplexity-User/1.0)"],
  ])("serves markdown to AI fetcher %p", (userAgent) => {
    expect(negotiate("*/*", userAgent)).toBe(true);
    expect(negotiate(undefined, userAgent)).toBe(true);
    expect(negotiate(BROWSER_ACCEPT, userAgent)).toBe(true);
  });

  test.each([
    ["text/html"],
    ["text/html, text/markdown;q=0.5"],
    ["text/markdown;q=0, */*"],
  ])("serves HTML to an AI fetcher that rules markdown out with %p", (accept) => {
    expect(negotiate(accept, CHATGPT_USER)).toBe(false);
  });

  test.each([
    ["Google-Site-Verification/1.0"],
    [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    ],
    ["Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"],
    ["Mozilla/5.0 (compatible; GPTBot/1.3; +https://openai.com/gptbot)"],
    [
      "Mozilla/5.0 (compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot)",
    ],
    ["Mozilla/5.0 (compatible; PerplexityBot/1.0)"],
  ])("serves HTML to crawler %p", (userAgent) => {
    expect(negotiate("*/*", userAgent)).toBe(false);
  });
});

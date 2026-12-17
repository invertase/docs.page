import { describe, expect, test } from "bun:test";
import {
  getFrontmatterRedirect,
  matchConfigRedirect,
  resolveExportRedirectTarget,
  safeRedirectKey,
} from "./export-redirects";

describe("resolveExportRedirectTarget", () => {
  test("relative targets resolve against the base path", () => {
    expect(resolveExportRedirectTarget("guide", "")).toBe("/guide");
    expect(resolveExportRedirectTarget("/guide", "/docs")).toBe("/docs/guide");
    expect(resolveExportRedirectTarget("/a?b=1#c", "/docs")).toBe(
      "/docs/a?b=1#c",
    );
    expect(resolveExportRedirectTarget("../up", "/docs")).toBe("/docs/../up");
  });

  test("http(s) targets are kept", () => {
    expect(resolveExportRedirectTarget("https://example.com/x", "")).toBe(
      "https://example.com/x",
    );
  });

  test("unsafe targets are rejected", () => {
    for (const target of [
      "",
      "   ",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:x",
      "//evil.com",
      "/\\evil.com",
      "\\\\evil.com",
      "/a b",
      "/a\nb",
      "https://example.com/a\nb",
    ]) {
      expect(resolveExportRedirectTarget(target, "")).toBeNull();
    }
  });
});

describe("safeRedirectKey", () => {
  test("accepts doc paths", () => {
    expect(safeRedirectKey("/old/page/")).toBe("old/page");
  });

  test("rejects traversal and odd keys", () => {
    for (const key of [
      "../../../x",
      "a/../../b",
      "%2e%2e/x",
      "a\\b",
      "",
      "/",
      ".hidden",
    ]) {
      expect(safeRedirectKey(key)).toBeNull();
    }
  });
});

describe("matchConfigRedirect", () => {
  const redirects = {
    "/old": "/new",
    "other/": "",
    "../../etc": "/x",
  };

  test("matches ignoring slashes", () => {
    expect(matchConfigRedirect("old", redirects)).toBe("/new");
  });

  test("empty target means no redirect", () => {
    expect(matchConfigRedirect("other", redirects)).toBeNull();
  });

  test("unsafe keys never match", () => {
    expect(matchConfigRedirect("../../etc", redirects)).toBeNull();
  });
});

describe("getFrontmatterRedirect", () => {
  test("reads a trimmed string", () => {
    expect(getFrontmatterRedirect({ redirect: " /x " })).toBe("/x");
    expect(getFrontmatterRedirect({ redirect: 1 })).toBeNull();
    expect(getFrontmatterRedirect({})).toBeNull();
  });
});

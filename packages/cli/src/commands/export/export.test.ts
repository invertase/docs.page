import { describe, expect, test } from "bun:test";
import {
  docPathForFile,
  normalizeBasePath,
  normalizeSiteUrl,
  resolvePageFiles,
} from "./bundle";
import { escapeHtmlAttribute, safeJsonForScriptTag } from "./render";
import { parseGitHubRemote, parseGitHubTarget } from "./source";

describe("parseGitHubTarget", () => {
  test("owner/repo", () => {
    expect(parseGitHubTarget("acme/docs")).toEqual({
      owner: "acme",
      repository: "docs",
      ref: null,
      pullRequest: null,
    });
  });

  test("refs and pull requests", () => {
    expect(parseGitHubTarget("acme/docs@v2.0.0").ref).toBe("v2.0.0");
    expect(parseGitHubTarget("acme/docs~feat/x").ref).toBe("feat/x");
    expect(parseGitHubTarget("acme/docs#123")).toEqual({
      owner: "acme",
      repository: "docs",
      ref: "refs/pull/123/head",
      pullRequest: 123,
    });
  });

  test("rejects invalid input", () => {
    for (const value of [
      "acme",
      "acme/",
      "/docs",
      "a/b/c",
      "acme/docs#x",
      "acme/docs@",
      "a b/c",
    ]) {
      expect(() => parseGitHubTarget(value)).toThrow();
    }
  });
});

describe("parseGitHubRemote", () => {
  test("https and ssh", () => {
    expect(parseGitHubRemote("https://github.com/acme/docs.git")).toEqual({
      owner: "acme",
      repository: "docs",
    });
    expect(parseGitHubRemote("git@github.com:acme/docs.git")).toEqual({
      owner: "acme",
      repository: "docs",
    });
    expect(parseGitHubRemote("https://gitlab.com/acme/docs.git")).toBeNull();
  });
});

describe("page resolution", () => {
  test("maps files to doc paths", () => {
    expect(docPathForFile("index.mdx")).toBe("");
    expect(docPathForFile("a/b.mdx")).toBe("a/b");
    expect(docPathForFile("a/b/index.md")).toBe("a/b");
  });

  test("prefers index.mdx, then .mdx, then index.md, then .md", () => {
    const { pages, shadowed } = resolvePageFiles([
      "a.mdx",
      "a/index.mdx",
      "a/index.md",
      "a.md",
      "b.md",
      "b/index.md",
      "index.md",
    ]);
    expect(pages.get("a")).toBe("a/index.mdx");
    expect(pages.get("b")).toBe("b/index.md");
    expect(pages.get("")).toBe("index.md");
    expect(shadowed.filter((s) => s.docPath === "a")).toHaveLength(3);
  });
});

describe("option normalization", () => {
  test("base path", () => {
    expect(normalizeBasePath(undefined)).toBe("");
    expect(normalizeBasePath("/")).toBe("");
    expect(normalizeBasePath("docs/")).toBe("/docs");
    expect(normalizeBasePath("/a/b")).toBe("/a/b");
    expect(() => normalizeBasePath("/a/../b")).toThrow();
    expect(() => normalizeBasePath("/a b")).toThrow();
  });

  test("site url", () => {
    expect(normalizeSiteUrl("https://docs.example.com/")).toBe(
      "https://docs.example.com",
    );
    expect(() => normalizeSiteUrl("ftp://x")).toThrow();
    expect(() => normalizeSiteUrl("https://x.com/sub")).toThrow();
  });
});

describe("escaping", () => {
  test("JSON in script tags", () => {
    const json = safeJsonForScriptTag({ a: "</script><b>&\u2028\u2029" });
    expect(json).not.toContain("<");
    expect(json).not.toContain(">");
    expect(json).not.toContain("&");
    expect(JSON.parse(json)).toEqual({ a: "</script><b>&\u2028\u2029" });
  });

  test("HTML attributes", () => {
    expect(escapeHtmlAttribute(`"'<>&`)).toBe("&quot;&#39;&lt;&gt;&amp;");
  });
});

import { describe, expect, test } from "bun:test";
import {
  cacheControlFor,
  contentTypeFor,
  safeRelativePath,
  stripBasePath,
} from "./static";

describe("safeRelativePath", () => {
  test("normalizes clean paths", () => {
    expect(safeRelativePath("/")).toBe("");
    expect(safeRelativePath("/a/b/")).toBe("a/b");
    expect(safeRelativePath("/a%20b")).toBe("a b");
  });

  test("rejects traversal and odd input", () => {
    for (const value of [
      "/../etc/passwd",
      "/a/../../b",
      "/%2e%2e/x",
      "/a%00b",
      "/a\\b",
      "/%E0%A4%A",
      "/./x",
    ]) {
      expect(safeRelativePath(value)).toBeNull();
    }
  });
});

describe("stripBasePath", () => {
  test("without a base path", () => {
    expect(stripBasePath("/x", "")).toBe("/x");
  });

  test("with a base path", () => {
    expect(stripBasePath("/docs", "/docs")).toBe("/");
    expect(stripBasePath("/docs/a", "/docs")).toBe("/a");
    expect(stripBasePath("/docsx", "/docs")).toBeNull();
    expect(stripBasePath("/", "/docs")).toBeNull();
  });
});

describe("headers", () => {
  test("cache control", () => {
    expect(cacheControlFor("_assets/client-abc123.js")).toContain("immutable");
    expect(cacheControlFor("_assets/chunks/x-1.js")).toContain("immutable");
    expect(cacheControlFor("_assets/fa/solid.min.css")).toBe(
      "public, max-age=86400",
    );
    expect(cacheControlFor("_assets/docs/logo.png")).toBe("no-cache");
    expect(cacheControlFor("index.html")).toBe("no-cache");
  });

  test("content types", () => {
    expect(contentTypeFor("a.svg")).toBe("image/svg+xml");
    expect(contentTypeFor("a.unknown")).toBe("application/octet-stream");
  });
});

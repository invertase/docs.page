import { describe, expect, test } from "bun:test";
import { resolveActiveTabId, resolveInternalDocHref } from "./docs-nav";
import {
  buildPublicPathname,
  buildRawDocPathname,
  extractDocPathFromPathname,
  getDocsRepoScopedPath,
  getLlmsTxtPathname,
  getMcpEndpointPathname,
  getMcpEndpointUrl,
  getSearchIndexPathname,
  getSitemapPathname,
} from "./docs-paths";
import { isDefaultBranchRoute, type ResolvedDocsRoute } from "./docs-routing";

function exportRoute(basePath: string, docPath: string): ResolvedDocsRoute {
  const publicPathname = buildPublicPathname({
    requestMode: "export",
    owner: "",
    repository: "",
    ref: null,
    docPath,
    basePath,
  });
  return {
    owner: "",
    repository: "",
    ref: null,
    docPath,
    requestMode: "export",
    vanity: false,
    customDomain: false,
    canonicalPathname: publicPathname,
    publicPathname,
    canonicalUrl: null,
    basePath,
  };
}

describe("export routes without a base path", () => {
  test("public pathnames", () => {
    expect(exportRoute("", "").publicPathname).toBe("/");
    expect(exportRoute("", "a/b").publicPathname).toBe("/a/b");
  });

  test("raw markdown", () => {
    expect(buildRawDocPathname("/", "")).toBe("/index.md");
    expect(buildRawDocPathname("/a/b", "")).toBe("/a/b.md");
  });

  test("utility paths", () => {
    const r = exportRoute("", "");
    expect(getDocsRepoScopedPath(r)).toBe("/");
    expect(getSearchIndexPathname(r)).toBe("/search.json");
    expect(getMcpEndpointPathname(r)).toBe("/mcp");
    expect(getSitemapPathname(r)).toBe("/sitemap.xml");
  });
});

describe("export routes under /docs", () => {
  test("public pathnames", () => {
    expect(exportRoute("/docs", "").publicPathname).toBe("/docs");
    expect(exportRoute("/docs", "a/b").publicPathname).toBe("/docs/a/b");
  });

  test("extracts doc paths, stripping the base path", () => {
    const r = exportRoute("/docs", "");
    expect(extractDocPathFromPathname("/docs", r)).toBe("");
    expect(extractDocPathFromPathname("/docs/", r)).toBe("");
    expect(extractDocPathFromPathname("/docs/a/b", r)).toBe("a/b");
    expect(extractDocPathFromPathname("/docs/a/b?x=1#h", r)).toBe("a/b");
    expect(extractDocPathFromPathname("/docsx/a", r)).toBe("docsx/a");
  });

  test("raw markdown for root and nested pages", () => {
    expect(buildRawDocPathname("/docs", "/docs")).toBe("/docs/index.md");
    expect(buildRawDocPathname("/docs/", "/docs")).toBe("/docs/index.md");
    expect(buildRawDocPathname("/docs/a/b", "/docs")).toBe("/docs/a/b.md");
  });

  test("utility paths", () => {
    const r = exportRoute("/docs", "a");
    expect(getDocsRepoScopedPath(r)).toBe("/docs");
    expect(getSearchIndexPathname(r)).toBe("/docs/search.json");
    expect(getMcpEndpointPathname(r)).toBe("/docs/mcp");
    expect(getLlmsTxtPathname(r)).toBe("/docs/llms.txt");
    expect(getMcpEndpointUrl(r, "https://example.com")).toBe(
      "https://example.com/docs/mcp",
    );
  });

  test("internal links keep the base path", () => {
    const r = exportRoute("/docs", "guide/intro");
    expect(resolveInternalDocHref(r, "/")).toBe("/docs");
    expect(resolveInternalDocHref(r, "/reference/api")).toBe(
      "/docs/reference/api",
    );
    expect(resolveInternalDocHref(r, "#anchor")).toBe("#anchor");
    expect(resolveInternalDocHref(r, "https://example.com")).toBe(
      "https://example.com",
    );
  });

  test("active tab matches under the base path", () => {
    const r = exportRoute("/docs", "reference/api");
    const tabs = [
      { id: "docs", title: "Docs", href: "/" },
      { id: "ref", title: "Reference", href: "/reference" },
    ];
    expect(resolveActiveTabId(r, tabs, [])).toBe("ref");
  });
});

describe("getMcpEndpointUrl", () => {
  test("returns the pathname when no origin is known", () => {
    expect(getMcpEndpointUrl(exportRoute("/docs", ""), "")).toBe("/docs/mcp");
  });
});

describe("isDefaultBranchRoute", () => {
  test("export routes use the explicit flag", () => {
    expect(
      isDefaultBranchRoute({
        requestMode: "export",
        ref: null,
        isDefaultBranch: false,
      }),
    ).toBe(false);
    expect(
      isDefaultBranchRoute({
        requestMode: "export",
        ref: null,
        isDefaultBranch: true,
      }),
    ).toBe(true);
  });

  test("hosted behaviour is unchanged", () => {
    expect(isDefaultBranchRoute({ requestMode: "preview", ref: null })).toBe(
      false,
    );
    expect(isDefaultBranchRoute({ requestMode: "canonical", ref: null })).toBe(
      true,
    );
    expect(isDefaultBranchRoute({ requestMode: "canonical", ref: "v2" })).toBe(
      false,
    );
  });
});

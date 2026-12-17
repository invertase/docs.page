import { describe, expect, test } from "bun:test";
import { resolveInternalDocHref } from "./docs-nav";
import {
  buildPublicPathname,
  buildRawDocPathname,
  extractDocPathFromPathname,
  getDocsRepoScopedPath,
  getLlmsFullTxtPathname,
  getLlmsTxtPathname,
  getMcpEndpointPathname,
  getMcpEndpointUrl,
  getSearchIndexPathname,
  getSitemapPathname,
} from "./docs-paths";
import type { DocsRequestMode, ResolvedDocsRoute } from "./docs-routing";

/**
 * Locks the output of every path helper for each hosted request mode, so that
 * adding new modes or options cannot change hosted URLs.
 */
const modes: DocsRequestMode[] = [
  "canonical",
  "vanity",
  "custom-domain",
  "preview",
];
const refs: Array<string | null> = [null, "v2", "feat/x"];
const docPaths = ["", "guide", "a/b"];

function route(
  requestMode: DocsRequestMode,
  ref: string | null,
  docPath: string,
): ResolvedDocsRoute {
  const publicPathname = buildPublicPathname({
    requestMode,
    owner: "acme",
    repository: "widgets",
    ref,
    docPath,
  });
  return {
    owner: "acme",
    repository: "widgets",
    ref,
    docPath,
    requestMode,
    vanity: requestMode === "vanity",
    customDomain: requestMode === "custom-domain",
    canonicalPathname: publicPathname,
    publicPathname,
    canonicalUrl: null,
  };
}

describe("docs path helpers per hosted mode (locked)", () => {
  for (const mode of modes) {
    for (const ref of refs) {
      test(`${mode} ref=${ref}`, () => {
        const results = docPaths.map((docPath) => {
          const r = route(mode, ref, docPath);
          return {
            docPath,
            publicPathname: r.publicPathname,
            raw: buildRawDocPathname(r.publicPathname),
            extracted: extractDocPathFromPathname(r.publicPathname, r),
            extractedTrailing: extractDocPathFromPathname(
              `${r.publicPathname}/`,
              r,
            ),
            scoped: getDocsRepoScopedPath(r),
            search: getSearchIndexPathname(r),
            mcp: getMcpEndpointPathname(r),
            mcpUrl: getMcpEndpointUrl(r, "https://docs.page"),
            sitemap: getSitemapPathname(r),
            llms: getLlmsTxtPathname(r),
            llmsFull: getLlmsFullTxtPathname(r),
            hrefRelative: resolveInternalDocHref(r, "other"),
            hrefAbsolute: resolveInternalDocHref(r, "/x/y"),
            hrefRoot: resolveInternalDocHref(r, "/"),
            hrefHash: resolveInternalDocHref(r, "#h"),
            hrefExternal: resolveInternalDocHref(r, "https://example.com"),
          };
        });
        expect(results).toMatchSnapshot();
      });
    }
  }
});

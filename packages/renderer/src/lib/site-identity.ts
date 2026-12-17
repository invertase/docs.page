import type { ResolvedDocsRoute } from "./docs-routing";
import type { DocsBundlePayload } from "./types";

export type SiteIdentity = {
  /** Human readable site name. */
  displayName: string;
  /**
   * Stable key for per-site browser storage (cookies, localStorage). Only used
   * for exports; hosted call sites keep their existing owner/repo keys.
   */
  key: string;
};

function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getSiteIdentity(
  route: Pick<ResolvedDocsRoute, "owner" | "repository" | "basePath">,
  bundle: Pick<DocsBundlePayload, "config">,
): SiteIdentity {
  const name = bundle.config.name?.trim();
  const repoName =
    route.owner && route.repository
      ? `${route.owner}/${route.repository}`
      : undefined;

  return {
    displayName: name || repoName || "Documentation",
    key: `export:${route.basePath || "/"}:${slug(name ?? "") || "site"}`,
  };
}

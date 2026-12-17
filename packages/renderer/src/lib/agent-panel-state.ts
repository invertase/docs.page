import { getDocsRepoScopedPath } from "./docs-paths";
import type { ResolvedDocsRoute } from "./docs-routing";

const AGENT_PANEL_COOKIE_PREFIX = "dpa_open";

export function getAgentPanelCookieName(owner: string, repository: string) {
  return `${AGENT_PANEL_COOKIE_PREFIX}_${toCookiePart(owner)}_${toCookiePart(repository)}`;
}

/** Cookie name for exports, keyed by site identity instead of a repository. */
export function getAgentPanelCookieNameForKey(key: string) {
  return `${AGENT_PANEL_COOKIE_PREFIX}_${toCookiePart(key)}`;
}

export function getAgentPanelCookiePath(
  route: Pick<
    ResolvedDocsRoute,
    "requestMode" | "owner" | "repository" | "ref"
  >,
) {
  return getDocsRepoScopedPath(route);
}

function toCookiePart(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "_");
}

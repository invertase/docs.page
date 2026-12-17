import { buildPublicPathname, formatRefPathSegment } from "./docs-paths";

export type DocsRequestMode =
  | "canonical"
  | "vanity"
  | "custom-domain"
  | "preview"
  /** A self-hosted export (`docs export`), optionally under a base path. */
  | "export";
const RAW_DOC_SUFFIX_REGEX = /\.(md|mdx)$/i;
const ROOT_RAW_DOC_FALLBACK = "index.md";

export type ResolvedDocsRoute = {
  owner: string;
  repository: string;
  ref: string | null;
  docPath: string;
  requestMode: DocsRequestMode;
  vanity: boolean;
  customDomain: boolean;
  canonicalPathname: string;
  publicPathname: string;
  canonicalUrl: string | null;
  /** Export only: URL prefix for subpath hosting ("" or "/subpath"). */
  basePath?: string;
  /**
   * Export only: whether the export was built from the default branch. Export
   * routes never carry a `ref`, so this replaces the `!ref` check.
   */
  isDefaultBranch?: boolean;
};

const RESERVED_VANITY_SUBDOMAINS = new Set(["docs", "www", "staging"]);

export function parseRepositorySegment(repoSegment: string) {
  const [repository, ...refParts] = repoSegment.split("~");
  const ref = refParts.length > 0 ? refParts.join("~") || null : null;

  return {
    repository,
    ref,
  };
}

export function getDocsRequestMode(headers: Headers): DocsRequestMode {
  if (headers.get("x-docs-page-custom-domain")) {
    return "custom-domain";
  }

  if (headers.get("x-docs-page-vanity-domain")) {
    return "vanity";
  }

  return "canonical";
}

export function isRawDocRequestPath(pathname: string) {
  return RAW_DOC_SUFFIX_REGEX.test(pathname);
}

/** Per-repo docs sitemap at `/{owner}/{repo}/sitemap.xml` (or vanity / custom-domain equivalents). */
export function isDocsSitemapPath(pathname: string) {
  return isDocsRepoFilePath(pathname, "sitemap.xml");
}

/** Per-repo robots.txt at `/{owner}/{repo}/robots.txt` (or vanity / custom-domain equivalents). */
export function isDocsRobotsPath(pathname: string) {
  return isDocsRepoFilePath(pathname, "robots.txt");
}

/** Per-repo LLM-oriented doc index at `/{owner}/{repo}/llms.txt` (or vanity / custom-domain equivalents). */
export function isDocsLlmsTxtPath(pathname: string) {
  return isDocsRepoFilePath(pathname, "llms.txt");
}

/** Per-repo full LLM-oriented doc index at `/{owner}/{repo}/llms-full.txt` (or vanity / custom-domain equivalents). */
export function isDocsLlmsFullTxtPath(pathname: string) {
  return isDocsRepoFilePath(pathname, "llms-full.txt");
}

export function isDocsRepoFilePath(pathname: string, filename: string) {
  return pathname === `/${filename}` || pathname.endsWith(`/${filename}`);
}

export function stripRawDocRequestSuffix(path: string) {
  return path.replace(RAW_DOC_SUFFIX_REGEX, "");
}

function normalizeRawDocsParams(args: {
  repoSegment: string;
  path?: string[];
}) {
  const { repoSegment, path } = args;

  if (path && path.length > 0) {
    return {
      repoSegment,
      path,
    };
  }

  const parsed = parseRepositorySegment(repoSegment);

  if (parsed.ref && isRawDocRequestPath(parsed.ref)) {
    return {
      repoSegment: `${parsed.repository}~${stripRawDocRequestSuffix(parsed.ref)}`,
      path: [ROOT_RAW_DOC_FALLBACK],
    };
  }

  if (isRawDocRequestPath(parsed.repository)) {
    return {
      repoSegment: stripRawDocRequestSuffix(parsed.repository),
      path: [ROOT_RAW_DOC_FALLBACK],
    };
  }

  return {
    repoSegment,
    path,
  };
}

export function resolveDocsRoute(args: {
  owner: string;
  repoSegment: string;
  path?: string[];
  headers: Headers;
}): ResolvedDocsRoute {
  const { owner, repoSegment, path, headers } = args;
  const { repository, ref } = parseRepositorySegment(repoSegment);
  const docPath = path?.join("/") ?? "";
  const requestMode = getDocsRequestMode(headers);
  const vanity = requestMode === "vanity";
  const customDomain = requestMode === "custom-domain";
  const refSegment = formatRefPathSegment(ref);
  const docSegment = docPath ? `/${docPath}` : "";

  return {
    owner,
    repository,
    ref,
    docPath,
    requestMode,
    vanity,
    customDomain,
    canonicalPathname: `/${owner}/${repository}${refSegment}${docSegment}`,
    publicPathname: buildPublicPathname({
      requestMode,
      owner,
      repository,
      ref,
      docPath,
    }),
    canonicalUrl: null,
  };
}

export function resolveRawDocsRoute(args: {
  owner: string;
  repoSegment: string;
  path?: string[];
  headers: Headers;
}) {
  const normalized = normalizeRawDocsParams({
    repoSegment: args.repoSegment,
    path: args.path,
  });

  return resolveDocsRoute({
    owner: args.owner,
    repoSegment: normalized.repoSegment,
    path: normalized.path,
    headers: args.headers,
  });
}

export function getVanityOwnerFromHost(hostname: string): string | null {
  if (!hostname.endsWith(".docs.page")) {
    return null;
  }

  const subdomain = hostname.slice(0, -".docs.page".length);

  if (
    !subdomain ||
    subdomain.includes(".") ||
    RESERVED_VANITY_SUBDOMAINS.has(subdomain)
  ) {
    return null;
  }

  return subdomain;
}

/** Matches `resolveGitHubSource` commit detection: pinned to an immutable tree. */
export function isPinnedCommitRef(ref: string | null | undefined): boolean {
  return typeof ref === "string" && /^[a-fA-F0-9]{40}$/.test(ref);
}

/**
 * True when the request is serving the repository's default branch, i.e. no
 * `~ref` segment was given (branch, tag, PR or commit) and this is not a local
 * CLI preview.
 *
 * Mirrors how the agent features are gated (`isAgentEnabledForRepository`
 * bails out as soon as a `ref` is present): anything a repository owner is
 * trusted to assert about the site must not be assertable from an arbitrary
 * ref, because anyone can open a pull request and preview their own branch.
 */
export function isDefaultBranchRoute(
  route: Pick<ResolvedDocsRoute, "ref" | "requestMode" | "isDefaultBranch">,
): boolean {
  return (
    route.isDefaultBranch ?? (route.requestMode !== "preview" && !route.ref)
  );
}

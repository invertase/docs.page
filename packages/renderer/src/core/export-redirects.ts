import { ensureLeadingSlash } from "../lib/docs-links";
import { normalizeDocPath } from "../lib/docs-paths";

/*
 * Redirect handling for exports. Redirect keys and targets come from the
 * exported repository (`docs.json` and page frontmatter), which may be
 * untrusted (e.g. a fork's pull request), so both are validated before they
 * reach file paths, HTML, scripts or `Location` headers.
 */

/** True when the value contains whitespace or ASCII control characters. */
function hasWhitespaceOrControl(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x20 || code === 0x7f || /\s/.test(char)) {
      return true;
    }
  }
  return false;
}

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** Strip leading/trailing slashes so `/foo`, `foo` and `foo/` compare equal. */
export function normalizeRedirectKey(value: string): string {
  return value.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

/**
 * Validate a config redirect key as a doc path. Returns the normalized key, or
 * null when it could escape the output directory or isn't a doc path.
 */
export function safeRedirectKey(key: string): string | null {
  const normalized = normalizeRedirectKey(key);
  if (!normalized) {
    return null;
  }
  try {
    return normalizeDocPath(normalized);
  } catch {
    return null;
  }
}

/**
 * Resolve a redirect target for an export. External targets must be http(s);
 * relative targets resolve against `basePath` and must stay on the same origin.
 * Returns null when the target is unsafe or empty.
 */
export function resolveExportRedirectTarget(
  target: string,
  basePath: string,
): string | null {
  const trimmed = target.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith("//")) {
    return null;
  }

  if (URL_SCHEME.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return null;
      }
      if (hasWhitespaceOrControl(trimmed)) {
        return null;
      }
      return url.toString();
    } catch {
      return null;
    }
  }

  // Browsers treat `/\evil.com` as `//evil.com`, so a backslash in a relative
  // target is an open redirect.
  if (hasWhitespaceOrControl(trimmed) || trimmed.includes("\\")) {
    return null;
  }

  const result = `${basePath}${ensureLeadingSlash(trimmed)}`;
  if (result.startsWith("//")) {
    return null;
  }

  try {
    if (new URL(result, "http://x").origin !== "http://x") {
      return null;
    }
  } catch {
    return null;
  }

  return result;
}

/** The trimmed frontmatter `redirect`, or null. */
export function getFrontmatterRedirect(
  frontmatter: Record<string, unknown>,
): string | null {
  const value =
    typeof frontmatter.redirect === "string" ? frontmatter.redirect.trim() : "";
  return value || null;
}

/**
 * Find the config redirect for a doc path, using the same key matching as
 * hosted docs.page (first match, slashes ignored). Unsafe keys never match.
 * Returns the raw target (resolve it with `resolveExportRedirectTarget`).
 */
export function matchConfigRedirect(
  docPath: string,
  redirects: Record<string, string> | undefined,
): string | null {
  if (!redirects) {
    return null;
  }

  const incomingKey = normalizeRedirectKey(docPath);

  for (const [key, target] of Object.entries(redirects)) {
    if (typeof target !== "string") {
      continue;
    }
    if (safeRedirectKey(key) === null) {
      continue;
    }
    if (normalizeRedirectKey(key) !== incomingKey) {
      continue;
    }
    const redirectTo = target.trim();
    return redirectTo || null;
  }

  return null;
}

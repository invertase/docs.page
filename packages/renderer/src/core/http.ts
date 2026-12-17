import { Accept } from "@mjackson/headers";

/**
 * Content negotiation for LLM/crawler clients: prefer raw markdown when
 * `text/markdown` is at least as preferred as HTML in the Accept header.
 * Uses `Accept#getWeight` for spec-correct quality and wildcard matching (RFC 7231).
 */
export function acceptPrefersMarkdown(accept: string | undefined): boolean {
  if (!accept?.trim()) {
    return false;
  }

  const header = new Accept(accept);
  const markdown = Math.max(
    header.getWeight("text/markdown"),
    header.getWeight("text/x-markdown"),
  );

  if (markdown === 0) {
    return false;
  }

  const html = Math.max(
    header.getWeight("text/html"),
    header.getWeight("application/xhtml+xml"),
  );

  return markdown >= html;
}

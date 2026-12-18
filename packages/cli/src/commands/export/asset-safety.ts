/*
 * Repository files are published on the site's own origin. Most static hosts
 * can't send the sandboxing headers in `_headers`, so files that a browser
 * would execute when opened directly are not published.
 */

/** Never published: browsers run scripts in these when opened directly. */
const BLOCKED_EXTENSIONS =
  /\.(?:html?|xhtml?|xht|xml|xsl|xslt|svgz|mht|mhtml|shtml)$/i;

const SVG_EXTENSION = /\.svg$/i;

function decodeEntities(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);?/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&colon;/gi, ":")
    .replace(/&tab;|&newline;/gi, "");
}

/** Markers of active content in an SVG (after entity decoding). */
const ACTIVE_SVG_CONTENT = [
  /<[\w.-]*:?script\b/i,
  /<[\w.-]*:?foreignObject\b/i,
  /<[\w.-]*:?(?:iframe|embed|object|handler|listener)\b/i,
  /\son[a-z]+\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*(?:text\/html|application\/(?:xhtml|xml)|image\/svg)/i,
  /<\?xml-stylesheet/i,
  /<!ENTITY/i,
  /<[\w.-]*:?(?:set|animate)\b[^>]*attributeName\s*=\s*["']?(?:xlink:)?href/i,
];

/** Whether an SVG could run script when opened directly. */
export function svgHasActiveContent(source: string): boolean {
  const decoded = decodeEntities(source.replace(/\s+/g, " "));
  return ACTIVE_SVG_CONTENT.some((pattern) => pattern.test(decoded));
}

/**
 * Decide whether a `docs/` file is published. Returns a reason when it isn't.
 */
export function checkAsset(
  relativePath: string,
  read: () => string,
): { ok: true } | { ok: false; reason: string } {
  if (BLOCKED_EXTENSIONS.test(relativePath)) {
    return {
      ok: false,
      reason: "HTML and XML files are not published with exports",
    };
  }
  if (SVG_EXTENSION.test(relativePath) && svgHasActiveContent(read())) {
    return {
      ok: false,
      reason: "the SVG contains scripts, event handlers or embedded documents",
    };
  }
  return { ok: true };
}

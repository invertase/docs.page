import sax from "sax";

/*
 * Repository files are published on the site's own origin. Most static hosts
 * can't send the sandboxing headers in `_headers`, so only file types that a
 * browser never executes are published. SVG is the one scriptable type
 * allowed, after a structural check.
 */

/** File types that are inert when opened directly in a browser. */
const ALLOWED_EXTENSIONS = new Set([
  // Images (SVG is checked separately)
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "avif",
  "apng",
  "ico",
  "bmp",
  "tif",
  "tiff",
  "svg",
  // Fonts
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  // Audio and video
  "mp4",
  "webm",
  "ogg",
  "ogv",
  "oga",
  "mov",
  "m4v",
  "mp3",
  "m4a",
  "wav",
  "flac",
  "aac",
  "vtt",
  // Documents and data
  "pdf",
  "txt",
  "csv",
  "json",
  "yaml",
  "yml",
  // Archives
  "zip",
  "gz",
  "tgz",
  "tar",
  "7z",
]);

/** Elements that run script or load other documents. */
const ACTIVE_ELEMENTS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "frame",
  "frameset",
  "embed",
  "object",
  "applet",
  "handler",
  "listener",
  "meta",
  "base",
  "form",
  "portal",
]);

/** Animation elements that can rewrite a link's target. */
const ANIMATION_ELEMENTS = new Set(["set", "animate", "animatemotion"]);

/** Raster data URLs are fine; any other data: URL could be a document. */
const SAFE_DATA_URL = /^data:image\/(?:png|jpe?g|gif|webp|avif|bmp)[;,]/;

/** Remove whitespace and control characters, which browsers ignore in URLs. */
function normalizeUrl(value: string) {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0x20 && code !== 0x7f) out += char;
  }
  return out.toLowerCase();
}

function isDangerousUrl(value: string) {
  const url = normalizeUrl(value);
  if (/(?:^|[^a-z])(?:javascript|vbscript|livescript):/.test(url)) {
    return true;
  }
  return url.includes("data:") && !SAFE_DATA_URL.test(url);
}

/**
 * Internal entities declared in the DOCTYPE. Browsers expand them, so their
 * values are checked and passed to the parser for expansion. Returns null if
 * an entity could inject markup or reference an external resource.
 */
function readEntities(source: string): Record<string, string> | null {
  const entities: Record<string, string> = {};
  const doctype = source.match(/<!DOCTYPE[^[>]*\[([\s\S]*?)\]\s*>/i)?.[1];
  if (!doctype) {
    return /<!ENTITY/i.test(source) ? null : entities;
  }
  const declaration = /<!ENTITY\s+(%\s+)?([^\s]+)\s+([^>]*)>/gi;
  for (const match of doctype.matchAll(declaration)) {
    const [, parameter, name, rest] = match;
    const value = rest?.match(/^\s*(["'])([\s\S]*?)\1\s*$/)?.[2];
    // Parameter entities, SYSTEM/PUBLIC entities and markup in values are refused.
    if (parameter || value === undefined || /[<&]/.test(value)) {
      return null;
    }
    entities[name as string] = value;
  }
  return entities;
}

function hasDisallowedCharacters(source: string) {
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    if (
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      code === 0x7f ||
      code === 0xfffd ||
      code === 0xfeff
    ) {
      return true;
    }
  }
  return false;
}

function escapeText(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttribute(value: string) {
  return escapeText(value).replace(/"/g, "&quot;");
}

/**
 * Check an SVG and rebuild it from what the parser read. Returns the rebuilt
 * SVG, or null if it could run script when opened directly in a browser.
 *
 * Publishing the rebuilt file (not the original bytes) means the browser sees
 * exactly what was checked: the DOCTYPE (and with it attribute defaults,
 * notations and entity declarations), comments and processing instructions
 * are dropped, entities are expanded, and the output is plain UTF-8.
 */
export function sanitizeSvg(input: string): string | null {
  // Only accept plain UTF-8: a browser decodes the original with whatever
  // encoding it declares (ISO-2022-JP escapes can hide markup from the
  // parser), invalid bytes decode to U+FFFD, and control characters
  // other than tab and line breaks have no place in an SVG.
  const source = input.replace(/^\uFEFF/, "");
  if (hasDisallowedCharacters(source)) {
    return null;
  }
  const declaration =
    /^\s*<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']*)["']/i.exec(source);
  if (
    declaration &&
    !/^(?:utf-?8|us-ascii|ascii)$/i.test(declaration[1] ?? "")
  ) {
    return null;
  }

  const entities = readEntities(source);
  if (entities === null) {
    return null;
  }

  const parser = sax.parser(true, { xmlns: true, position: false });
  Object.assign(parser.ENTITIES, entities);
  let active = false;
  let failed = false;
  let sawRoot = false;
  const out: string[] = [];
  const selfClosing: boolean[] = [];

  parser.onerror = () => {
    failed = true;
    parser.resume();
  };
  parser.onprocessinginstruction = (instruction) => {
    // xml-stylesheet can apply XSLT, which can generate script.
    if (instruction.name.toLowerCase() !== "xml") active = true;
  };
  parser.onopentag = (node) => {
    const tag = node as sax.QualifiedTag;
    const name = tag.local.toLowerCase();
    if (!sawRoot && name !== "svg") {
      active = true;
    }
    sawRoot = true;
    if (ACTIVE_ELEMENTS.has(name)) {
      active = true;
    }
    let attributes = "";
    for (const attribute of Object.values(tag.attributes)) {
      const attributeName = attribute.local.toLowerCase();
      if (attributeName.startsWith("on")) {
        active = true;
      }
      if (isDangerousUrl(attribute.value)) {
        active = true;
      }
      if (
        ANIMATION_ELEMENTS.has(name) &&
        attributeName === "attributename" &&
        /(?:^|:)href$/i.test(attribute.value.trim())
      ) {
        active = true;
      }
      attributes += ` ${attribute.name}="${escapeAttribute(attribute.value)}"`;
    }
    selfClosing.push(tag.isSelfClosing);
    out.push(`<${tag.name}${attributes}${tag.isSelfClosing ? "/>" : ">"}`);
  };
  parser.onclosetag = (name) => {
    // Self-closing tags were already written as such.
    if (!selfClosing.pop()) {
      out.push(`</${name}>`);
    }
  };
  parser.ontext = (text) => {
    if (sawRoot) out.push(escapeText(text));
  };
  parser.oncdata = (text) => {
    out.push(escapeText(text));
  };

  try {
    parser.write(source).close();
  } catch {
    failed = true;
  }

  if (active || failed || !sawRoot) {
    return null;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${out.join("")}\n`;
}

/** Whether an SVG could run script when opened directly in a browser. */
export function svgHasActiveContent(source: string): boolean {
  return sanitizeSvg(source) === null;
}

/**
 * Decide whether a `docs/` file is published. Returns a reason when it isn't.
 */
export function checkAsset(
  relativePath: string,
  read: () => string,
): { ok: true } | { ok: false; reason: string } {
  const extension = relativePath.split(".").pop()?.toLowerCase() ?? "";
  if (!relativePath.includes(".") || !ALLOWED_EXTENSIONS.has(extension)) {
    return {
      ok: false,
      reason: `.${extension || "(none)"} files are not published with exports (only images, fonts, media, PDFs, text and data files are)`,
    };
  }
  if (extension === "svg" && svgHasActiveContent(read())) {
    return {
      ok: false,
      reason:
        "the SVG contains scripts, event handlers, script links or embedded documents",
    };
  }
  return { ok: true };
}

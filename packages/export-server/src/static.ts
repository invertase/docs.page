import { createReadStream, promises as fs } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".pdf": "application/pdf",
  ".zip": "application/zip",
};

/** Headers for repository-supplied files under `_assets/docs/`. */
export const USER_ASSET_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'",
};

const HASHED_ASSET =
  /^_assets\/(?:chunks\/|media\/|client-[\w-]+\.js$|search\.worker-[\w-]+\.js$|styles-[\w-]+\.css$)/;

export function contentTypeFor(file: string) {
  return (
    CONTENT_TYPES[path.extname(file).toLowerCase()] ??
    "application/octet-stream"
  );
}

export function cacheControlFor(relativePath: string) {
  if (HASHED_ASSET.test(relativePath)) {
    return "public, max-age=31536000, immutable";
  }
  if (/^_assets\/(?:fa|webfonts)\//.test(relativePath)) {
    return "public, max-age=86400";
  }
  return "no-cache";
}

/**
 * Turn a URL pathname (already stripped of the base path) into a safe path
 * relative to the public directory, or null if it is unsafe.
 */
export function safeRelativePath(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) {
    return null;
  }
  const segments = decoded.split("/").filter(Boolean);
  if (segments.some((segment) => segment === ".." || segment === ".")) {
    return null;
  }
  return segments.join("/");
}

async function isFile(file: string) {
  try {
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Resolve a request path to a file in `publicDir` (clean URLs supported). */
export async function resolvePublicFile(
  publicDir: string,
  pathname: string,
): Promise<{ file: string; relative: string } | null> {
  const relative = safeRelativePath(pathname);
  if (relative === null) {
    return null;
  }
  const root = path.resolve(publicDir);
  const candidates = relative
    ? [relative, `${relative}/index.html`]
    : ["index.html"];

  for (const candidate of candidates) {
    const file = path.resolve(root, candidate);
    if (!file.startsWith(root + path.sep)) {
      continue;
    }
    if (await isFile(file)) {
      return { file, relative: candidate };
    }
  }
  return null;
}

/** Stream a file with content type, caching and security headers. */
export async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
  relative: string,
  options: { status?: number; headers?: Record<string, string> } = {},
) {
  const stat = await fs.stat(file);
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers: Record<string, string> = {
    "Content-Type": contentTypeFor(file),
    "Cache-Control": cacheControlFor(relative),
    ETag: etag,
    "Last-Modified": stat.mtime.toUTCString(),
    ...options.headers,
  };
  if (relative.startsWith("_assets/docs/")) {
    Object.assign(headers, USER_ASSET_HEADERS);
  }

  const status = options.status ?? 200;
  if (status === 200 && req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }

  headers["Content-Length"] = String(stat.size);
  res.writeHead(status, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(file).pipe(res);
}

/**
 * Strip `basePath` from a pathname. Returns null when the request is outside
 * the base path.
 */
export function stripBasePath(
  pathname: string,
  basePath: string,
): string | null {
  if (!basePath) {
    return pathname || "/";
  }
  if (pathname === basePath) {
    return "/";
  }
  if (pathname.startsWith(`${basePath}/`)) {
    return pathname.slice(basePath.length);
  }
  return null;
}

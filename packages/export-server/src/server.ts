#!/usr/bin/env node
/**
 * HTTP server for `docs export --mode server` output. Runs on Node 20+ (and
 * Bun). Usage: docs-export-server [dir]   (default: current directory)
 */
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
// Import individual modules (not the core index) so config parsing and its
// dependencies stay out of the server bundle.
import { resolveExportRedirectTarget } from "@docs.page/renderer/core/export-redirects";
import { acceptPrefersMarkdown } from "@docs.page/renderer/core/http";
import {
  type AgentRuntime,
  createLimiters,
  handleAgent,
  parseTrustProxy,
  readAgentProvider,
} from "./agent";
import { handleMcp } from "./mcp";
import {
  createSessionCookies,
  createSessionSecret,
  isSecureRequest,
} from "./session";
import { loadSite, type Site } from "./site";
import {
  resolvePublicFile,
  safeRelativePath,
  sendFile,
  stripBasePath,
} from "./static";

const MAX_BODY_BYTES = 1024 * 1024;

function log(message: string) {
  console.log(`[docs-export-server] ${message}`);
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function toWebRequest(req: IncomingMessage, url: URL): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      headers.append(key, item);
    }
  }
  return new Request(url, { method: req.method, headers });
}

async function sendWebResponse(res: ServerResponse, response: Response) {
  const headers: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => {
    if (key === "set-cookie") return;
    headers[key] = value;
  });
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length > 0) headers["set-cookie"] = cookies;
  res.writeHead(response.status, headers);
  if (!response.body) {
    res.end();
    return;
  }
  Readable.fromWeb(response.body as never).pipe(res);
}

function redirect(res: ServerResponse, location: string) {
  // Targets were validated at build time; check again before using them.
  res.writeHead(302, {
    Location: location,
    "Cache-Control": "no-cache",
    Vary: "Accept",
  });
  res.end();
}

function json(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers = {},
) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(body));
}

function docPathOf(pathname: string) {
  const relative = safeRelativePath(pathname);
  return relative === null
    ? null
    : relative.replace(/\/index\.html$|\.html$/, "");
}

export function createHandler(site: Site, agent: AgentRuntime | null) {
  const { basePath } = site.manifest;
  const mcpEnabled = site.manifest.config.mcp?.enabled !== false;

  return async (req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = stripBasePath(url.pathname, basePath);

    if (pathname === null) {
      if (url.pathname === "/" && basePath) {
        redirect(res, `${basePath}/`);
        return;
      }
      res.writeHead(404).end("Not found");
      return;
    }

    // 1. Health.
    if (pathname === "/health") {
      json(res, 200, { ok: true });
      return;
    }

    // 2. MCP.
    if (pathname === "/mcp" && mcpEnabled) {
      const response = await handleMcp(
        site,
        method,
        () => toWebRequest(req, url),
        () => readBody(req),
      );
      await sendWebResponse(res, response);
      return;
    }

    // 3. Ask AI runtime + endpoint.
    if (pathname === "/api/runtime") {
      if (!agent) {
        json(res, 200, { hasAgent: false });
        return;
      }
      const cookies = await createSessionCookies(
        agent.session,
        isSecureRequest(req, agent.trustedProxies),
      );
      json(res, 200, { hasAgent: true }, { "Set-Cookie": cookies });
      return;
    }

    if (pathname === "/api/agent") {
      if (!agent) {
        json(res, 404, { error: "Ask AI is not configured." });
        return;
      }
      if (method !== "POST") {
        json(res, 405, { error: "Method not allowed." });
        return;
      }
      const response = await handleAgent(site, agent, req, () => readBody(req));
      await sendWebResponse(res, response);
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }

    const docPath = docPathOf(pathname);

    // 4. Frontmatter redirects (take precedence over the page).
    if (docPath !== null && docPath in site.manifest.frontmatterRedirects) {
      const target = resolveExportRedirectTarget(
        site.manifest.frontmatterRedirects[docPath] ?? "",
        "",
      );
      if (target) {
        redirect(res, target);
        return;
      }
    }

    // 5. Markdown for clients that prefer it.
    const accept = req.headers.accept;
    const match = await resolvePublicFile(site.publicDir, pathname);
    const isPage = match?.relative.endsWith(".html") ?? false;
    if (isPage && match && acceptPrefersMarkdown(accept)) {
      const markdown =
        match.relative === "index.html"
          ? "index.md"
          : match.relative.replace(/\/index\.html$/, ".md");
      const markdownFile = await resolvePublicFile(site.publicDir, markdown);
      if (markdownFile) {
        await sendFile(req, res, markdownFile.file, markdownFile.relative, {
          headers: { Vary: "Accept" },
        });
        return;
      }
    }

    // 6. Static files.
    if (match) {
      await sendFile(
        req,
        res,
        match.file,
        match.relative,
        isPage ? { headers: { Vary: "Accept" } } : {},
      );
      return;
    }

    // 7. Config redirects only apply when nothing else matched.
    if (docPath !== null && docPath in site.manifest.configRedirects) {
      const target = resolveExportRedirectTarget(
        site.manifest.configRedirects[docPath] ?? "",
        "",
      );
      if (target) {
        redirect(res, target);
        return;
      }
    }

    // 8. Not found.
    const notFound = path.join(site.publicDir, "404.html");
    if (fs.existsSync(notFound)) {
      await sendFile(req, res, notFound, "404.html", {
        status: 404,
        headers: { Vary: "Accept" },
      });
      return;
    }
    res.writeHead(404).end("Not found");
  };
}

/**
 * Connect to Redis for shared rate limits. Redis is optional: if it can't be
 * reached at startup the server uses in-memory limits instead of waiting.
 */
export async function connectRedis(url: string) {
  const { createClient } = await import("redis");
  let lastError = "";
  let wasReady = false;
  const client = createClient({
    url,
    socket: {
      connectTimeout: 5_000,
      // At startup, give up after a few attempts rather than block. Once
      // connected, keep reconnecting through outages (rate limits fall back to
      // memory in the meantime).
      reconnectStrategy: (retries: number) =>
        !wasReady && retries >= 5
          ? new Error("Redis unreachable")
          : Math.min(250 * 2 ** retries, 5_000),
    },
  });
  client.on("ready", () => {
    wasReady = true;
    if (lastError) {
      log("Redis connection restored.");
      lastError = "";
    }
  });
  client.on("error", (error: Error) => {
    if (error.message !== lastError) {
      lastError = error.message;
      log(`Redis error: ${error.message}`);
    }
  });

  try {
    await client.connect();
    return client;
  } catch (error) {
    log(
      `Redis unavailable (${(error as Error).message}); using in-memory rate limits.`,
    );
    await client.disconnect().catch(() => {});
    return null;
  }
}

export async function start(root: string, port: number) {
  const site = loadSite(path.resolve(root), log);
  const provider = readAgentProvider(process.env);
  const trustedProxies = parseTrustProxy(process.env.TRUST_PROXY);
  let agent: AgentRuntime | null = null;

  if (provider) {
    const redis = process.env.REDIS_URL?.trim()
      ? await connectRedis(process.env.REDIS_URL.trim())
      : null;
    agent = {
      ...provider,
      ...createLimiters(site, redis),
      trustedProxies,
      session: {
        secret: createSessionSecret(process.env, log),
        basePath: site.manifest.basePath,
        site: site.manifest.siteName,
      },
    };
  }

  const handler = createHandler(site, agent);
  const server = http.createServer((req, res) => {
    handler(req, res).catch((error: unknown) => {
      log(`Error handling ${req.url}: ${(error as Error).message}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(port, resolve));
  log(
    `Serving ${site.manifest.siteName} on http://localhost:${port}${site.manifest.basePath || "/"}${agent ? " (Ask AI enabled)" : ""}`,
  );

  const shutdown = () => server.close(() => process.exit(0));
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
}

function isMainModule() {
  try {
    return (
      Boolean(process.argv[1]) &&
      fs.realpathSync(process.argv[1] as string) ===
        fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const root = process.argv[2] ?? ".";
  const port = Number.parseInt(process.env.PORT ?? "3000", 10);
  start(root, port).catch((error: unknown) => {
    console.error(`[docs-export-server] ${(error as Error).message}`);
    process.exit(1);
  });
}

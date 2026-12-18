/**
 * End-to-end test for `docs export` against test/fixtures/export-site.
 * Requires built packages: `bun run build` in packages/cli and
 * packages/export-server. Run with `bun run test:e2e`.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const cliRoot = path.resolve(import.meta.dir, "..");
const fixture = path.join(cliRoot, "test/fixtures/export-site");
const cli = path.join(cliRoot, "dist/cli.js");
const server = path.resolve(cliRoot, "../export-server/dist/server.js");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "docs-export-e2e-"));
let failures = 0;

function check(name: string, condition: boolean, detail?: unknown) {
  if (condition) {
    console.log(`  ok  ${name}`);
  } else {
    failures++;
    console.log(
      `  FAIL ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`,
    );
  }
}

function exportSite(args: string[]) {
  const result = spawnSync("node", [cli, "export", ...args], {
    cwd: fixture,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    console.error(result.stdout, result.stderr);
    throw new Error("export failed");
  }
  return `${result.stdout}${result.stderr}`;
}

const read = (dir: string, file: string) =>
  fs.readFileSync(path.join(dir, file), "utf8");
const exists = (dir: string, file: string) =>
  fs.existsSync(path.join(dir, file));

function allFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? allFiles(full) : [full];
  });
}

// --- Static export --------------------------------------------------------
console.log("static export");
const staticOut = path.join(work, "static");
const output = exportSite([
  "--out",
  staticOut,
  "--base-path",
  "/docs",
  "--site-url",
  "https://example.com",
  "--force",
]);

for (const file of [
  "index.html",
  "index.md",
  "guide/index.html",
  "guide.md",
  "plain/index.html",
  "plain.md",
  "diagram/index.html",
  "404.html",
  "search.json",
  "llms.txt",
  "llms-full.txt",
  "sitemap.xml",
  "robots.txt",
  ".docs-export",
  "_assets/docs/assets/logo.svg",
]) {
  check(`writes ${file}`, exists(staticOut, file));
}

check(
  "does not copy HTML assets",
  !exists(staticOut, "_assets/docs/assets/page.html"),
);
check("warns about the HTML asset", output.includes("page.html"));
check(
  "does not copy XML assets",
  !exists(staticOut, "_assets/docs/assets/feed.xml"),
);
check(
  "does not copy scripted SVGs",
  !exists(staticOut, "_assets/docs/assets/evil.svg"),
);
check(
  "a redirect can't replace a generated file",
  read(staticOut, "search.json").startsWith("{"),
);
check(
  "no _headers/_redirects with a base path",
  !exists(staticOut, "_headers") && !exists(staticOut, "_redirects"),
);
check(
  "writes nothing outside the output dir",
  !fs.existsSync(path.join(work, "escape")),
);

check(
  "config redirect doesn't shadow a page",
  !read(staticOut, "guide/index.html").includes("Redirecting"),
);
check(
  "config redirect stub",
  read(staticOut, "old/index.html").includes('location.replace("/docs/guide")'),
);
check(
  "frontmatter redirect stub",
  read(staticOut, "guide/moved/index.html").includes("/docs/guide"),
);
const home = read(staticOut, "index.html");
check("links use the base path", home.includes('href="/docs/guide"'));
check(
  "assets use the base path",
  home.includes("/docs/_assets/docs/assets/logo.svg"),
);
check(
  "canonical link",
  home.includes('rel="canonical" href="https://example.com/docs"'),
);

const search = JSON.parse(read(staticOut, "search.json"));
check(
  ".md pages are searchable",
  search.documents.some((d: { path: string }) => d.path === "plain"),
);
check(
  "llms.txt links are absolute",
  read(staticOut, "llms.txt").includes("https://example.com/docs/guide"),
);
check(
  "robots links the sitemap",
  read(staticOut, "robots.txt").includes(
    "https://example.com/docs/sitemap.xml",
  ),
);

const leaks = allFiles(staticOut)
  .filter((file) => /\.(html|js|css|json|txt|xml)$/.test(file))
  .filter((file) =>
    /docspage-production\.up\.railway\.app|raw\.githubusercontent\.com|\/_docs\.page\/|use\.docs\.page|api\.docs\.page|invertase\.io/.test(
      fs.readFileSync(file, "utf8"),
    ),
  )
  .map((file) => path.relative(staticOut, file));
check("no references to docs.page hosting", leaks.length === 0, leaks);

// --- Static export at the domain root (host config files) -----------------
console.log("static export without a base path");
const rootOut = path.join(work, "root");
exportSite(["--out", rootOut, "--force"]);
const redirects = read(rootOut, "_redirects");
check(
  "_redirects has the config redirect",
  redirects.includes("/old /guide 302"),
);
check(
  "_redirects keeps external targets",
  redirects.includes("/external https://example.com/docs 302"),
);
check(
  "_redirects skips unsafe entries",
  !/javascript|evil|escape/.test(redirects),
  redirects,
);
check(
  "_headers sandboxes user assets",
  read(rootOut, "_headers").includes("/_assets/docs/*") &&
    read(rootOut, "_headers").includes("sandbox"),
);

check(
  "re-exporting over a previous export works",
  (() => {
    exportSite(["--out", rootOut, "--force"]);
    return exists(rootOut, "index.html");
  })(),
);
check(
  "refuses to replace a directory it didn't create",
  (() => {
    const other = path.join(work, "other");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, "keep.txt"), "mine");
    const result = spawnSync(
      "node",
      [cli, "export", "--out", other, "--force"],
      {
        cwd: fixture,
        encoding: "utf8",
      },
    );
    return result.status !== 0 && exists(other, "keep.txt");
  })(),
);
check(
  "refuses an output directory containing the project",
  spawnSync(
    "node",
    [cli, "export", "--ref", "HEAD", "--out", "..", "--force"],
    {
      cwd: fixture,
      encoding: "utf8",
    },
  ).status !== 0 && fs.existsSync(path.join(fixture, "docs.json")),
);

// --- Server export --------------------------------------------------------
console.log("server export");
const serverOut = path.join(work, "server");
exportSite([
  "--mode",
  "server",
  "--out",
  serverOut,
  "--base-path",
  "/docs",
  "--force",
]);
for (const file of [
  "public/index.html",
  "manifest.json",
  "package.json",
  "Dockerfile",
  ".env.example",
  "source/docs/index.mdx",
  "source/.agents/skills/write-docs/SKILL.md",
]) {
  check(`writes ${file}`, exists(serverOut, file));
}
check(
  "server output keeps no config-redirect stubs",
  !exists(serverOut, "public/old/index.html"),
);
check(
  "source has no binaries",
  !allFiles(path.join(serverOut, "source")).some((file) =>
    /\.(svg|png|html)$/.test(file),
  ),
);

const port = 4600 + Math.floor(Math.random() * 300);
const child: ChildProcess = spawn("node", [server, serverOut], {
  env: {
    ...process.env,
    PORT: String(port),
    AGENT_PROVIDER: "openai",
    AGENT_API_KEY: "dummy",
  },
  stdio: "ignore",
});
const base = `http://localhost:${port}`;

try {
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`${base}/docs/health`);
      break;
    } catch {
      await Bun.sleep(100);
    }
  }

  const get = (p: string, init?: RequestInit) =>
    fetch(`${base}${p}`, { redirect: "manual", ...init });

  check("health", (await get("/docs/health")).status === 200);
  // Like hosted docs.page, `*/*` prefers markdown; browsers send text/html.
  const page = await get("/docs/", {
    headers: { Accept: "text/html,*/*;q=0.8" },
  });
  check(
    "page is HTML",
    page.status === 200 &&
      page.headers.get("content-type")?.includes("text/html") === true,
  );
  check("page varies on Accept", page.headers.get("vary") === "Accept");
  const md = await get("/docs/", { headers: { Accept: "text/markdown" } });
  check(
    "markdown negotiation",
    md.headers.get("content-type")?.startsWith("text/markdown") === true,
  );
  check(
    "root redirects to base path",
    (await get("/")).headers.get("location") === "/docs/",
  );
  check(
    "config redirect",
    (await get("/docs/old")).headers.get("location") === "/docs/guide",
  );
  check(
    "frontmatter redirect",
    (await get("/docs/guide/moved")).headers.get("location") === "/docs/guide",
  );
  check(
    "config redirect doesn't shadow a page",
    (await get("/docs/guide")).status === 200,
  );
  check("unknown page is 404", (await get("/docs/nope")).status === 404);
  check(
    "traversal is rejected",
    (await get("/docs/%2e%2e/manifest.json")).status === 404,
  );
  const svg = await get("/docs/_assets/docs/assets/logo.svg");
  check(
    "user assets are sandboxed",
    svg.headers.get("content-security-policy")?.includes("sandbox") === true &&
      svg.headers.get("x-content-type-options") === "nosniff",
  );

  const descriptor = await get("/docs/mcp");
  check(
    "MCP GET returns the descriptor",
    descriptor.status === 200 &&
      (await descriptor.json()).server.name === "Fixture Site",
  );
  check(
    "MCP DELETE is 405",
    (await get("/docs/mcp", { method: "DELETE" })).status === 405,
  );
  const rpc = (body: unknown) =>
    get("/docs/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(body),
    }).then((r) => r.json());
  const init = await rpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "e2e", version: "1" },
    },
  });
  check(
    "MCP initialize",
    init.result?.serverInfo?.name === "Fixture Site",
    init,
  );
  const tools = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  check("MCP tools/list", tools.result?.tools?.length === 2, tools);
  const page2 = await rpc({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "read_doc_page", arguments: { path: "guide.md" } },
  });
  check(
    "MCP read_doc_page",
    page2.result?.content?.[0]?.text?.includes("# Guide") === true,
    page2,
  );
  const list = await rpc({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: { name: "list_doc_files", arguments: {} },
  });
  check(
    "MCP list_doc_files",
    list.result?.content?.[0]?.text?.includes("plain") === true,
    list,
  );
  const resources = await rpc({
    jsonrpc: "2.0",
    id: 5,
    method: "resources/list",
  });
  check(
    "MCP skills resource",
    JSON.stringify(resources).includes("docs-page://skills/write-docs"),
    resources,
  );

  const runtime = await get("/docs/api/runtime");
  const cookies = runtime.headers.getSetCookie();
  check("runtime reports Ask AI", (await runtime.json()).hasAgent === true);
  check(
    "session cookie path",
    cookies.some(
      (c) =>
        c.startsWith("agent_session=") &&
        c.includes("Path=/docs/api/agent") &&
        c.includes("HttpOnly"),
    ),
  );
  check(
    "csrf cookie path",
    cookies.some(
      (c) => c.startsWith("agent_session_csrf=") && c.includes("Path=/docs"),
    ),
  );
  check(
    "no Secure flag over HTTP",
    cookies.every((c) => !/;\s*Secure/i.test(c)),
  );

  const cookieHeader = cookies.map((c) => c.split(";")[0]).join("; ");
  const csrf =
    cookies
      .find((c) => c.startsWith("agent_session_csrf="))
      ?.split(";")[0]
      ?.split("=")[1] ?? "";
  const ask = (headers: Record<string, string>) =>
    get("/docs/api/agent", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({
        messages: [
          { id: "1", role: "user", parts: [{ type: "text", text: "hi" }] },
        ],
      }),
    });
  check("Ask AI without session is 401", (await ask({})).status === 401);
  check(
    "Ask AI without CSRF header is 403",
    (await ask({ cookie: cookieHeader })).status === 403,
  );
  const first = await ask({ cookie: cookieHeader, "x-agent-session": csrf });
  await first.body?.cancel();
  check("Ask AI accepts a valid session", first.status === 200);
  check(
    "Ask AI rate limits per IP",
    (await ask({ cookie: cookieHeader, "x-agent-session": csrf })).status ===
      429,
  );
} finally {
  child.kill();
  fs.rmSync(work, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("all checks passed");

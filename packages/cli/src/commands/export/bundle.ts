import fs from "node:fs";
import path from "node:path";
import { type DocIrNode, renderDoc } from "@docs.page/mdx-bundler";
import {
  buildPublicPathname,
  type Config,
  defaultConfig,
  parseConfig,
  type ResolvedDocsRoute,
} from "@docs.page/renderer/core";
import type { DocsBundlePayload } from "@docs.page/renderer/lib/types";
import { CliError, getErrorMessage } from "../../lib/errors";
import { checkAsset } from "./asset-safety";
import type { ExportSource } from "./source";

export type ExportMode = "static" | "server";

export type ExportPage = {
  docPath: string;
  /** Path of the chosen source file, relative to `docs/`. */
  relativeFile: string;
  rawMarkdown: string;
  bundle: DocsBundlePayload;
  route: ResolvedDocsRoute;
};

export type ExportBundle = {
  config: Config;
  hasConfigFile: boolean;
  pages: ExportPage[];
  /** Non-markdown files under docs/, relative to docs/. */
  assets: string[];
  hasMermaid: boolean;
  basePath: string;
  siteUrl: string;
  warnings: string[];
};

const MARKDOWN_FILE = /\.(mdx|md)$/i;

/** Files and folders the export writes itself, at the root of the output. */
const RESERVED_FILES = new Set([
  "index.html",
  "index.md",
  "404.html",
  "search.json",
  "llms.txt",
  "llms-full.txt",
  "sitemap.xml",
  "robots.txt",
  "_headers",
  "_redirects",
  ".docs-export",
]);

/** Paths the export server answers itself. */
const SERVER_ROUTES = new Set(["health", "mcp", "api"]);

/**
 * Whether a page or redirect path would collide with a file the export
 * generates (or, in server mode, with a server route).
 */
export function isReservedDocPath(docPath: string, mode: ExportMode): boolean {
  const first = docPath.split("/")[0] ?? "";
  if (first === "_assets" || RESERVED_FILES.has(first)) {
    return true;
  }
  if (RESERVED_FILES.has(`${docPath}.md`) || RESERVED_FILES.has(docPath)) {
    return true;
  }
  return mode === "server" && SERVER_ROUTES.has(first);
}

/** Normalize `--base-path`: "" or "/segment[/segment]" with no trailing slash. */
export function normalizeBasePath(value: string | undefined): string {
  const trimmed = (value ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed) {
    return "";
  }
  if (
    !/^[A-Za-z0-9._~\-/]+$/.test(trimmed) ||
    trimmed.split("/").includes("..")
  ) {
    throw new CliError(`Invalid --base-path "${value}".`);
  }
  return `/${trimmed}`;
}

/** Normalize `--site-url` to an http(s) origin. */
export function normalizeSiteUrl(value: string | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) {
    return "";
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new CliError(`Invalid --site-url "${value}".`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new CliError("--site-url must be an http(s) URL.");
  }
  if (url.pathname.replace(/\/+$/, "") !== "" || url.search || url.hash) {
    throw new CliError(
      "--site-url must be an origin only (e.g. https://docs.example.com). Use --base-path for a subpath.",
    );
  }
  return url.origin;
}

/**
 * Inputs are read from the project directory, which may be an untrusted
 * checkout. Symlinks could point anywhere on the machine, so they're refused.
 */
export function assertNotSymlink(file: string, label: string) {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch {
    return;
  }
  if (stat.isSymbolicLink()) {
    throw new CliError(`${label} is a symbolic link, which isn't supported.`);
  }
}

/** The config file in use (docs.json wins over docs.yaml), if any. */
export function findConfigFile(rootDir: string): string | null {
  for (const name of ["docs.json", "docs.yaml"]) {
    const file = path.join(rootDir, name);
    assertNotSymlink(file, name);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      return name;
    }
  }
  return null;
}

export function loadExportConfig(rootDir: string): {
  config: Config;
  hasConfigFile: boolean;
} {
  const name = findConfigFile(rootDir);
  if (!name) {
    return { config: defaultConfig, hasConfigFile: false };
  }

  const contents = fs.readFileSync(path.join(rootDir, name), "utf8");
  const json = name === "docs.json" ? contents : undefined;
  const yaml = name === "docs.yaml" ? contents : undefined;

  try {
    return { config: parseConfig({ json, yaml }), hasConfigFile: true };
  } catch (error) {
    throw new CliError(`Unable to parse ${name}: ${getErrorMessage(error)}`);
  }
}

type DocsFiles = { markdown: string[]; assets: string[] };

function walkDocs(docsDir: string): DocsFiles {
  const markdown: string[] = [];
  const assets: string[] = [];

  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") {
        continue;
      }
      const full = path.join(dir, entry.name);
      const rel = path.relative(docsDir, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile()) {
        if (MARKDOWN_FILE.test(entry.name)) {
          markdown.push(rel);
        } else {
          assets.push(rel);
        }
      }
    }
  };

  visit(docsDir);
  return { markdown: markdown.sort(), assets: assets.sort() };
}

/** `a/b.mdx` and `a/b/index.mdx` → `a/b`; `index.mdx` → "". */
export function docPathForFile(rel: string): string {
  const withoutExt = rel.replace(MARKDOWN_FILE, "");
  if (withoutExt === "index") {
    return "";
  }
  return withoutExt.endsWith("/index")
    ? withoutExt.slice(0, -"/index".length)
    : withoutExt;
}

/**
 * Pick one source file per doc path, in the same order as hosted docs.page:
 * `path/index.mdx`, `path.mdx`, `path/index.md`, `path.md`.
 */
export function resolvePageFiles(markdownFiles: string[]): {
  pages: Map<string, string>;
  shadowed: Array<{ docPath: string; used: string; ignored: string }>;
} {
  const byDocPath = new Map<string, string[]>();
  for (const rel of markdownFiles) {
    const docPath = docPathForFile(rel);
    const list = byDocPath.get(docPath) ?? [];
    list.push(rel);
    byDocPath.set(docPath, list);
  }

  const pages = new Map<string, string>();
  const shadowed: Array<{ docPath: string; used: string; ignored: string }> =
    [];

  for (const [docPath, candidates] of byDocPath) {
    const base = docPath === "" ? "index" : docPath;
    const order = [
      docPath === "" ? "index.mdx" : `${base}/index.mdx`,
      `${base}.mdx`,
      docPath === "" ? "index.md" : `${base}/index.md`,
      `${base}.md`,
    ];
    const used = order.find((candidate) => candidates.includes(candidate));
    if (!used) {
      continue;
    }
    pages.set(docPath, used);
    for (const other of candidates) {
      if (other !== used) {
        shadowed.push({ docPath, used, ignored: other });
      }
    }
  }

  return { pages, shadowed };
}

function irHasMermaid(node: DocIrNode): boolean {
  if (node.kind === "code") {
    return node.lang?.toLowerCase() === "mermaid";
  }
  if (node.kind === "root" || node.kind === "component") {
    return node.children.some(irHasMermaid);
  }
  return false;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (index < items.length) {
        const current = index++;
        results[current] = await fn(items[current] as T);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

export async function buildExportBundle(
  source: ExportSource,
  options: { basePath: string; siteUrl: string; mode: ExportMode },
): Promise<ExportBundle> {
  const warnings: string[] = [];
  const { config, hasConfigFile } = loadExportConfig(source.rootDir);
  const docsDir = path.join(source.rootDir, "docs");
  const files = walkDocs(docsDir);
  const { pages: pageFiles, shadowed } = resolvePageFiles(files.markdown);

  for (const { docPath, used, ignored } of shadowed) {
    warnings.push(
      `docs/${ignored} is ignored because docs/${used} also maps to /${docPath}.`,
    );
  }

  const assets = files.assets.filter((rel) => {
    const result = checkAsset(rel, () =>
      fs.readFileSync(path.join(docsDir, rel), "utf8"),
    );
    if (!result.ok) {
      warnings.push(`docs/${rel} was not copied: ${result.reason}.`);
      return false;
    }
    return true;
  });

  const owner = source.owner ?? "";
  const repository = source.repository ?? "";
  const ref = source.ref ?? source.sha ?? "HEAD";
  // GitHub's editor needs a branch or tag; HEAD opens the default branch.
  const editRef = source.editRef ?? "HEAD";

  const entries = [...pageFiles.entries()]
    .filter(([docPath, rel]) => {
      if (docPath && isReservedDocPath(docPath, options.mode)) {
        warnings.push(
          `docs/${rel} was skipped: /${docPath} is used by the export itself.`,
        );
        return false;
      }
      return true;
    })
    .sort(([a], [b]) => a.localeCompare(b));

  const pages = await mapWithConcurrency(entries, 8, async ([docPath, rel]) => {
    const rawMarkdown = fs.readFileSync(path.join(docsDir, rel), "utf8");
    let rendered: Awaited<ReturnType<typeof renderDoc>>;
    try {
      rendered = await renderDoc(rawMarkdown, {
        variables: config.variables ?? {},
        headerDepth: config.content?.headerDepth ?? 3,
      });
    } catch (error) {
      throw new CliError(
        `Failed to render docs/${rel}: ${getErrorMessage(error)}`,
      );
    }

    const publicPathname = buildPublicPathname({
      requestMode: "export",
      owner,
      repository,
      ref: null,
      docPath,
      basePath: options.basePath,
    });

    const filePath = [source.repoSubdir, "docs", rel].filter(Boolean).join("/");

    const bundle: DocsBundlePayload = {
      source: {
        type: source.sourceType,
        owner,
        repository,
        ref: source.ref ?? undefined,
      },
      ref,
      baseBranch: editRef,
      path: docPath || "index",
      filePath,
      config,
      ...rendered,
    };

    const route: ResolvedDocsRoute = {
      owner,
      repository,
      ref: null,
      docPath,
      requestMode: "export",
      vanity: false,
      customDomain: false,
      canonicalPathname: publicPathname,
      publicPathname,
      canonicalUrl: options.siteUrl
        ? `${options.siteUrl}${publicPathname}`
        : null,
      basePath: options.basePath,
      isDefaultBranch: source.isDefaultBranch,
    };

    return { docPath, relativeFile: rel, rawMarkdown, bundle, route };
  });

  const hasMermaid = pages.some((page) => irHasMermaid(page.bundle.docIr));

  return {
    config,
    hasConfigFile,
    pages,
    assets,
    hasMermaid,
    basePath: options.basePath,
    siteUrl: options.siteUrl,
    warnings,
  };
}

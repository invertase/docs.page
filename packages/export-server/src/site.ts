import fs from "node:fs";
import path from "node:path";
import type { Config } from "@docs.page/renderer/config/index";
import { normalizeDocPath } from "@docs.page/renderer/lib/docs-paths";
import { stripRawDocRequestSuffix } from "@docs.page/renderer/lib/docs-routing";

/** Written by `docs export --mode server` (see packages/cli build-server.ts). */
export type SiteManifest = {
  version: 1;
  basePath: string;
  siteName: string;
  description: string;
  config: { mcp: Config["mcp"]; agent: Config["agent"] };
  frontmatterRedirects: Record<string, string>;
  configRedirects: Record<string, string>;
  pages: Array<{ path: string; title: string; description: string }>;
};

export type Skill = {
  slug: string;
  name: string;
  uri: string;
  sourcePath: string;
  content: string;
};

/** Agent sandbox file limits. */
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

export type Site = {
  root: string;
  publicDir: string;
  manifest: SiteManifest;
  /** Repository-relative path → contents, for docs/ markdown and config. */
  sources: Map<string, string>;
  skills: Skill[];
  /** Raw source for a doc path, using hosted docs.page's lookup order. */
  readDocPage: (requestedPath: string) => string | null;
  /** Files for the Ask AI sandbox, keyed by absolute sandbox path. */
  agentFiles: Record<string, string>;
};

function readTree(dir: string, base: string, out: Map<string, string>) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      readTree(full, base, out);
    } else if (entry.isFile()) {
      out.set(
        path.relative(base, full).split(path.sep).join("/"),
        fs.readFileSync(full, "utf8"),
      );
    }
  }
}

export function loadSite(root: string, warn: (message: string) => void): Site {
  const manifestPath = path.join(root, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `No manifest.json in ${root}. Run \`docs export --mode server\` first.`,
    );
  }
  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, "utf8"),
  ) as SiteManifest;
  const sourceDir = path.join(root, "source");
  const sources = new Map<string, string>();
  readTree(sourceDir, sourceDir, sources);

  const skills: Skill[] = [];
  for (const [file, content] of sources) {
    if (file.startsWith(".agents/skills/") && file.endsWith("/SKILL.md")) {
      const slug = file.slice(".agents/skills/".length, -"/SKILL.md".length);
      skills.push({
        slug,
        name: slug.split("/").at(-1) ?? slug,
        uri: `docs-page://skills/${slug.split("/").map(encodeURIComponent).join("/")}`,
        sourcePath: file,
        content,
      });
    }
  }
  skills.sort((a, b) => a.slug.localeCompare(b.slug));

  const readDocPage = (requestedPath: string) => {
    let docPath: string;
    try {
      docPath = normalizeDocPath(stripRawDocRequestSuffix(requestedPath));
    } catch {
      return null;
    }
    const base = docPath === "index" ? "index" : docPath;
    const candidates =
      docPath === "index"
        ? ["docs/index.mdx", "docs/index.md"]
        : [
            `docs/${base}/index.mdx`,
            `docs/${base}.mdx`,
            `docs/${base}/index.md`,
            `docs/${base}.md`,
          ];
    for (const candidate of candidates) {
      const content = sources.get(candidate);
      if (content !== undefined) return content;
    }
    return null;
  };

  const agentFiles: Record<string, string> = {};
  let total = 0;
  for (const [file, content] of sources) {
    const isDoc = file.startsWith("docs/") && /\.(mdx|md)$/i.test(file);
    const isConfig = file === "docs.json" || file === "docs.yaml";
    if (!isDoc && !isConfig) continue;
    const size = Buffer.byteLength(content);
    if (size > MAX_FILE_BYTES || total + size > MAX_TOTAL_BYTES) {
      warn(`Ask AI: skipping ${file} (size limit).`);
      continue;
    }
    total += size;
    agentFiles[`/${file}`] = content;
  }

  return {
    root,
    publicDir: path.join(root, "public"),
    manifest,
    sources,
    skills,
    readDocPage,
    agentFiles,
  };
}

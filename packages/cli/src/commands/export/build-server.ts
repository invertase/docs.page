import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { version as cliVersion } from "../../../package.json";
import { createSafeWriter, type StaticBuildResult } from "./build-static";
import { type ExportBundle, findConfigFile } from "./bundle";

export type ExportServerManifest = {
  version: 1;
  basePath: string;
  siteName: string;
  description: string;
  config: {
    mcp: ExportBundle["config"]["mcp"];
    agent: Pick<ExportBundle["config"]["agent"], "limits" | "models">;
  };
  frontmatterRedirects: Record<string, string>;
  configRedirects: Record<string, string>;
  pages: Array<{ path: string; title: string; description: string }>;
};

const DOCKERFILE = `FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi
COPY public ./public
COPY source ./source
COPY manifest.json ./
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
CMD ["npm", "start"]
`;

const ENV_EXAMPLE = `PORT=3000

# Optional: enable the Ask AI panel.
# AGENT_PROVIDER=anthropic        # openai | anthropic | google | xai
# AGENT_API_KEY=
# AGENT_SESSION_SECRET=           # required when running more than one replica

# Optional: share Ask AI rate limits across replicas.
# REDIS_URL=

# Number of proxies in front of the server that set X-Forwarded-For and
# X-Forwarded-Proto (usually 1 behind a load balancer). Leave unset otherwise.
# TRUST_PROXY=1
`;

function copyText(
  from: string,
  write: (rel: string, contents: string) => void,
  rel: string,
) {
  write(rel, fs.readFileSync(from, "utf8"));
}

/**
 * Server mode output: the static site in `public/`, the text sources the MCP
 * server and Ask AI read in `source/`, plus a package.json and Dockerfile.
 */
export function buildServerOutput(
  bundle: ExportBundle,
  sourceRoot: string,
  outDir: string,
  result: StaticBuildResult,
  log: (message: string) => void,
) {
  const write = createSafeWriter(outDir);

  // source/: repo-root-shaped text subset (no binaries, no symlinks). Only
  // the config file actually used is copied.
  const configName = findConfigFile(sourceRoot);
  if (configName) {
    copyText(path.join(sourceRoot, configName), write, `source/${configName}`);
  }
  for (const page of bundle.pages) {
    copyText(
      path.join(sourceRoot, "docs", page.relativeFile),
      write,
      `source/docs/${page.relativeFile}`,
    );
  }
  const skillsDir = path.join(sourceRoot, ".agents/skills");
  const agentsDir = path.join(sourceRoot, ".agents");
  const skillsAreReal =
    fs.existsSync(skillsDir) &&
    !fs.lstatSync(agentsDir).isSymbolicLink() &&
    !fs.lstatSync(skillsDir).isSymbolicLink();
  if (skillsAreReal) {
    const visit = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          visit(full);
        } else if (entry.isFile() && entry.name === "SKILL.md") {
          const rel = path.relative(sourceRoot, full).split(path.sep).join("/");
          copyText(full, write, `source/${rel}`);
        }
      }
    };
    visit(skillsDir);
  }

  const manifest: ExportServerManifest = {
    version: 1,
    basePath: bundle.basePath,
    siteName: bundle.config.name?.trim() || "Documentation",
    description: bundle.config.description?.trim() || "",
    config: {
      mcp: bundle.config.mcp,
      agent: {
        limits: bundle.config.agent.limits,
        models: bundle.config.agent.models,
      },
    },
    frontmatterRedirects: result.frontmatterRedirects,
    configRedirects: result.configRedirects,
    pages: result.documents.map((document) => ({
      path: document.path,
      title: document.title,
      description: document.description,
    })),
  };
  write("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);

  write(
    "package.json",
    `${JSON.stringify(
      {
        name: "docs-export-server-site",
        private: true,
        type: "module",
        scripts: { start: "docs-export-server ." },
        dependencies: { "@docs.page/export-server": cliVersion },
      },
      null,
      2,
    )}\n`,
  );
  write("Dockerfile", DOCKERFILE);
  write(".dockerignore", "node_modules\n.env\n");
  write(".env.example", ENV_EXAMPLE);

  // Best effort: a lockfile lets the Docker build use `npm ci`.
  const npm = spawnSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["install", "--package-lock-only", "--no-audit", "--no-fund"],
    {
      cwd: outDir,
      encoding: "utf8",
      timeout: 120_000,
      // npm is a .cmd script on Windows, which Node only runs through a shell.
      shell: process.platform === "win32",
    },
  );
  if (npm.error || npm.status !== 0) {
    const reason = npm.error
      ? npm.error.message
      : (npm.stderr || npm.stdout || "")
          .split("\n")
          .find(
            (line) =>
              /^npm (?:error|ERR!) /.test(line) &&
              !/ code |A complete log|^npm (?:error|ERR!) *$/.test(line),
          )
          ?.replace(/^npm (?:error|ERR!)\s*/, "") || `exit code ${npm.status}`;
    log(
      `Skipped package-lock.json (npm install --package-lock-only failed: ${reason}). The Dockerfile falls back to npm install.`,
    );
  }
}

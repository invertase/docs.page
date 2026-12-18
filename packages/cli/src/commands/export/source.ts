import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import * as tar from "tar";
import { CliError } from "../../lib/errors";
import { resolveGitHubToken } from "../../lib/github";

export type ExportSourceType = "branch" | "commit" | "PR";

export type ExportSource = {
  /** Directory containing the optional docs.json/docs.yaml, docs/ and .agents/. */
  rootDir: string;
  owner: string | null;
  repository: string | null;
  /** Requested ref (branch, tag, SHA or `refs/pull/N/head`); null for the working tree. */
  ref: string | null;
  /** Resolved commit SHA when known. */
  sha: string | null;
  sourceType: ExportSourceType;
  /** Repo-relative folder of `rootDir` ("" when it is the repository root). */
  repoSubdir: string;
  /** True when exporting the repository's default branch. */
  isDefaultBranch: boolean;
  /** Branch or tag "Edit page" links should target, when known. */
  editRef: string | null;
  cleanup: () => Promise<void>;
};

export type GitHubTarget = {
  owner: string;
  repository: string;
  ref: string | null;
  pullRequest: number | null;
};

const NAME = /^[A-Za-z0-9_.-]+$/;

/** Parse `owner/repo`, `owner/repo@ref`, `owner/repo~ref` or `owner/repo#123`. */
export function parseGitHubTarget(input: string): GitHubTarget {
  const value = input.trim();
  const match = value.match(/^([^/@~#\s]+)\/([^/@~#\s]+)(?:([@~#])(.+))?$/);

  if (!match) {
    throw new CliError(
      `Invalid source "${input}". Use owner/repo, owner/repo@ref, owner/repo~ref or owner/repo#123.`,
    );
  }

  const owner = match[1] ?? "";
  const repository = match[2] ?? "";
  const separator = match[3];
  const suffix = match[4] ?? "";

  if (!NAME.test(owner) || !NAME.test(repository)) {
    throw new CliError(`Invalid repository "${owner}/${repository}".`);
  }

  if (separator === "#") {
    if (!/^\d+$/.test(suffix)) {
      throw new CliError(`Invalid pull request number "${suffix}".`);
    }
    return {
      owner,
      repository,
      ref: `refs/pull/${suffix}/head`,
      pullRequest: Number(suffix),
    };
  }

  if (separator && !suffix.trim()) {
    throw new CliError(`Missing ref in "${input}".`);
  }

  return {
    owner,
    repository,
    ref: separator ? suffix.trim() : null,
    pullRequest: null,
  };
}

/** Parse a GitHub remote URL (HTTPS or SSH) into owner/repository. */
export function parseGitHubRemote(
  url: string,
): { owner: string; repository: string } | null {
  const match = url
    .trim()
    .match(
      /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+)\/([^/]+?)(?:\.git)?\/?$/,
    );

  const owner = match?.[1];
  const repository = match?.[2];
  if (!owner || !repository || !NAME.test(owner) || !NAME.test(repository)) {
    return null;
  }

  return { owner, repository };
}

export type ResolveSourceOptions = {
  cwd: string;
  /** External GitHub source argument. */
  source?: string;
  /** Local git ref. */
  ref?: string;
  ghAuth?: string;
  /** Override for tests. */
  fetch?: typeof fetch;
  log?: (message: string) => void;
};

export async function resolveExportSource(
  options: ResolveSourceOptions,
): Promise<ExportSource> {
  if (options.source && options.ref) {
    throw new CliError(
      "Use either a GitHub source argument or --ref, not both.",
    );
  }

  if (options.source) {
    return fromGitHub(parseGitHubTarget(options.source), options);
  }

  if (options.ref) {
    return fromLocalRef(options.cwd, options.ref);
  }

  return fromLocalDirectory(options.cwd);
}

function assertDocsDirectory(rootDir: string, label: string) {
  const docsDir = path.join(rootDir, "docs");

  if (fs.existsSync(docsDir) && fs.lstatSync(docsDir).isSymbolicLink()) {
    throw new CliError(
      `docs/ in ${label} is a symbolic link, which isn't supported.`,
    );
  }

  if (!fs.existsSync(docsDir) || !fs.statSync(docsDir).isDirectory()) {
    throw new CliError(`No docs/ directory was found in ${label}.`);
  }

  if (!containsMarkdown(docsDir)) {
    throw new CliError(`No .mdx or .md files were found in ${label}/docs.`);
  }
}

function containsMarkdown(dir: string): boolean {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && containsMarkdown(full)) {
      return true;
    }
    if (entry.isFile() && /\.(mdx|md)$/i.test(entry.name)) {
      return true;
    }
  }
  return false;
}

async function gitMetadata(rootDir: string) {
  try {
    const toplevel = (
      await run("git", ["rev-parse", "--show-toplevel"], rootDir)
    ).trim();
    // git reports realpaths (e.g. /private/tmp on macOS).
    const realRoot = fs.realpathSync(rootDir);
    const repoSubdir = path
      .relative(fs.realpathSync(toplevel), realRoot)
      .split(path.sep)
      .join("/");

    let remote: { owner: string; repository: string } | null = null;
    try {
      remote = parseGitHubRemote(
        await run("git", ["remote", "get-url", "origin"], rootDir),
      );
    } catch {
      remote = null;
    }

    let sha: string | null = null;
    try {
      sha = (await run("git", ["rev-parse", "HEAD"], rootDir)).trim() || null;
    } catch {
      sha = null;
    }

    let branch: string | null = null;
    try {
      const name = (
        await run("git", ["rev-parse", "--abbrev-ref", "HEAD"], rootDir)
      ).trim();
      branch = name && name !== "HEAD" ? name : null;
    } catch {
      branch = null;
    }

    return { remote, sha, branch, repoSubdir };
  } catch {
    return { remote: null, sha: null, branch: null, repoSubdir: "" };
  }
}

async function fromLocalDirectory(cwd: string): Promise<ExportSource> {
  const rootDir = path.resolve(cwd);
  assertDocsDirectory(rootDir, "the current directory");
  const { remote, sha, branch, repoSubdir } = await gitMetadata(rootDir);

  return {
    rootDir,
    owner: remote?.owner ?? null,
    repository: remote?.repository ?? null,
    ref: null,
    sha,
    editRef: branch,
    sourceType: "branch",
    repoSubdir,
    isDefaultBranch: true,
    cleanup: async () => {},
  };
}

async function makeTempDir() {
  const dir = await fs.promises.mkdtemp(
    path.join(os.tmpdir(), "docs-page-export-"),
  );
  let removed = false;
  const cleanup = async () => {
    if (removed) return;
    removed = true;
    await fs.promises.rm(dir, { recursive: true, force: true });
  };
  // Remove the directory if the process exits or is interrupted mid-export.
  const onExit = () => {
    fs.rmSync(dir, { recursive: true, force: true });
  };
  const onSignal = (signal: NodeJS.Signals) => {
    onExit();
    detach();
    process.kill(process.pid, signal);
  };
  const detach = () => {
    process.off("exit", onExit);
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  };
  process.once("exit", onExit);
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  return {
    dir,
    cleanup: async () => {
      detach();
      await cleanup();
    },
  };
}

/**
 * Extract a tar stream into `dest`. Only regular files and directories are
 * written; links, devices and any entry that would land outside `dest` are
 * skipped.
 */
export async function extractTar(
  input: NodeJS.ReadableStream,
  dest: string,
  options: { strip?: number; gzip?: boolean } = {},
) {
  const root = path.resolve(dest);
  const extractor = tar.x({
    cwd: root,
    strip: options.strip ?? 0,
    preservePaths: false,
    preserveOwner: false,
    filter: (entryPath, entry) => {
      const type = (entry as { type?: string }).type;
      if (type !== "File" && type !== "Directory" && type !== "OldFile") {
        return false;
      }
      const normalized = entryPath.replace(/\\/g, "/");
      if (
        normalized.startsWith("/") ||
        /^[A-Za-z]:/.test(normalized) ||
        normalized.split("/").includes("..")
      ) {
        return false;
      }
      return true;
    },
  });

  if (options.gzip) {
    await pipeline(input, createGunzip(), extractor);
  } else {
    await pipeline(input, extractor);
  }
}

async function fromLocalRef(cwd: string, ref: string): Promise<ExportSource> {
  const rootDir = path.resolve(cwd);

  if (ref.startsWith("-")) {
    throw new CliError(`Invalid ref "${ref}".`);
  }

  let sha: string;
  try {
    sha = (
      await run("git", ["rev-parse", "--verify", `${ref}^{commit}`], rootDir)
    ).trim();
  } catch {
    throw new CliError(`Git ref "${ref}" was not found.`);
  }

  const wanted = ["docs.json", "docs.yaml", "docs", ".agents"];
  // Paths are relative to the current directory, so subfolders work too.
  const listed = (await run("git", ["ls-tree", "--name-only", sha], rootDir))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const present = wanted.filter((name) => listed.includes(name));

  if (!present.includes("docs")) {
    throw new CliError(`No docs/ directory was found at ref "${ref}".`);
  }

  const temp = await makeTempDir();
  try {
    const child = spawn(
      "git",
      ["archive", "--format=tar", sha, "--", ...present],
      {
        cwd: rootDir,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const exited = new Promise<number | null>((resolve) =>
      child.once("close", resolve),
    );
    await extractTar(child.stdout, temp.dir);
    if ((await exited) !== 0) {
      throw new CliError(`git archive failed: ${stderr.trim()}`);
    }
    assertDocsDirectory(temp.dir, `ref "${ref}"`);
  } catch (error) {
    await temp.cleanup();
    throw error;
  }

  const { remote, repoSubdir } = await gitMetadata(rootDir);

  return {
    rootDir: temp.dir,
    owner: remote?.owner ?? null,
    repository: remote?.repository ?? null,
    ref,
    sha,
    sourceType: "branch",
    repoSubdir,
    isDefaultBranch: false,
    editRef: ref,
    cleanup: temp.cleanup,
  };
}

async function fromGitHub(
  target: GitHubTarget,
  options: ResolveSourceOptions,
): Promise<ExportSource> {
  const fetchImpl = options.fetch ?? fetch;
  const log = options.log ?? (() => {});
  let token = options.ghAuth?.trim() || process.env.GITHUB_TOKEN?.trim() || "";

  const ref = target.ref;
  const label = `${target.owner}/${target.repository}${ref ? `@${ref}` : ""}`;

  async function downloadViaApi(authToken: string) {
    const url = `https://api.github.com/repos/${target.owner}/${target.repository}/tarball/${ref ? encodeURIComponent(ref).replace(/%2F/g, "/") : ""}`;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "docs.page-cli",
    };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    return fetchImpl(url, { headers, redirect: "follow" });
  }

  async function downloadViaCodeload() {
    const url = `https://codeload.github.com/${target.owner}/${target.repository}/tar.gz/${ref ? encodeURIComponent(ref).replace(/%2F/g, "/") : "HEAD"}`;
    return fetchImpl(url, {
      headers: { "User-Agent": "docs.page-cli" },
      redirect: "follow",
    });
  }

  let response: Response;
  if (!token && !target.pullRequest) {
    response = await downloadViaCodeload();
    if (response.status === 404) {
      token = await tryGhToken(options.ghAuth);
      response = await downloadViaApi(token);
    }
  } else {
    response = await downloadViaApi(token);
    if (!token && [401, 403, 404].includes(response.status)) {
      token = await tryGhToken(options.ghAuth);
      if (token) {
        response = await downloadViaApi(token);
      }
    }
  }

  if (response.status === 403 || response.status === 429) {
    throw new CliError(
      `GitHub refused the download of ${label} (HTTP ${response.status}). Set GITHUB_TOKEN or pass --gh-auth to raise rate limits.`,
    );
  }

  if (response.status === 404 || response.status === 401) {
    throw new CliError(
      `Repository or ref not found: ${label}. If it is private, pass --gh-auth or set GITHUB_TOKEN.`,
    );
  }

  if (!response.ok || !response.body) {
    throw new CliError(
      `Failed to download ${label} (HTTP ${response.status}).`,
    );
  }

  const temp = await makeTempDir();
  try {
    log(`Downloading ${label}...`);
    await extractTar(Readable.fromWeb(response.body as never), temp.dir, {
      strip: 1,
      gzip: true,
    });
    assertDocsDirectory(temp.dir, label);
  } catch (error) {
    await temp.cleanup();
    throw error;
  }

  return {
    rootDir: temp.dir,
    owner: target.owner,
    repository: target.repository,
    ref: target.pullRequest ? String(target.pullRequest) : ref,
    sha: null,
    sourceType: target.pullRequest ? "PR" : "branch",
    repoSubdir: "",
    isDefaultBranch: ref === null,
    editRef: target.pullRequest ? null : (ref ?? "HEAD"),
    cleanup: temp.cleanup,
  };
}

async function tryGhToken(ghAuth?: string): Promise<string> {
  // `resolveGitHubToken` throws when `gh` is missing or logged out.
  try {
    return await resolveGitHubToken(ghAuth);
  } catch {
    return "";
  }
}

function run(command: string, args: string[], cwd: string) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(new Error(stderr.trim() || `${command} exited with ${code}`));
      }
    });
  });
}

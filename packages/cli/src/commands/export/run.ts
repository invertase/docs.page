import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as p from "@clack/prompts";
import chalk from "chalk";
import { CliError } from "../../lib/errors";
import { resolveAssetsDir } from "./assets";
import { buildServerOutput } from "./build-server";
import { buildStaticSite } from "./build-static";
import {
  buildExportBundle,
  normalizeBasePath,
  normalizeSiteUrl,
} from "./bundle";
import type { ExportCommandOptions } from "./index";
import { serveExport } from "./serve";
import { resolveExportSource } from "./source";

/** Written into every export so a later run knows the directory is safe to replace. */
export const EXPORT_MARKER = ".docs-export";

function isSameOrAncestor(candidate: string, target: string) {
  const relative = path.relative(candidate, target);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

function gitToplevel(cwd: string): string | null {
  const result = spawnSync("git", ["rev-parse", "--show-toplevel"], {
    cwd,
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout.trim() || null : null;
}

/**
 * Directories that must never be cleared: the current directory, the home
 * directory, the enclosing git repository, and anything containing them.
 */
export function assertSafeOutDir(outDir: string, cwd: string) {
  const real = (value: string) => {
    try {
      return fs.realpathSync(value);
    } catch {
      return path.resolve(value);
    }
  };
  const target = real(outDir);
  const protectedDirs = [cwd, os.homedir(), gitToplevel(cwd)]
    .filter((value): value is string => Boolean(value))
    .map(real);

  if (target === path.parse(target).root) {
    throw new CliError(`Refusing to use ${outDir} as the output directory.`);
  }
  for (const dir of protectedDirs) {
    if (isSameOrAncestor(target, dir)) {
      throw new CliError(
        `Refusing to use ${outDir} as the output directory: it contains ${dir}.`,
      );
    }
  }
}

export async function prepareOutDir(
  outDir: string,
  options: { force: boolean; cwd: string },
) {
  assertSafeOutDir(outDir, options.cwd);

  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
    return;
  }
  if (!fs.lstatSync(outDir).isDirectory()) {
    throw new CliError(`${outDir} exists and is not a directory.`);
  }
  if (fs.readdirSync(outDir).length === 0) {
    return;
  }

  // Only replace directories created by a previous export.
  if (!fs.existsSync(path.join(outDir, EXPORT_MARKER))) {
    throw new CliError(
      `${outDir} is not empty and wasn't created by docs export. Remove it or choose another --out.`,
    );
  }

  if (!options.force) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new CliError(
        `${outDir} contains a previous export. Pass --force to replace it.`,
      );
    }
    const confirmed = await p.confirm({
      message: `${outDir} contains a previous export. Replace it?`,
      initialValue: false,
    });
    if (p.isCancel(confirmed) || !confirmed) {
      throw new CliError("Export cancelled.");
    }
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
}

function displayPath(target: string) {
  const relative = path.relative(process.cwd(), target);
  return !relative ? "." : relative.startsWith("..") ? target : relative;
}

export async function runExport(
  sourceArg: string | undefined,
  options: ExportCommandOptions,
) {
  const basePath = normalizeBasePath(options.basePath);
  const siteUrl = normalizeSiteUrl(options.siteUrl);
  const outDir = path.resolve(options.out);
  const log = (message: string) => console.log(chalk.dim(message));
  const assets = resolveAssetsDir();
  assertSafeOutDir(outDir, process.cwd());

  const source = await resolveExportSource({
    cwd: process.cwd(),
    source: sourceArg,
    ref: options.ref,
    ghAuth: options.ghAuth,
    log,
  });

  try {
    if (
      outDir === path.resolve(source.rootDir) ||
      path.resolve(source.rootDir, "docs").startsWith(outDir + path.sep)
    ) {
      throw new CliError("--out must not contain your docs/ directory.");
    }
    const docsDir = path.resolve(source.rootDir, "docs");
    if (outDir === docsDir || outDir.startsWith(docsDir + path.sep)) {
      throw new CliError("--out must not be inside your docs/ directory.");
    }

    const bundle = await buildExportBundle(source, {
      basePath,
      siteUrl,
      mode: options.mode,
    });

    if (!bundle.hasConfigFile) {
      log("No docs.json or docs.yaml found; using the default configuration.");
    }
    for (const warning of bundle.warnings) {
      console.warn(chalk.yellow(warning));
    }

    await prepareOutDir(outDir, {
      force: Boolean(options.force),
      cwd: process.cwd(),
    });
    // Mark the directory straight away so a failed export can be re-run.
    fs.writeFileSync(
      path.join(outDir, EXPORT_MARKER),
      "This directory was created by `docs export` and is replaced by the next export.\n",
    );

    const publicDir =
      options.mode === "server" ? path.join(outDir, "public") : outDir;
    fs.mkdirSync(publicDir, { recursive: true });

    const result = await buildStaticSite(bundle, source.rootDir, {
      outDir: publicDir,
      mode: options.mode,
      assetsDir: assets.dir,
      manifest: assets.manifest,
      googleFonts: options.googleFonts,
      sha: source.sha,
      log,
    });

    if (options.mode === "server") {
      buildServerOutput(bundle, source.rootDir, outDir, result, log);
    }

    console.log(
      chalk.green(
        `Exported ${result.pages} page${result.pages === 1 ? "" : "s"} to ${displayPath(outDir)}`,
      ),
    );
  } finally {
    await source.cleanup();
  }

  if (options.serve) {
    await serveExport({
      outDir,
      mode: options.mode,
      basePath,
      port: options.port,
    });
  }
}

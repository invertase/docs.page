import fs from "node:fs";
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

async function prepareOutDir(outDir: string, force: boolean) {
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
    return;
  }
  if (!fs.statSync(outDir).isDirectory()) {
    throw new CliError(`${outDir} exists and is not a directory.`);
  }
  if (fs.readdirSync(outDir).length === 0) {
    return;
  }
  if (!force) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new CliError(
        `${outDir} is not empty. Pass --force to overwrite it.`,
      );
    }
    const confirmed = await p.confirm({
      message: `${outDir} is not empty. Overwrite it?`,
      initialValue: false,
    });
    if (p.isCancel(confirmed) || !confirmed) {
      throw new CliError("Export cancelled.");
    }
  }
  const resolved = path.resolve(outDir);
  if (resolved === path.parse(resolved).root || resolved === process.cwd()) {
    throw new CliError(`Refusing to clear ${outDir}.`);
  }
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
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

    await prepareOutDir(outDir, Boolean(options.force));

    const publicDir =
      options.mode === "server" ? path.join(outDir, "public") : outDir;
    fs.mkdirSync(publicDir, { recursive: true });

    const result = await buildStaticSite(bundle, source.rootDir, {
      outDir: publicDir,
      mode: options.mode,
      assetsDir: assets.dir,
      manifest: assets.manifest,
      googleFonts: options.googleFonts,
      log,
    });

    if (options.mode === "server") {
      buildServerOutput(bundle, source.rootDir, outDir, result, log);
    }

    console.log(
      chalk.green(
        `Exported ${result.pages} page${result.pages === 1 ? "" : "s"} to ${path.relative(process.cwd(), outDir) || "."}`,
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

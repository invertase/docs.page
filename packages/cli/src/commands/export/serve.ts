import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolvePublicFile,
  sendFile,
  stripBasePath,
} from "@docs.page/export-server/static";
import chalk from "chalk";
import { version } from "../../../package.json";
import { CliError } from "../../lib/errors";

/** Serve an export locally so it can be checked before deploying. */
export async function serveExport(options: {
  outDir: string;
  mode: "static" | "server";
  basePath: string;
  port: number;
}) {
  if (options.mode === "server") {
    await runExportServer(options);
    return;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathname = stripBasePath(url.pathname, options.basePath);
      if (pathname === null) {
        if (url.pathname === "/" && options.basePath) {
          res.writeHead(302, { Location: `${options.basePath}/` });
          res.end();
          return;
        }
        res.writeHead(404).end("Not found");
        return;
      }
      const match = await resolvePublicFile(options.outDir, pathname);
      if (match) {
        await sendFile(req, res, match.file, match.relative);
        return;
      }
      const notFound = path.join(options.outDir, "404.html");
      if (fs.existsSync(notFound)) {
        await sendFile(req, res, notFound, "404.html", { status: 404 });
        return;
      }
      res.writeHead(404).end("Not found");
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", resolve);
  });

  console.log(
    `Serving ${chalk.yellow(options.outDir)} at ${chalk.cyan(`http://localhost:${options.port}${options.basePath || "/"}`)}`,
  );
  await waitForShutdown(() => server.close());
}

function waitForShutdown(stop: () => void) {
  return new Promise<void>((resolve) => {
    const done = () => {
      stop();
      resolve();
    };
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
  });
}

async function runExportServer(options: { outDir: string; port: number }) {
  // Prefer an installed copy (in the output, or next to the CLI in this
  // monorepo); otherwise fetch the matching version with npx.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const local = [
    path.join(
      options.outDir,
      "node_modules/@docs.page/export-server/dist/server.js",
    ),
    path.resolve(here, "../../export-server/dist/server.js"),
  ].find((candidate) => fs.existsSync(candidate));
  const [command, args] = local
    ? [process.execPath, [local, options.outDir]]
    : [
        process.platform === "win32" ? "npx.cmd" : "npx",
        ["--yes", `@docs.page/export-server@${version}`, options.outDir],
      ];

  const child = spawn(command, args as string[], {
    stdio: "inherit",
    // npx is a .cmd script on Windows, which Node only runs through a shell.
    shell: process.platform === "win32" && command.endsWith(".cmd"),
    env: { ...process.env, PORT: String(options.port) },
  });

  await new Promise<void>((resolve, reject) => {
    child.once("error", () =>
      reject(new CliError("Unable to start @docs.page/export-server.")),
    );
    child.once("exit", () => resolve());
    process.once("SIGINT", () => child.kill("SIGINT"));
    process.once("SIGTERM", () => child.kill("SIGTERM"));
  });
}

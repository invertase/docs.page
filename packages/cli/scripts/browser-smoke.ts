/**
 * Loads a static export of test/fixtures/export-site in headless Chrome and
 * checks it hydrates cleanly. Requires `bun run build` and a Chrome or
 * Chromium binary (CHROME_PATH, or google-chrome on PATH).
 * Run with `bun run test:browser`.
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const cliRoot = path.resolve(import.meta.dir, "..");
const fixture = path.join(cliRoot, "test/fixtures/export-site");
const cli = path.join(cliRoot, "dist/cli.js");
const work = fs.mkdtempSync(path.join(os.tmpdir(), "docs-export-browser-"));
const out = path.join(work, "site");
const port = 4800 + Math.floor(Math.random() * 100);
const base = `http://localhost:${port}`;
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

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  for (const name of [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]) {
    const result = spawnSync("which", [name], { encoding: "utf8" });
    if (result.status === 0) return result.stdout.trim();
  }
  throw new Error("Chrome not found; set CHROME_PATH.");
}

const exported = spawnSync(
  "node",
  [cli, "export", "--out", out, "--base-path", "/docs", "--force"],
  { cwd: fixture, encoding: "utf8" },
);
if (exported.status !== 0) {
  console.error(exported.stdout, exported.stderr);
  process.exit(1);
}

const server: ChildProcess = spawn(
  "node",
  [
    cli,
    "export",
    "--out",
    path.join(work, "served"),
    "--base-path",
    "/docs",
    "--serve",
    "--port",
    String(port),
  ],
  { cwd: fixture, stdio: "ignore" },
);

const browser = await chromium.launch({
  executablePath: findChrome(),
  args: ["--no-sandbox"],
});

try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/docs/`)).ok) break;
    } catch {}
    await Bun.sleep(200);
  }

  for (const [label, options] of [
    [
      "desktop, light",
      { viewport: { width: 1280, height: 900 }, colorScheme: "light" },
    ],
    [
      "mobile, dark",
      { viewport: { width: 390, height: 800 }, colorScheme: "dark" },
    ],
  ] as const) {
    console.log(label);
    const context = await browser.newContext(options);
    for (const pagePath of [
      "/docs/",
      "/docs/guide",
      "/docs/diagram",
      "/docs/plain",
    ]) {
      const page = await context.newPage();
      const errors: string[] = [];
      const failed: string[] = [];
      const chunks: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" || /hydrat/i.test(message.text())) {
          errors.push(message.text());
        }
      });
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (response) => {
        if (response.status() >= 400)
          failed.push(`${response.status()} ${response.url()}`);
      });
      page.on("request", (request) => {
        if (request.url().includes("/_assets/chunks/"))
          chunks.push(request.url());
      });

      await page.goto(`${base}${pagePath}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(500);

      check(
        `${pagePath}: no console errors or hydration warnings`,
        errors.length === 0,
        errors,
      );
      check(`${pagePath}: no failed requests`, failed.length === 0, failed);
      if (pagePath === "/docs/diagram") {
        check(
          `${pagePath}: Mermaid renders`,
          (await page.locator("svg[aria-roledescription]").count()) > 0,
        );
      } else {
        check(
          `${pagePath}: no lazy chunks loaded`,
          chunks.length === 0,
          chunks,
        );
      }
      await page.close();
    }

    const page = await context.newPage();
    await page.goto(`${base}/docs/`, { waitUntil: "networkidle" });
    check(
      "internal links keep the base path",
      (await page.locator('a[href="/docs/guide"]').count()) > 0 &&
        (await page.locator('a[href="/guide"]').count()) === 0,
    );
    await page.keyboard.press("Control+k");
    await page.keyboard.type("install");
    await page.waitForTimeout(1500);
    check(
      "search returns results",
      (await page.locator("[cmdk-item]").count()) > 0,
    );
    await page.close();
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(work, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("all browser checks passed");

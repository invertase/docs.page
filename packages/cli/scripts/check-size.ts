/**
 * Size and startup budget for the published CLI. Run after `bun run build`.
 * The export implementation is a lazily loaded chunk, so the entry file and
 * `docs --help` must stay small even as the export grows.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");

// Measured when export landed: entry 0.36 MB, --help ~100 ms, packed 5.8 MB.
const BUDGET = {
  entryBytes: 600_000,
  helpMs: 400,
  packedBytes: 8_000_000,
};

const entry = fs.statSync(path.join(root, "dist/cli.js")).size;

const times: number[] = [];
for (let i = 0; i < 5; i++) {
  const start = performance.now();
  const result = spawnSync("node", [path.join(root, "dist/cli.js"), "--help"], {
    stdio: "ignore",
  });
  if (result.status !== 0) throw new Error("docs --help failed");
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
const helpMs = times[2] as number;

const pack = spawnSync("npm", ["pack", "--dry-run", "--json"], {
  cwd: root,
  encoding: "utf8",
});
if (pack.status !== 0) throw new Error(pack.stderr);
const packed = JSON.parse(pack.stdout)[0].size as number;

const rows = [
  ["entry (dist/cli.js)", entry, BUDGET.entryBytes, "bytes"],
  ["docs --help (median)", Math.round(helpMs), BUDGET.helpMs, "ms"],
  ["npm tarball", packed, BUDGET.packedBytes, "bytes"],
] as const;

let failed = false;
for (const [label, value, limit, unit] of rows) {
  const ok = value <= limit;
  failed ||= !ok;
  console.log(
    `${ok ? "ok  " : "FAIL"} ${label}: ${value} ${unit} (budget ${limit})`,
  );
}
if (failed) process.exit(1);

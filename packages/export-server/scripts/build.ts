/**
 * Bundles the export server. Workspace packages (the renderer) are bundled;
 * every npm dependency stays external and is installed with the package.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
const external = Object.keys(pkg.dependencies ?? {});
const dist = path.join(root, "dist");

fs.rmSync(dist, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [path.join(root, "src/server.ts")],
  target: "node",
  format: "esm",
  outdir: dist,
  external,
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const output = path.join(dist, "server.js");

// The MCP config-schema resource, generated here so the server doesn't need
// the config parser (and its dependencies) at runtime.
const { ConfigSchema } = await import("@docs.page/renderer/config/schema");
fs.writeFileSync(
  path.join(dist, "config-schema.json"),
  JSON.stringify(
    ConfigSchema.toJSONSchema({ io: "input", unrepresentable: "any" }),
    null,
    2,
  ),
);
fs.chmodSync(output, 0o755);

// Every remaining bare import must be a declared dependency.
const code = fs.readFileSync(output, "utf8");
const bare = new Set<string>();
for (const match of code.matchAll(
  /(?:from|import)\s*\(?\s*["']([^"'./][^"']*)["']/g,
)) {
  const spec = match[1] as string;
  if (spec.startsWith("node:")) continue;
  bare.add(
    spec.startsWith("@")
      ? spec.split("/").slice(0, 2).join("/")
      : (spec.split("/")[0] as string),
  );
}
const missing = [...bare].filter((name) => !external.includes(name));
if (missing.length > 0) {
  console.error(`Undeclared runtime dependencies: ${missing.join(", ")}`);
  process.exit(1);
}

// And each must resolve under Node (catches exports-map/extension problems).
const check = spawnSync(
  "node",
  [
    "--input-type=module",
    "-e",
    `for (const s of ${JSON.stringify(
      [...code.matchAll(/(?:from|import)\s*\(?\s*["']([^"'./][^"']*)["']/g)]
        .map((m) => m[1])
        .filter((s) => s && !s.startsWith("node:")),
    )}) import.meta.resolve(s);`,
  ],
  { cwd: root, stdio: "inherit" },
);
if (check.status !== 0) {
  console.error("Some runtime imports don't resolve under Node.");
  process.exit(1);
}

console.log(
  `Built export server (${(fs.statSync(output).size / 1e3).toFixed(0)} KB).`,
);

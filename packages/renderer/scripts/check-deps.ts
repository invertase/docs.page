/**
 * Every package the renderer imports (in code or CSS) must be declared in its
 * package.json: with isolated installs, nothing else is resolvable.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const pkg = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);
const declared = new Set([
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.peerDependencies ?? {}),
  ...Object.keys(pkg.devDependencies ?? {}),
]);

const packageName = (spec: string) =>
  spec.startsWith("@")
    ? spec.split("/").slice(0, 2).join("/")
    : (spec.split("/")[0] as string);

const missing = new Map<string, string>();
const walk = (dir: string) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(tsx?|css)$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) {
      continue;
    }
    const source = fs.readFileSync(full, "utf8");
    const pattern = entry.name.endsWith(".css")
      ? /@(?:import|plugin)\s+["']([^"'.][^"']*)["']/g
      : /(?:from|import)\s*\(?\s*["']([^"'.][^"']*)["']/g;
    for (const match of source.matchAll(pattern)) {
      const spec = match[1] as string;
      if (/^(?:node|bun):/.test(spec) || spec === "bun") continue;
      const name = packageName(spec);
      if (!declared.has(name)) {
        missing.set(name, path.relative(root, full));
      }
    }
  }
};
walk(path.join(root, "src"));

if (missing.size > 0) {
  for (const [name, file] of missing) {
    console.error(`Undeclared dependency "${name}" (imported in ${file})`);
  }
  process.exit(1);
}
console.log(`All renderer imports are declared (${declared.size} packages).`);

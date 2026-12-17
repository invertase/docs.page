/**
 * Builds the CLI and the prebuilt browser assets used by `docs export`.
 * Maintainer build script (runs under Bun); the output runs on Node 20+.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { BunPlugin } from "bun";

const root = path.resolve(import.meta.dir, "..");
const repoRoot = path.resolve(root, "../..");
const dist = path.join(root, "dist");
const assetsDir = path.join(dist, "export-assets");
const production = { "process.env.NODE_ENV": '"production"' };

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(assetsDir, { recursive: true });

/** Component CSS is already compiled into the Tailwind stylesheet. */
const cssStub: BunPlugin = {
  name: "css-stub",
  setup(build) {
    build.onResolve({ filter: /\.css$/ }, (args) => ({
      path: args.path,
      namespace: "css-stub",
    }));
    build.onLoad({ filter: /.*/, namespace: "css-stub" }, () => ({
      contents: "",
      loader: "js",
    }));
  },
};

/**
 * Exported pages are server-rendered without Mermaid or the Ask AI panel (both
 * load lazily in the browser), so keep them out of the CLI bundle.
 */
const ssrStubs: BunPlugin = {
  name: "ssr-stubs",
  setup(build) {
    build.onResolve({ filter: /^mermaid$/ }, () => ({
      path: "mermaid",
      namespace: "ssr-stub",
    }));
    build.onResolve({ filter: /components\/agent\/panel(\.tsx)?$/ }, () => ({
      path: "agent-panel",
      namespace: "ssr-stub",
    }));
    build.onLoad({ filter: /^mermaid$/, namespace: "ssr-stub" }, () => ({
      contents:
        'export default { initialize() {}, async render() { return { svg: "" }; } };',
      loader: "js",
    }));
    build.onLoad({ filter: /^agent-panel$/, namespace: "ssr-stub" }, () => ({
      contents: "export function AgentPanel() { return null; }",
      loader: "js",
    }));
  },
};

function hashFile(file: string) {
  return createHash("sha256")
    .update(fs.readFileSync(file))
    .digest("hex")
    .slice(0, 10);
}

function assertBuild(
  result: Awaited<ReturnType<typeof Bun.build>>,
  label: string,
) {
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error(`${label} build failed`);
  }
}

// 1. Stylesheet (Tailwind + component CSS), content-hashed.
const cssEntry = path.join(root, "src/commands/export/styles.css");
const cssOut = path.join(assetsDir, "styles.css");
const tailwind = spawnSync(
  "bunx",
  ["@tailwindcss/cli", "-i", cssEntry, "-o", cssOut, "--minify"],
  { cwd: root, stdio: "inherit" },
);
if (tailwind.status !== 0) {
  throw new Error("Tailwind build failed");
}
const stylesName = `styles-${hashFile(cssOut)}.css`;
fs.renameSync(cssOut, path.join(assetsDir, stylesName));

// 2. Browser client + lazy chunks.
const client = await Bun.build({
  entrypoints: [path.join(root, "src/commands/export/client-entry.tsx")],
  target: "browser",
  format: "esm",
  minify: true,
  splitting: true,
  metafile: true,
  define: production,
  plugins: [cssStub],
  outdir: assetsDir,
  naming: {
    entry: "client-[hash].[ext]",
    chunk: "chunks/[name]-[hash].[ext]",
    asset: "media/[name]-[hash].[ext]",
  },
});
assertBuild(client, "client");

// 3. Search worker.
const worker = await Bun.build({
  entrypoints: [
    path.join(repoRoot, "packages/renderer/src/workers/search.worker.ts"),
  ],
  target: "browser",
  format: "esm",
  minify: true,
  define: production,
  outdir: assetsDir,
  naming: "search.worker-[hash].[ext]",
});
assertBuild(worker, "search worker");

// 4. FontAwesome.
const faSource = path.join(repoRoot, "app/public/_docs.page");
for (const folder of ["fa", "webfonts"]) {
  fs.cpSync(path.join(faSource, folder), path.join(assetsDir, folder), {
    recursive: true,
  });
}

// 5. Manifest, including which chunks belong only to optional features.
type MetaOutput = {
  entryPoint?: string;
  inputs: Record<string, unknown>;
  imports: Array<{ path: string; kind: string }>;
};
const metafile = client.metafile as unknown as {
  outputs: Record<string, MetaOutput>;
};
// Metafile paths (outputs and their imports) are relative to the outdir.
const normalize = (file: string) =>
  path.posix.normalize(file).replace(/^\.\//, "");
const outputs = Object.entries(metafile.outputs).map(([file, meta]) => ({
  file: normalize(file),
  meta,
}));
const byFile = new Map(outputs.map((output) => [output.file, output]));

/** Files reachable from `starts` (static and dynamic imports), never entering `stop`. */
function reachable(
  starts: string[],
  stop: Set<string> = new Set(),
): Set<string> {
  const seen = new Set<string>();
  const stack = [...starts];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (seen.has(file) || stop.has(file)) continue;
    seen.add(file);
    for (const entry of byFile.get(file)?.meta.imports ?? []) {
      stack.push(normalize(entry.path));
    }
  }
  return seen;
}

const clientEntry = outputs.find(
  (output) =>
    output.meta.entryPoint?.endsWith("client-entry.tsx") &&
    output.file.endsWith(".js"),
);
if (!clientEntry) {
  throw new Error("Client entry output not found");
}

const featureStarts = (matches: (input: string) => boolean) =>
  outputs
    .filter((output) => Object.keys(output.meta.inputs).some(matches))
    .map((output) => output.file);

const agentStarts = featureStarts((input) =>
  /components\/agent\/panel\.tsx$/.test(input),
);
const mermaidStarts = featureStarts((input) =>
  /node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?mermaid\//.test(input),
);

// Everything the page can load without either optional feature.
const base = reachable(
  [clientEntry.file],
  new Set([...agentStarts, ...mermaidStarts]),
);
// The renderer's own Mermaid import (streamdown in the agent panel bundles
// Mermaid support too; that copy belongs to the agent feature).
const baseMermaidStarts = mermaidStarts.filter((start) =>
  [...base].some((file) =>
    byFile
      .get(file)
      ?.meta.imports.some((entry) => normalize(entry.path) === start),
  ),
);
const agent = [...reachable(agentStarts)].filter((file) => !base.has(file));
const mermaid = [...reachable(baseMermaidStarts, new Set(agentStarts))].filter(
  (file) => !base.has(file),
);

const workerOutput = worker.outputs[0];
if (!workerOutput) {
  throw new Error("Worker output not found");
}

const manifest = {
  client: clientEntry.file,
  worker: path.basename(workerOutput.path),
  styles: stylesName,
  featureChunks: { agent, mermaid },
};
fs.writeFileSync(
  path.join(assetsDir, "assets-manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

// 6. CLI (Node). Export code is loaded lazily so other commands stay fast.
const cli = await Bun.build({
  entrypoints: [path.join(root, "src/cli.ts")],
  target: "node",
  format: "esm",
  minify: true,
  splitting: true,
  define: production,
  plugins: [ssrStubs, cssStub],
  outdir: dist,
});
assertBuild(cli, "CLI");

const size = (dir: string): number =>
  fs.readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
    const full = path.join(dir, entry.name);
    return total + (entry.isDirectory() ? size(full) : fs.statSync(full).size);
  }, 0);

console.log(
  `Built CLI (${(fs.statSync(path.join(dist, "cli.js")).size / 1e6).toFixed(2)} MB entry, ${(size(dist) / 1e6).toFixed(1)} MB total); export assets ${(size(assetsDir) / 1e6).toFixed(1)} MB.`,
);

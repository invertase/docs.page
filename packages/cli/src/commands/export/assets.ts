import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CliError } from "../../lib/errors";

/** Written by `scripts/build.ts` next to the prebuilt browser assets. */
export type AssetsManifest = {
  /** Hashed client entry, relative to the assets directory. */
  client: string;
  /** Hashed search worker. */
  worker: string;
  /** Hashed stylesheet. */
  styles: string;
  /**
   * Chunks reachable from each optional feature but not from the page itself.
   * A chunk is omitted only when every feature that uses it is unused.
   */
  featureChunks: { agent: string[]; mermaid: string[] };
};

/**
 * Locate `export-assets/`. The published CLI ships it next to the bundled
 * chunks in `dist/`; when running from source it is read from a prior build.
 */
export function resolveAssetsDir(): { dir: string; manifest: AssetsManifest } {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, "export-assets"),
    path.resolve(here, "../../../dist/export-assets"),
  ];

  for (const dir of candidates) {
    const manifestPath = path.join(dir, "assets-manifest.json");
    if (fs.existsSync(manifestPath)) {
      return {
        dir,
        manifest: JSON.parse(fs.readFileSync(manifestPath, "utf8")),
      };
    }
  }

  throw new CliError(
    "Export assets were not found. Run `bun run build` in packages/cli first.",
  );
}

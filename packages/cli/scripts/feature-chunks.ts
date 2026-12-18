/**
 * Works out which client chunks belong only to optional features (the Ask AI
 * panel and Mermaid), from a Bun build metafile. Exports omit a feature's
 * chunks when the feature is unused.
 */
export type MetaOutput = {
  entryPoint?: string;
  inputs: Record<string, unknown>;
  imports: Array<{ path: string; kind: string }>;
};

export type FeatureChunks = {
  entry: string;
  agent: string[];
  mermaid: string[];
};

// Metafile paths (outputs and their imports) are relative to the outdir.
const normalize = (file: string) =>
  file.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");

export function computeFeatureChunks(
  metaOutputs: Record<string, MetaOutput>,
  matchers: {
    entry: (output: string, meta: MetaOutput) => boolean;
    agent: (input: string) => boolean;
    mermaid: (input: string) => boolean;
  },
): FeatureChunks {
  const outputs = Object.entries(metaOutputs).map(([file, meta]) => ({
    file: normalize(file),
    meta,
  }));
  const byFile = new Map(outputs.map((output) => [output.file, output]));
  const importsOf = (file: string) =>
    (byFile.get(file)?.meta.imports ?? []).map((entry) => ({
      kind: entry.kind,
      file: normalize(entry.path),
    }));

  /** Files reachable from `starts` (static and dynamic imports), never entering `stop`. */
  const reachable = (starts: string[], stop: Set<string> = new Set()) => {
    const seen = new Set<string>();
    const stack = [...starts];
    while (stack.length > 0) {
      const file = stack.pop() as string;
      if (seen.has(file) || stop.has(file)) continue;
      seen.add(file);
      for (const entry of importsOf(file)) stack.push(entry.file);
    }
    return seen;
  };

  const entry = outputs.find((output) =>
    matchers.entry(output.file, output.meta),
  );
  if (!entry) {
    throw new Error("Client entry output not found");
  }

  const startsFor = (matches: (input: string) => boolean) =>
    outputs
      .filter((output) => Object.keys(output.meta.inputs).some(matches))
      .map((output) => output.file);
  const agentStarts = startsFor(matchers.agent);
  const mermaidStarts = startsFor(matchers.mermaid);
  const featureStarts = new Set([...agentStarts, ...mermaidStarts]);

  // Everything the page can load without either optional feature.
  const base = reachable([entry.file], featureStarts);

  // A feature chunk must only ever be loaded lazily. If page code imports one
  // statically, omitting it would break every page, so fail the build.
  for (const file of base) {
    for (const imported of importsOf(file)) {
      if (
        featureStarts.has(imported.file) &&
        imported.kind !== "dynamic-import"
      ) {
        throw new Error(
          `${imported.file} contains optional feature code but is statically imported by ${file}`,
        );
      }
    }
  }

  // The renderer's own Mermaid import. (The agent panel bundles Mermaid
  // support too; that copy belongs to the agent feature.)
  const pageMermaidStarts = mermaidStarts.filter((start) =>
    [...base].some((file) =>
      importsOf(file).some((entry) => entry.file === start),
    ),
  );

  return {
    entry: entry.file,
    agent: [...reachable(agentStarts)].filter((file) => !base.has(file)),
    mermaid: [...reachable(pageMermaidStarts, new Set(agentStarts))].filter(
      (file) => !base.has(file),
    ),
  };
}

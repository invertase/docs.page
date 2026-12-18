import { describe, expect, test } from "bun:test";
import { computeFeatureChunks, type MetaOutput } from "./feature-chunks";

const out = (
  inputs: string[],
  imports: Array<[string, "import-statement" | "dynamic-import"]>,
  entryPoint?: string,
): MetaOutput => ({
  entryPoint,
  inputs: Object.fromEntries(inputs.map((input) => [input, {}])),
  imports: imports.map(([path, kind]) => ({ path, kind })),
});

const matchers = {
  entry: (_file: string, meta: MetaOutput) => meta.entryPoint === "entry.tsx",
  agent: (input: string) => input.endsWith("agent/panel.tsx"),
  mermaid: (input: string) => input.includes("node_modules/mermaid/"),
};

describe("computeFeatureChunks", () => {
  test("separates feature chunks, keeps shared page code", () => {
    const result = computeFeatureChunks(
      {
        "./client.js": out(
          ["entry.tsx"],
          [
            ["./chunks/react.js", "import-statement"],
            ["./chunks/agent.js", "dynamic-import"],
            ["./chunks/mermaid.js", "dynamic-import"],
          ],
          "entry.tsx",
        ),
        "./chunks/react.js": out(["react.js"], []),
        "./chunks/agent.js": out(
          ["agent/panel.tsx"],
          [
            ["./chunks/react.js", "import-statement"],
            ["./chunks/shiki.js", "dynamic-import"],
            ["./chunks/mermaid.js", "dynamic-import"],
          ],
        ),
        "./chunks/shiki.js": out(["shiki.js"], []),
        "./chunks/mermaid.js": out(
          ["node_modules/mermaid/dist/mermaid.js"],
          [["./chunks/dagre.js", "import-statement"]],
        ),
        "./chunks/dagre.js": out(["dagre.js"], []),
      },
      matchers,
    );

    expect(result.entry).toBe("client.js");
    expect(result.agent.sort()).toEqual([
      "chunks/agent.js",
      "chunks/dagre.js",
      "chunks/mermaid.js",
      "chunks/shiki.js",
    ]);
    expect(result.mermaid.sort()).toEqual([
      "chunks/dagre.js",
      "chunks/mermaid.js",
    ]);
    // Shared page code is never a feature chunk.
    expect(result.agent).not.toContain("chunks/react.js");
    expect(result.mermaid).not.toContain("chunks/react.js");
  });

  test("fails when page code statically imports a feature chunk", () => {
    expect(() =>
      computeFeatureChunks(
        {
          "client.js": out(
            ["entry.tsx"],
            [["chunks/mermaid.js", "import-statement"]],
            "entry.tsx",
          ),
          "chunks/mermaid.js": out(["node_modules/mermaid/x.js"], []),
        },
        matchers,
      ),
    ).toThrow(/statically imported/);
  });
});

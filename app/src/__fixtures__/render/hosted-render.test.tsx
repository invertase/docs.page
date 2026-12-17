import { describe, expect, test } from "bun:test";
import { readFixture, setAsPath } from "./render-fixture";

// Modules that transitively import `next/*` must load after the mocks above.
const { renderToStaticMarkup } = await import("react-dom/server");
const { renderDoc } = await import("@docs.page/mdx-bundler");
const { parseConfig } = await import("@/server/config");
const { Docs } = await import("@/components/docs");
const { Preset } = await import("@/components/preset");
const { DocsNotFoundPage } = await import("@/components/docs-not-found");
const { DocPageContext } = await import("@/hooks/use-doc-page-context");
const { TooltipProvider } = await import("@/components/ui/tooltip");
const { SidebarProvider } = await import("@/components/ui/sidebar");
const { buildPublicPathname } = await import("@/lib/docs-paths");
const { NextRendererAdapterProvider } = await import(
  "@/components/next-renderer-adapter"
);

import type { DocsRequestMode } from "@/lib/docs-routing";
import type { DocPageProps } from "@/lib/types";

const config = parseConfig({ json: readFixture("docs.json") });

type RouteInput = {
  requestMode: DocsRequestMode;
  ref: string | null;
  docPath: string;
  hasAgent?: boolean;
  initialAgentPanelOpen?: boolean;
  sourceType?: "branch" | "PR" | "commit";
};

async function buildProps(input: RouteInput): Promise<DocPageProps> {
  const rendered = await renderDoc(readFixture("guide.mdx"), {
    variables: config.variables ?? {},
    headerDepth: config.content?.headerDepth ?? 3,
  });
  const owner = "fixture";
  const repository = "docs";
  const publicPathname = buildPublicPathname({
    requestMode: input.requestMode,
    owner,
    repository,
    ref: input.ref,
    docPath: input.docPath,
  });

  return {
    kind: "doc",
    route: {
      owner,
      repository,
      ref: input.ref,
      docPath: input.docPath,
      requestMode: input.requestMode,
      vanity: input.requestMode === "vanity",
      customDomain: input.requestMode === "custom-domain",
      canonicalPathname: publicPathname,
      publicPathname,
      canonicalUrl: `https://docs.page${publicPathname}`,
    },
    bundle: {
      source: {
        type: input.sourceType ?? "branch",
        owner,
        repository,
        ref: input.ref ?? "main",
      },
      ref: input.ref ?? "main",
      stars: 1234,
      forks: 5,
      private: false,
      baseBranch: "main",
      path: input.docPath || "index",
      config,
      ...rendered,
    },
    meta: {
      hasAgent: input.hasAgent ?? false,
      initialAgentPanelOpen: input.initialAgentPanelOpen ?? false,
      requestOrigin: "https://docs.page",
      publicPathRoute: {
        requestMode: input.requestMode,
        owner,
        repository,
        ref: input.ref,
      },
    },
  };
}

function renderPage(props: DocPageProps) {
  setAsPath(props.route.publicPathname);
  return renderToStaticMarkup(
    <TooltipProvider>
      <SidebarProvider className="w-full">
        <NextRendererAdapterProvider bundle={props.bundle}>
          <DocPageContext.Provider value={props}>
            <Docs />
            <Preset />
          </DocPageContext.Provider>
        </NextRendererAdapterProvider>
      </SidebarProvider>
    </TooltipProvider>,
  );
}

const cases: Array<[string, RouteInput]> = [
  ["canonical", { requestMode: "canonical", ref: null, docPath: "guide" }],
  [
    "canonical with agent open",
    {
      requestMode: "canonical",
      ref: null,
      docPath: "guide",
      hasAgent: true,
      initialAgentPanelOpen: true,
    },
  ],
  [
    "canonical PR ref",
    {
      requestMode: "canonical",
      ref: "123",
      docPath: "guide",
      sourceType: "PR",
    },
  ],
  ["vanity", { requestMode: "vanity", ref: null, docPath: "guide" }],
  [
    "custom domain root",
    { requestMode: "custom-domain", ref: null, docPath: "" },
  ],
  ["preview", { requestMode: "preview", ref: null, docPath: "guide" }],
];

describe("hosted docs render (locked output)", () => {
  for (const [name, input] of cases) {
    test(name, async () => {
      const html = renderPage(await buildProps(input));
      expect(html.length).toBeGreaterThan(1000);
      expect(html).toMatchSnapshot();
    });
  }

  test("not found page", () => {
    setAsPath("/fixture/docs/missing");
    const html = renderToStaticMarkup(
      <NextRendererAdapterProvider bundle={null}>
        <DocsNotFoundPage
          title="Page not found"
          description="Missing page"
          branding={{
            name: "Fixture Docs",
            logo: { light: "https://example.com/logo.png" },
          }}
        />
      </NextRendererAdapterProvider>,
    );
    expect(html).toMatchSnapshot();
  });
});

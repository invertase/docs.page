import type { DocIrNode, HeadingNode } from "@docs.page/mdx-bundler";
import type { Config } from "../config";
import type { ResolvedDocsRoute } from "./docs-routing";

/** Route fields used to build public URLs (canonical links, MCP, sitemap). */
export type PublicDocsPathRoute = Pick<
  ResolvedDocsRoute,
  "requestMode" | "owner" | "repository" | "ref" | "basePath"
>;

export type DocsBranding = {
  name?: string;
  logo?: {
    light?: string;
    dark?: string;
  };
};

export type DocsSource = {
  type: "PR" | "commit" | "branch";
  owner: string;
  repository: string;
  ref?: string;
};

/** Everything the renderer needs to display one docs page. */
export type DocsBundlePayload = {
  source: DocsSource;
  ref: string;
  /** GitHub stats; absent for exports. */
  stars?: number;
  forks?: number;
  private?: boolean;
  baseBranch: string;
  path: string;
  /**
   * Repository-relative source file (e.g. `docs/guide/index.md`). Set by
   * exports; when absent, edit links assume `docs/<path>.mdx`.
   */
  filePath?: string;
  config: Config;
  markdown: string;
  docIr: DocIrNode;
  headings: HeadingNode[];
  frontmatter: Record<string, unknown>;
};

export type DocPageProps = {
  kind: "doc" | "debug";
  route: ResolvedDocsRoute;
  bundle: DocsBundlePayload;
  meta: {
    hasAgent: boolean;
    initialAgentPanelOpen: boolean;
    requestOrigin: string;
    publicPathRoute: PublicDocsPathRoute;
  };
};

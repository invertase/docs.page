import {
  type ComponentProps,
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
} from "react";

/**
 * Where the renderer is running:
 * - `hosted`: the docs.page Next.js app.
 * - `static`: a self-hosted static export (no server routes).
 * - `server`: a self-hosted export served by `@docs.page/export-server`.
 */
export type RuntimeMode = "hosted" | "static" | "server";

export type RendererLinkProps = Omit<ComponentProps<"a">, "href"> & {
  href: string;
  prefetch?: boolean;
};

/** docs.page-specific pieces, provided only by the hosted app. */
export type HostedBranding = {
  /** URL of the generated social image for the given base64 params. */
  socialImageUrl: (params: string) => string;
  /** Fallback icon on the not-found page. */
  logoIconSrc: string;
  /** Footer credits (product and legal links). */
  FooterCredits: ComponentType<{ utmParams: string }>;
};

export type RendererScriptProps = {
  src?: string;
  id?: string;
  async?: boolean;
  defer?: boolean;
  dangerouslySetInnerHTML?: { __html: string };
  [key: string]: unknown;
};

/**
 * Everything framework- or deployment-specific that the renderer needs. The
 * hosted app provides a Next.js implementation; exports provide plain DOM ones.
 */
export type RendererAdapter = {
  runtimeMode: RuntimeMode;
  /** URL prefix for subpath hosting: "" or "/subpath" (no trailing slash). */
  basePath: string;
  /** Canonical origin for exports, without trailing slash. */
  siteUrl?: string;
  /** URL of the search worker script. Hosted lets the bundler resolve it. */
  searchWorkerUrl?: string;
  /** Path of the Ask AI endpoint. */
  agentApiPath: string;
  /** Hosted docs.page branding; undefined for exports. */
  hosted?: HostedBranding;
  /** Plausible `data-domain`. Undefined disables Plausible. */
  plausibleDomain?: string;
  Link: ComponentType<RendererLinkProps>;
  Head: ComponentType<{ children: ReactNode }>;
  Script: ComponentType<RendererScriptProps>;
  /** Optional route-change progress bar. */
  RouteProgress?: ComponentType;
  /** The Ask AI panel, or undefined when it is not available. */
  AgentPanel?: ComponentType;
  /** Current URL path + query + hash (a React hook). */
  useAsPath: () => string;
  /** Client-side navigation. */
  navigate: (href: string) => void;
  /** Resolve a docs-relative asset path (or external URL) to a usable URL. */
  resolveAssetSrc: (path: string) => string;
};

const RendererAdapterContext = createContext<RendererAdapter | null>(null);

export function RendererAdapterProvider({
  value,
  children,
}: {
  value: RendererAdapter;
  children: ReactNode;
}) {
  return (
    <RendererAdapterContext.Provider value={value}>
      {children}
    </RendererAdapterContext.Provider>
  );
}

export function useRendererAdapter(): RendererAdapter {
  const adapter = useContext(RendererAdapterContext);
  if (!adapter) {
    throw new Error(
      "useRendererAdapter must be used inside a <RendererAdapterProvider>.",
    );
  }
  return adapter;
}

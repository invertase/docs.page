import {
  type RendererAdapter,
  RendererAdapterProvider,
  type RendererLinkProps,
  type RendererScriptProps,
  type RuntimeMode,
} from "@docs.page/renderer/adapter";
import { Docs } from "@docs.page/renderer/components/docs";
import { Preset } from "@docs.page/renderer/components/preset";
import {
  DocPageContext,
  useDocPageContext,
} from "@docs.page/renderer/hooks/use-doc-page-context";
import type { DocPageProps } from "@docs.page/renderer/lib/types";
import { DocsShell } from "@docs.page/renderer/shell";
import {
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useSyncExternalStore,
} from "react";

/** Serialized into every exported page for hydration. */
export type ExportPagePayload = {
  props: DocPageProps;
  runtime: {
    mode: Exclude<RuntimeMode, "hosted">;
    basePath: string;
    siteUrl: string;
    /** Hashed asset file names, relative to `${basePath}/_assets/`. */
    assets: { worker: string };
  };
};

export const EXPORT_THEME_STORAGE_KEY = "theme";

export function exportThemeProps(props: DocPageProps) {
  return {
    attribute: "class" as const,
    defaultTheme: props.bundle.config.theme?.defaultTheme ?? "system",
    enableSystem: true,
  };
}

/**
 * Asset URLs for exports: external URLs are kept; docs-relative paths point at
 * the copied `docs/` files under `_assets/docs/`.
 */
export function resolveExportAssetSrc(basePath: string, value: string) {
  if (
    /^(?:https?:)?\/\//i.test(value) ||
    value.startsWith("data:") ||
    value.startsWith("blob:")
  ) {
    return value;
  }
  const normalized = value.replace(/^(?:\.\/)+/, "").replace(/^\/+/, "");
  return `${basePath}/_assets/docs/${normalized}`;
}

function ExportLink({ prefetch: _prefetch, ...props }: RendererLinkProps) {
  return <a {...props} />;
}

function subscribeToLocation(callback: () => void) {
  window.addEventListener("popstate", callback);
  return () => window.removeEventListener("popstate", callback);
}

const LazyAgentPanel = lazy(() =>
  import("@docs.page/renderer/components/agent/panel").then((module) => ({
    default: module.AgentPanel,
  })),
);

/** Loads the Ask AI panel only once the server reports it is available. */
function ExportAgentPanel() {
  const { meta } = useDocPageContext();
  if (!meta.hasAgent) {
    return null;
  }
  return (
    <Suspense fallback={null}>
      <LazyAgentPanel />
    </Suspense>
  );
}

export type HeadCollector = {
  head: ReactNode[];
  scripts: RendererScriptProps[];
};

export function createExportAdapter(
  payload: ExportPagePayload,
  collector?: HeadCollector,
): RendererAdapter {
  const { runtime, props } = payload;
  const serverPath = props.route.publicPathname;
  const isServer = Boolean(collector);

  const Head: ComponentType<{ children: ReactNode }> = ({ children }) => {
    collector?.head.push(children);
    return null;
  };

  const Script: ComponentType<RendererScriptProps> = (scriptProps) => {
    collector?.scripts.push(scriptProps);
    return null;
  };

  const useAsPath = () =>
    useSyncExternalStore(
      subscribeToLocation,
      () =>
        `${window.location.pathname}${window.location.search}${window.location.hash}`,
      () => serverPath,
    );

  let plausibleDomain: string | undefined;
  if (runtime.siteUrl) {
    plausibleDomain = new URL(runtime.siteUrl).hostname;
  }

  return {
    runtimeMode: runtime.mode,
    basePath: runtime.basePath,
    siteUrl: runtime.siteUrl || undefined,
    searchWorkerUrl: `${runtime.basePath}/_assets/${runtime.assets.worker}`,
    agentApiPath: `${runtime.basePath}/api/agent`,
    plausibleDomain,
    Link: ExportLink,
    Head,
    Script,
    AgentPanel: runtime.mode === "server" ? ExportAgentPanel : undefined,
    useAsPath: isServer ? () => serverPath : useAsPath,
    navigate: (href: string) => {
      window.location.assign(href);
    },
    resolveAssetSrc: (value: string) =>
      resolveExportAssetSrc(runtime.basePath, value),
  };
}

/** The full tree, identical for server rendering and hydration. */
export function ExportApp({
  props,
  adapter,
}: {
  props: DocPageProps;
  adapter: RendererAdapter;
}) {
  return (
    <RendererAdapterProvider value={adapter}>
      <DocsShell themeProps={exportThemeProps(props)}>
        <DocPageContext.Provider value={props}>
          <Docs />
          <Preset />
        </DocPageContext.Provider>
      </DocsShell>
    </RendererAdapterProvider>
  );
}

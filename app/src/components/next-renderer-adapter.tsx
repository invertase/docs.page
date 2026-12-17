import {
  type RendererAdapter,
  RendererAdapterProvider,
  type RendererLinkProps,
} from "@docs.page/renderer/adapter";
import { AgentPanel } from "@docs.page/renderer/components/agent/panel";
import { getAssetSrc } from "@docs.page/renderer/lib/docs-assets";
import type { DocsBundlePayload } from "@docs.page/renderer/lib/types";
import dynamic from "next/dynamic";
import Head from "next/head";
import NextLink from "next/link";
import Router, { useRouter } from "next/router";
import Script from "next/script";
import { type ReactNode, useMemo } from "react";
import { hostedBranding } from "@/components/hosted-branding";

const NProgress = dynamic(() => import("@/components/nprogress"), {
  ssr: false,
});

function NextAdapterLink({ prefetch, ...props }: RendererLinkProps) {
  // Pass `prefetch` through unchanged: doc links set their own default.
  return <NextLink {...props} prefetch={prefetch} />;
}

function useNextAsPath() {
  return useRouter().asPath;
}

function navigate(href: string) {
  void Router.push(href);
}

type AssetBundle = Pick<DocsBundlePayload, "source" | "baseBranch">;

/**
 * Renderer adapter for the hosted Next.js app. Pass the page bundle so assets
 * resolve against the repository; pages without a bundle (e.g. not-found) pass
 * `null`, which leaves asset paths unchanged.
 */
export function createNextRendererAdapter(
  bundle: AssetBundle | null,
): RendererAdapter {
  return {
    runtimeMode: "hosted",
    basePath: "",
    agentApiPath: "/api/agent",
    plausibleDomain: undefined,
    hosted: hostedBranding,
    Link: NextAdapterLink,
    Head,
    Script,
    RouteProgress: NProgress,
    AgentPanel,
    useAsPath: useNextAsPath,
    navigate,
    resolveAssetSrc: bundle
      ? (path: string) => getAssetSrc(bundle, path)
      : (path: string) => path,
  };
}

export function NextRendererAdapterProvider({
  bundle,
  children,
}: {
  bundle: AssetBundle | null;
  children: ReactNode;
}) {
  const source = bundle?.source;
  const baseBranch = bundle?.baseBranch;
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the fields asset resolution reads
  const adapter = useMemo(
    () =>
      createNextRendererAdapter(
        source && baseBranch !== undefined ? { source, baseBranch } : null,
      ),
    [source?.type, source?.owner, source?.repository, source?.ref, baseBranch],
  );

  return (
    <RendererAdapterProvider value={adapter}>
      {children}
    </RendererAdapterProvider>
  );
}

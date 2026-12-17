import { useMemo } from "react";
import { useRendererAdapter } from "../adapter";
import { resolveActiveTabId } from "../lib/docs-nav";
import {
  buildPublicPathname,
  extractDocPathFromPathname,
} from "../lib/docs-paths";
import { useDocPageContext } from "./use-doc-page-context";
import { useDocTabs } from "./use-doc-tabs";

export function useActiveTab(): string | undefined {
  const { bundle, route } = useDocPageContext();
  const asPath = useRendererAdapter().useAsPath();
  const tabs = useDocTabs();

  const liveRoute = useMemo(() => {
    const pathname = asPath.split("?")[0]?.split("#")[0] || "/";
    const docPath = extractDocPathFromPathname(pathname, route);

    if (docPath === route.docPath) {
      return route;
    }

    return {
      ...route,
      docPath,
      publicPathname: buildPublicPathname({
        requestMode: route.requestMode,
        owner: route.owner,
        repository: route.repository,
        ref: route.ref,
        docPath,
        basePath: route.basePath,
      }),
    };
  }, [asPath, route]);

  const activeTab = resolveActiveTabId(liveRoute, tabs, bundle.config.locales);
  return activeTab ?? undefined;
}

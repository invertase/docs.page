import { isDocHrefActive } from "../lib/docs-nav";
import { useDocHref } from "./use-doc-href";
import { useDocPageContext } from "./use-doc-page-context";

export function useDocHrefMeta(href: string) {
  const { bundle, route } = useDocPageContext();

  return {
    href: useDocHref(href),
    isActive: isDocHrefActive(route, href, bundle.config.locales),
  };
}

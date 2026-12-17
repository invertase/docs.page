import { getRouteLocale } from "../lib/docs-nav";
import { useDocPageContext } from "./use-doc-page-context";

export function useLocale(): string | undefined {
  const { bundle, route } = useDocPageContext();
  return getRouteLocale(route.docPath, bundle.config.locales);
}

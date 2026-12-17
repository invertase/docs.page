import { useRendererAdapter } from "../adapter";
import { isExternalLink } from "../lib/docs-links";
import { useDocPageContext } from "./use-doc-page-context";

export function useAssetSrc(path: string) {
  const { route } = useDocPageContext();
  const adapter = useRendererAdapter();

  if (isExternalLink(path)) {
    return path;
  }

  // TODO: Resolve local preview assets once the CLI websocket exposes file URLs.
  if (route.requestMode === "preview") {
    return "";
  }

  return adapter.resolveAssetSrc(path);
}

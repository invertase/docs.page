import { useEffect, useState } from "react";
import { useDocPageContext } from "./use-doc-page-context";

/**
 * The origin the docs are served from. Uses the server-provided origin when
 * known; exports built without a site URL fall back to the browser's origin
 * after mount (the first render stays identical to the server render).
 */
export function useRequestOrigin(): string {
  const { meta } = useDocPageContext();
  const [origin, setOrigin] = useState(meta.requestOrigin);

  useEffect(() => {
    if (!meta.requestOrigin) {
      setOrigin(window.location.origin);
    }
  }, [meta.requestOrigin]);

  return meta.requestOrigin || origin;
}

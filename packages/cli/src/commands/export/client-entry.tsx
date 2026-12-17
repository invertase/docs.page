/**
 * Browser entry for exported sites. Compiled at CLI build time into
 * `dist/export-assets/client-<hash>.js`; it hydrates the server-rendered page.
 */
import { setSearchWorkerUrl } from "@docs.page/renderer/lib/search-client";
import { useEffect, useMemo, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import {
  createExportAdapter,
  ExportApp,
  type ExportPagePayload,
} from "./adapter";

function readPayload(): ExportPagePayload {
  const element = document.getElementById("__DOCS_DATA__");
  if (!element?.textContent) {
    throw new Error("Missing __DOCS_DATA__");
  }
  return JSON.parse(element.textContent) as ExportPagePayload;
}

function ClientApp({ payload }: { payload: ExportPagePayload }) {
  const [props, setProps] = useState(payload.props);
  const adapter = useMemo(() => createExportAdapter(payload), [payload]);

  // Server mode: ask the export server whether Ask AI is configured. This runs
  // after hydration so the first render matches the server-rendered HTML.
  useEffect(() => {
    if (payload.runtime.mode !== "server") {
      return;
    }
    let cancelled = false;
    fetch(`${payload.runtime.basePath}/api/runtime`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((runtime: { hasAgent?: boolean } | null) => {
        if (!cancelled && runtime?.hasAgent) {
          setProps((current) => ({
            ...current,
            meta: { ...current.meta, hasAgent: true },
          }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [payload]);

  return <ExportApp props={props} adapter={adapter} />;
}

const payload = readPayload();
setSearchWorkerUrl(
  `${payload.runtime.basePath}/_assets/${payload.runtime.assets.worker}`,
);

const root = document.getElementById("root");
if (root) {
  hydrateRoot(root, <ClientApp payload={payload} />);
}

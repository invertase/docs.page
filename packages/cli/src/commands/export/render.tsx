import type { RendererScriptProps } from "@docs.page/renderer/adapter";
import { RendererAdapterProvider } from "@docs.page/renderer/adapter";
import { DocsNotFoundPage } from "@docs.page/renderer/components/docs-not-found";
import type { DocsBranding } from "@docs.page/renderer/lib/types";
import { DocsShell } from "@docs.page/renderer/shell";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import {
  createExportAdapter,
  ExportApp,
  type ExportPagePayload,
  type HeadCollector,
} from "./adapter";

/** JSON safe to embed in a `<script type="application/json">` element. */
export function safeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderScriptTag(props: RendererScriptProps): string {
  const {
    dangerouslySetInnerHTML,
    children: _children,
    ...attributes
  } = props as RendererScriptProps & { children?: unknown };
  const attrs = Object.entries(attributes)
    .filter(
      ([, value]) => value !== undefined && value !== null && value !== false,
    )
    .map(([name, value]) =>
      value === true ? name : `${name}="${escapeHtmlAttribute(String(value))}"`,
    )
    .join(" ");
  const body = dangerouslySetInnerHTML?.__html ?? "";
  return `<script${attrs ? ` ${attrs}` : ""}>${body.replace(/<\/script/gi, "<\\/script")}</script>`;
}

export type DocumentParts = {
  lang: string;
  basePath: string;
  /** Extra tags for <head> (fonts, stylesheets). */
  headExtras: string;
  clientScript: string;
};

export function renderPageHtml(
  payload: ExportPagePayload,
  parts: DocumentParts,
): string {
  const collector: HeadCollector = { head: [], scripts: [] };
  const adapter = createExportAdapter(payload, collector);
  const body = renderToString(
    <ExportApp props={payload.props} adapter={adapter} />,
  );
  const head = renderToStaticMarkup(<>{collector.head}</>);
  const scripts = collector.scripts.map(renderScriptTag).join("\n");

  return `<!doctype html>
<html lang="${escapeHtmlAttribute(parts.lang)}" data-docs-page class="h-full">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${head}
${parts.headExtras}
</head>
<body class="min-h-full flex flex-col">
<div id="root" class="flex min-h-full flex-1 flex-col">${body}</div>
<script id="__DOCS_DATA__" type="application/json">${safeJsonForScriptTag(payload)}</script>
<script type="module" src="${escapeHtmlAttribute(parts.clientScript)}"></script>
${scripts}
</body>
</html>
`;
}

/**
 * The 404 page. It is static (no hydration) and served from arbitrary paths,
 * so every URL in it is absolute.
 */
export function renderNotFoundHtml(args: {
  payload: ExportPagePayload;
  branding: DocsBranding;
  parts: Omit<DocumentParts, "clientScript">;
}): string {
  const collector: HeadCollector = { head: [], scripts: [] };
  const adapter = createExportAdapter(args.payload, collector);
  const body = renderToString(
    <RendererAdapterProvider value={adapter}>
      <DocsShell
        themeProps={{
          attribute: "class",
          defaultTheme:
            args.payload.props.bundle.config.theme?.defaultTheme ?? "system",
          enableSystem: true,
        }}
      >
        <DocsNotFoundPage branding={args.branding} />
      </DocsShell>
    </RendererAdapterProvider>,
  );
  const head = renderToStaticMarkup(<>{collector.head}</>);

  return `<!doctype html>
<html lang="${escapeHtmlAttribute(args.parts.lang)}" data-docs-page class="h-full">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${head}
${args.parts.headExtras}
</head>
<body class="min-h-full flex flex-col">
<div id="root" class="flex min-h-full flex-1 flex-col">${body}</div>
</body>
</html>
`;
}

/** A tiny page that sends visitors to `target`. */
export function renderRedirectHtml(target: string): string {
  const attr = escapeHtmlAttribute(target);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Redirecting…</title>
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${attr}">
<link rel="canonical" href="${attr}">
</head>
<body>
<p>Redirecting to <a href="${attr}">${attr}</a>…</p>
<script>location.replace(${safeJsonForScriptTag(target)});</script>
</body>
</html>
`;
}

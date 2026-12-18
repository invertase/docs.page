import fs from "node:fs";
import path from "node:path";
import { USER_ASSET_HEADERS } from "@docs.page/export-server/static";
import type { SidebarGroup } from "@docs.page/renderer/config/models/sidebar";
import {
  type Config,
  getFrontmatterRedirect,
  getRouteLocale,
  isExternalLink,
  matchConfigRedirect,
  resolveExportRedirectTarget,
  safeRedirectKey,
} from "@docs.page/renderer/core";
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublishingDocuments,
  buildRobotsTxt,
  buildSearchPayload,
  buildSitemapXml,
  type PublishingDocument,
} from "@docs.page/renderer/publishing";
import type { ExportPagePayload } from "./adapter";
import { sanitizeSvg } from "./asset-safety";
import type { AssetsManifest } from "./assets";
import {
  type ExportBundle,
  type ExportMode,
  type ExportPage,
  isReservedDocPath,
} from "./bundle";
import { renderFontTags } from "./fonts";
import {
  escapeHtmlAttribute,
  renderNotFoundHtml,
  renderPageHtml,
  renderRedirectHtml,
} from "./render";

export type StaticBuildOptions = {
  outDir: string;
  mode: ExportMode;
  assetsDir: string;
  manifest: AssetsManifest;
  googleFonts: boolean;
  /** Commit SHA of the exported source, when known. */
  sha: string | null;
  log: (message: string) => void;
};

export type StaticBuildResult = {
  pages: number;
  redirects: number;
  frontmatterRedirects: Record<string, string>;
  configRedirects: Record<string, string>;
  documents: PublishingDocument[];
};

/** Writes a file, refusing any path that would land outside `root`. */
export function createSafeWriter(root: string) {
  const resolvedRoot = path.resolve(root);
  return (relativePath: string, contents: string | Buffer) => {
    const target = path.resolve(resolvedRoot, relativePath);
    if (!target.startsWith(resolvedRoot + path.sep)) {
      throw new Error(
        `Refusing to write outside the output directory: ${relativePath}`,
      );
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  };
}

function pageHtmlPath(docPath: string) {
  return docPath ? `${docPath}/index.html` : "index.html";
}

function pageMarkdownPath(docPath: string) {
  return docPath ? `${docPath}.md` : "index.md";
}

function firstSidebarHref(config: Config): string | null {
  const groups: SidebarGroup[] = Array.isArray(config.sidebar)
    ? config.sidebar
    : (config.sidebar.default ?? []);

  const visit = (
    items: SidebarGroup["pages"] | SidebarGroup[],
  ): string | null => {
    for (const item of items) {
      if ("href" in item && item.href && !isExternalLink(item.href)) {
        return item.href;
      }
      if ("pages" in item) {
        const found = visit(item.pages);
        if (found) return found;
      }
    }
    return null;
  };

  return visit(groups);
}

function copyDir(from: string, to: string, skip: (rel: string) => boolean) {
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(from, full).split(path.sep).join("/");
      if (skip(rel)) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const target = path.join(to, rel);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(full, target);
      }
    }
  };
  walk(from);
}

export async function buildStaticSite(
  bundle: ExportBundle,
  sourceRoot: string,
  options: StaticBuildOptions,
): Promise<StaticBuildResult> {
  const { outDir, mode, manifest } = options;
  const write = createSafeWriter(outDir);
  const { basePath, siteUrl, config } = bundle;
  const assetUrl = (file: string) => `${basePath}/_assets/${file}`;

  const headExtras = [
    renderFontTags(config, { googleFonts: options.googleFonts }),
    `<link rel="stylesheet" href="${escapeHtmlAttribute(assetUrl("fa/fontawesome.min.css"))}">`,
    `<link rel="stylesheet" href="${escapeHtmlAttribute(assetUrl("fa/brands.min.css"))}">`,
    `<link rel="stylesheet" href="${escapeHtmlAttribute(assetUrl("fa/solid.min.css"))}">`,
    `<link rel="stylesheet" href="${escapeHtmlAttribute(assetUrl(manifest.styles))}">`,
  ].join("\n");

  const payloadFor = (page: ExportPage): ExportPagePayload => ({
    props: {
      kind: "doc",
      route: page.route,
      bundle: page.bundle,
      meta: {
        hasAgent: false,
        initialAgentPanelOpen: false,
        requestOrigin: siteUrl,
        publicPathRoute: {
          requestMode: "export",
          owner: page.route.owner,
          repository: page.route.repository,
          ref: null,
          basePath,
        },
      },
    },
    runtime: {
      mode,
      basePath,
      siteUrl,
      assets: { worker: manifest.worker },
    },
  });

  // Redirects (validated: the exported repository may be untrusted).
  const frontmatterRedirects: Record<string, string> = {};
  const configRedirects: Record<string, string> = {};
  const pagePaths = new Set(bundle.pages.map((page) => page.docPath));

  for (const page of bundle.pages) {
    const raw = getFrontmatterRedirect(page.bundle.frontmatter);
    if (!raw) continue;
    const target = resolveExportRedirectTarget(raw, basePath);
    if (target) {
      frontmatterRedirects[page.docPath] = target;
    } else {
      options.log(
        `Skipping unsafe redirect in docs/${page.relativeFile}: ${JSON.stringify(raw)}`,
      );
    }
  }

  for (const key of Object.keys(config.redirects ?? {})) {
    const safeKey = safeRedirectKey(key);
    if (safeKey === null) {
      options.log(`Skipping unsafe redirect key ${JSON.stringify(key)}.`);
      continue;
    }
    if (pagePaths.has(safeKey) || safeKey in configRedirects) {
      continue;
    }
    if (isReservedDocPath(safeKey, mode)) {
      options.log(
        `Skipping redirect ${JSON.stringify(key)}: that path is used by the export itself.`,
      );
      continue;
    }
    const raw = matchConfigRedirect(safeKey, config.redirects);
    if (!raw) continue;
    const target = resolveExportRedirectTarget(raw, basePath);
    if (target) {
      configRedirects[safeKey] = target;
    } else {
      options.log(
        `Skipping unsafe redirect target for ${JSON.stringify(key)}.`,
      );
    }
  }

  // Pages.
  let rendered = 0;
  for (const page of bundle.pages) {
    write(pageMarkdownPath(page.docPath), page.rawMarkdown);
    const redirect = frontmatterRedirects[page.docPath];
    if (redirect) {
      write(pageHtmlPath(page.docPath), renderRedirectHtml(redirect));
      continue;
    }
    const html = renderPageHtml(payloadFor(page), {
      lang: getRouteLocale(page.docPath, config.locales) ?? "en",
      basePath,
      headExtras,
      clientScript: assetUrl(manifest.client),
    });
    write(pageHtmlPath(page.docPath), html);
    rendered++;
  }

  if (mode === "static") {
    for (const [from, target] of Object.entries(configRedirects)) {
      write(pageHtmlPath(from), renderRedirectHtml(target));
    }
  }

  // 404 page.
  const referencePage =
    bundle.pages.find((page) => page.docPath === "") ?? bundle.pages[0];
  if (referencePage) {
    write(
      "404.html",
      renderNotFoundHtml({
        payload: payloadFor(referencePage),
        branding: {
          name: config.name,
          logo: { light: config.logo?.light, dark: config.logo?.dark },
        },
        parts: { lang: "en", basePath, headExtras },
      }),
    );
  }

  if (!pagePaths.has("")) {
    const href = firstSidebarHref(config);
    const target = href ? resolveExportRedirectTarget(href, basePath) : null;
    if (target) {
      options.log(`No docs/index page; / redirects to ${target}.`);
      write("index.html", renderRedirectHtml(target));
    } else {
      options.log("No docs/index page; / shows the not-found page.");
      fs.copyFileSync(
        path.join(outDir, "404.html"),
        path.join(outDir, "index.html"),
      );
    }
  }

  // Assets: prebuilt browser assets, then the repository's own files.
  const omitted = new Set<string>();
  const kept = new Set<string>();
  const features = [
    { files: manifest.featureChunks.agent, used: mode === "server" },
    { files: manifest.featureChunks.mermaid, used: bundle.hasMermaid },
  ];
  for (const feature of features) {
    for (const file of feature.files) {
      (feature.used ? kept : omitted).add(file);
    }
  }
  for (const file of kept) omitted.delete(file);
  copyDir(
    options.assetsDir,
    path.join(outDir, "_assets"),
    (rel) => rel === "assets-manifest.json" || omitted.has(rel),
  );

  const docsDir = path.join(sourceRoot, "docs");
  for (const rel of bundle.assets) {
    const file = path.join(docsDir, rel);
    if (/\.svg$/i.test(rel)) {
      // Publish the rebuilt SVG, i.e. exactly what was checked.
      const svg = sanitizeSvg(fs.readFileSync(file, "utf8"));
      if (svg === null) {
        throw new Error(`docs/${rel} failed the SVG check`);
      }
      write(`_assets/docs/${rel}`, svg);
    } else {
      write(`_assets/docs/${rel}`, fs.readFileSync(file));
    }
  }

  // Search, llms.txt, sitemap, robots.
  const sources = new Map<string, string>();
  const files = bundle.pages
    .filter((page) => !frontmatterRedirects[page.docPath])
    .map((page) => {
      sources.set(page.relativeFile, page.rawMarkdown);
      return { path: page.docPath || "index", sourcePath: page.relativeFile };
    });
  const documents = buildPublishingDocuments(files, sources);

  write(
    "search.json",
    JSON.stringify(
      buildSearchPayload(documents, {
        resolvedRef: referencePage?.bundle.ref ?? "HEAD",
        resolvedSha: options.sha ?? "local",
        truncated: false,
        fileCount: documents.length,
      }),
    ),
  );

  const pathFor = (document: PublishingDocument) => {
    const docPath = document.path === "index" ? "" : document.path;
    return docPath ? `${basePath}/${docPath}` : basePath || "/";
  };
  const hrefFor = (document: PublishingDocument) =>
    `${siteUrl}${pathFor(document)}`;
  const siteTitle = config.name?.trim() || "Documentation";
  const siteDescription =
    config.description?.trim() || `Documentation for ${siteTitle}.`;

  write(
    "llms.txt",
    buildLlmsTxt({ siteTitle, siteDescription, documents, hrefFor }),
  );
  write(
    "llms-full.txt",
    buildLlmsFullTxt({ siteTitle, siteDescription, documents, hrefFor }),
  );

  if (siteUrl) {
    write(
      "sitemap.xml",
      await buildSitemapXml({
        hostname: siteUrl,
        items: documents.map((document) => ({
          url: pathFor(document),
          priority: document.path === "index" ? 1 : 0.8,
        })),
      }),
    );
  } else {
    options.log("Skipping sitemap.xml (requires --site-url).");
  }

  write(
    "robots.txt",
    buildRobotsTxt({
      sitemapUrl: siteUrl ? `${siteUrl}${basePath}/sitemap.xml` : undefined,
      noindex: config.seo?.noindex === true,
    }),
  );

  // Host config files (Netlify / Cloudflare Pages). They match paths from the
  // deploy root, which only lines up with the site's URLs without a base path.
  if (mode === "static" && basePath) {
    options.log(
      "Skipping _headers and _redirects: they only apply when the site is served from the root of its domain.",
    );
  } else if (mode === "static") {
    const headerLines = ["/_assets/docs/*"];
    for (const [name, value] of Object.entries(USER_ASSET_HEADERS)) {
      headerLines.push(`  ${name}: ${value}`);
    }
    write("_headers", `${headerLines.join("\n")}\n`);

    const redirectLines = Object.entries(configRedirects)
      .filter(([from, target]) => !/\s/.test(from) && !/\s/.test(target))
      .map(([from, target]) => `/${from} ${target} 302`);
    if (redirectLines.length > 0) {
      write("_redirects", `${redirectLines.join("\n")}\n`);
    }
  }

  return {
    pages: rendered,
    redirects:
      Object.keys(frontmatterRedirects).length +
      Object.keys(configRedirects).length,
    frontmatterRedirects,
    configRedirects,
    documents,
  };
}

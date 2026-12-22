import type { GetServerSideProps, InferGetServerSidePropsType } from "next";

import { Docs } from "@/components/docs";
import {
  DocsBundleErrorCard,
  DocsDebug,
  DocsDebugDetails,
} from "@/components/docs-debug";
import { DocsNotFoundPage } from "@/components/docs-not-found";
import { Homepage } from "@/components/homepage";
import { SiteNotFoundPage } from "@/components/homepage/not-found";
import { Preset } from "@/components/preset";
import { DocPageContext } from "@/hooks/use-doc-page-context";
import {
  buildAgentMarkdownResponse,
  readFrontmatter,
} from "@/lib/agent-docs-index";
import { getAgentPanelCookieName } from "@/lib/agent-panel-state";
import {
  buildDocsBundleApiPath,
  isDocsBundleNotFoundResponse,
  loadDocsBundleFromApi,
} from "@/lib/docs-bundle-api";
import {
  resolveCanonicalUrl,
  resolvePublicDocsPublishingContext,
} from "@/lib/docs-canonical";
import { getDeploymentOrigin } from "@/lib/docs-environment";
import { InvalidDocPathError, normalizeDocPath } from "@/lib/docs-paths";
import {
  resolveFrontmatterRedirectDestination,
  resolveNotFoundRedirectDestination,
} from "@/lib/docs-redirect";
import { isRawDocRequestPath, resolveRawDocsRoute } from "@/lib/docs-routing";
import {
  DOCS_PAGE_VARY,
  incomingHttpHeadersToWebHeaders,
  prefersMarkdown,
} from "@/lib/incoming-http-headers";
import { getPostHogClient, readVisitorHeaders, visitorId } from "@/lib/posthog";
import type {
  DocPageProps,
  ErrorPageProps,
  HomePageProps,
  NotFoundPageProps,
  PageProps,
  SiteNotFoundPageProps,
} from "@/lib/types";
import { utmProperties, utmQueryString } from "@/lib/utm";
import {
  DOCS_HTML_CACHE_HEADERS,
  RAW_DOC_CACHE_HEADERS,
  setDocsCacheHeaders,
} from "@/proxy";
import {
  createAgentSession,
  createAgentSessionCookies,
  getAgentCsrfCookiePath,
  parseCookies,
} from "@/server/agent/session";

const RESERVED_FALLTHROUGH_SEGMENTS = new Set(["_next", "api", ".well-known"]);

function isInternalFallthroughRequest(chunks: string[]) {
  const firstSegment = chunks[0];

  return (
    firstSegment === "favicon.ico" ||
    (firstSegment ? RESERVED_FALLTHROUGH_SEGMENTS.has(firstSegment) : false)
  );
}

export const getServerSideProps = (async ({ params, req, res, query }) => {
  const isDebug = query.debug !== undefined;
  const raw = params?.path;
  const chunks = raw ? (Array.isArray(raw) ? raw : [raw]) : [];
  const requestUrl = new URL(req.url ?? "/", "http://docs.page");

  if (chunks.length === 0) {
    const requestHeaders = incomingHttpHeadersToWebHeaders(req.headers);
    const { ip, userAgent } = readVisitorHeaders(requestHeaders);

    getPostHogClient()?.capture({
      distinctId: visitorId(ip, userAgent, new Date()),
      event: "homepage:page_view",
      properties: {
        ...utmProperties(requestUrl),
        $raw_user_agent: userAgent,
        $process_person_profile: false,
      },
    });

    return {
      props: {
        kind: "home" as const,
        // The CTAs point at `/get-started`, which reads utm params off its own
        // request URL — so forward them onto the links to keep an ad flight's
        // attribution attached to the click.
        utmQuery: utmQueryString(requestUrl),
      } satisfies HomePageProps,
    };
  }

  if (isInternalFallthroughRequest(chunks)) {
    return {
      notFound: true,
    };
  }

  // Single-segment paths are not valid docs routes (`/owner/repo/...`).
  // Do not return `{ notFound: true }`: with a mixed App + Pages tree, Next.js
  // 16 serves the App Router builtin 404 instead of `pages/404.tsx`. Render
  // the site 404 from this catch-all (same pattern as docs misses) and set 404.
  if (chunks.length === 1) {
    res.statusCode = 404;

    if (isDebug) {
      return {
        props: {
          kind: "notFound" as const,
          notFound: {
            debug: {
              pathChunks: chunks,
              error: {
                code: 404,
                message:
                  "Incomplete docs route. Expected /owner/repository/...",
              },
            },
          },
        } satisfies NotFoundPageProps,
      };
    }

    return {
      props: {
        kind: "siteNotFound" as const,
      } satisfies SiteNotFoundPageProps,
    };
  }

  const [owner, repo, ...path] = chunks;
  const requestHeaders = incomingHttpHeadersToWebHeaders(req.headers);
  const isRawRequest = isRawDocRequestPath(requestUrl.pathname);

  if (isRawRequest) {
    const route = resolveRawDocsRoute({
      owner,
      repoSegment: repo,
      path,
      headers: requestHeaders,
    });
    const [{ getRawDocSource }, { BundlerError }] = await Promise.all([
      import("@/server/docs/raw"),
      import("@/server/docs/bundle"),
    ]);

    try {
      const source = await getRawDocSource({
        owner: route.owner,
        repository: route.repository,
        ref: route.ref ?? undefined,
        path: route.docPath,
      });

      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      setDocsCacheHeaders(res, RAW_DOC_CACHE_HEADERS);
      res.statusCode = 200;
      res.end(source.content);

      return {
        props: {
          kind: "raw" as const,
        },
      };
    } catch (error) {
      if (error instanceof BundlerError) {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        setDocsCacheHeaders(res, RAW_DOC_CACHE_HEADERS);
        res.statusCode = error.code;
        res.end(error.message);

        return {
          props: {
            kind: "raw" as const,
          },
        };
      }

      throw error;
    }
  }

  const {
    route: resolvedRoute,
    customDomain,
    origin: requestOrigin,
    pathRoute: publicPathRoute,
  } = await resolvePublicDocsPublishingContext({
    owner,
    repoSegment: repo,
    path,
    headers: requestHeaders,
  });
  const route = {
    ...resolvedRoute,
    canonicalUrl: resolveCanonicalUrl(resolvedRoute, customDomain),
  };
  const csrfCookiePath = getAgentCsrfCookiePath(route);
  const cookies = parseCookies(req.headers.cookie);
  const panelCookieName = getAgentPanelCookieName(
    route.owner,
    route.repository,
  );
  const initialAgentPanelOpen = cookies[panelCookieName] === "1";

  const bundleApiPath = buildDocsBundleApiPath(route);
  const loadBundle = () =>
    loadDocsBundleFromApi(getDeploymentOrigin() + bundleApiPath, {
      owner: route.owner,
      repository: route.repository,
      ref: route.ref,
      path: route.docPath || "index",
    });

  // Client-side navigations fetch `/_next/data/*.json`, which must stay JSON
  // whatever the headers say: markdown in the body would leave a blank page.
  if (
    !requestUrl.pathname.startsWith("/_next/") &&
    prefersMarkdown(requestHeaders)
  ) {
    const [{ getRawDocSource }, { BundlerError, ERROR_CODES }] =
      await Promise.all([
        import("@/server/docs/raw"),
        import("@/server/docs/bundle"),
      ]);

    try {
      const source = await getRawDocSource({
        owner: route.owner,
        repository: route.repository,
        ref: route.ref ?? undefined,
        path: route.docPath || "index",
      });

      const redirectDestination = await resolveFrontmatterRedirectDestination(
        route,
        { frontmatter: readFrontmatter(source.content) },
      );

      if (redirectDestination) {
        res.setHeader("Vary", DOCS_PAGE_VARY);
        setDocsCacheHeaders(res, DOCS_HTML_CACHE_HEADERS);

        return {
          redirect: {
            destination: redirectDestination,
            permanent: false,
          },
        };
      }

      try {
        const agentMarkdown = buildAgentMarkdownResponse({
          content: source.content,
          route: publicPathRoute,
          origin: requestOrigin,
        });

        for (const [name, value] of Object.entries(agentMarkdown.headers)) {
          res.setHeader(name, value);
        }
        setDocsCacheHeaders(res, RAW_DOC_CACHE_HEADERS);
        res.statusCode = 200;
        res.end(agentMarkdown.body);
      } catch (error) {
        console.error("Failed to decorate agent markdown response", error);
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.setHeader("Vary", DOCS_PAGE_VARY);
        setDocsCacheHeaders(res, RAW_DOC_CACHE_HEADERS);
        res.statusCode = 200;
        res.end(source.content);
      }

      return {
        props: {
          kind: "raw" as const,
        },
      };
    } catch (error) {
      if (error instanceof BundlerError) {
        res.setHeader("Vary", DOCS_PAGE_VARY);
        setDocsCacheHeaders(res, RAW_DOC_CACHE_HEADERS);

        // The raw lookup never loads the site config, so ask the bundle API
        // whether `redirects` forwards this missing page.
        const configRedirectDestination =
          error.name === ERROR_CODES.FILE_NOT_FOUND
            ? await resolveNotFoundRedirectDestination(
                route,
                await loadBundle(),
              )
            : null;

        if (configRedirectDestination) {
          return {
            redirect: {
              destination: configRedirectDestination,
              permanent: false,
            },
          };
        }

        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.statusCode = error.code;
        res.end(error.message);

        return {
          props: {
            kind: "raw" as const,
          },
        };
      }

      throw error;
    }
  }

  res.setHeader("Vary", DOCS_PAGE_VARY);
  setDocsCacheHeaders(res, DOCS_HTML_CACHE_HEADERS);

  const requestedDocPath = route.docPath || "index";
  try {
    normalizeDocPath(requestedDocPath);
  } catch (error) {
    if (error instanceof InvalidDocPathError) {
      res.statusCode = 400;

      return {
        props: {
          kind: "notFound" as const,
          notFound: {
            description: error.message,
          },
        } satisfies NotFoundPageProps,
      };
    }

    throw error;
  }

  const bundleResult = await loadBundle();

  if (bundleResult.kind === "internal") {
    res.statusCode =
      bundleResult.status >= 400 && bundleResult.status <= 599
        ? bundleResult.status
        : 502;

    return {
      props: {
        kind: "error" as const,
        error: {
          name: bundleResult.error.name,
          message: bundleResult.error.message,
        },
      } satisfies ErrorPageProps,
    };
  }

  if (bundleResult.kind === "error") {
    const { payload: errorResponse, error } = bundleResult;

    if (
      isDocsBundleNotFoundResponse(errorResponse) ||
      error.name === "INVALID_DOC_PATH"
    ) {
      // A deleted `.mdx` surfaces here as a 404. The bundler already fetched the
      // config blob in the same GraphQL query and parsed it onto the error
      // payload, so honour any config-level `redirects` (e.g. an old URL pointing
      // at its new home) without a second round-trip.
      // Api-style routes (mcp / llms.txt / sitemap.xml / robots.txt / search.json
      // / og) live in the App Router (`app/api/...`) and never reach this Pages
      // Router catch-all, so they are excluded by construction.
      const configRedirectDestination =
        await resolveNotFoundRedirectDestination(route, bundleResult);

      if (configRedirectDestination) {
        return {
          redirect: {
            destination: configRedirectDestination,
            permanent: false,
          },
        };
      }

      console.warn({
        name: error.name ?? "DOCS_NOT_FOUND",
        code: errorResponse.code,
        source: error.source,
        message: error.message,
        details: {
          owner: route.owner,
          repository: route.repository,
          ref: route.ref,
          path: route.docPath || "index",
          reason: "user-visible-not-found",
        },
      });

      res.statusCode =
        error.name === "INVALID_DOC_PATH" &&
        typeof errorResponse.code === "number"
          ? errorResponse.code
          : 404;

      return {
        props: {
          kind: "notFound" as const,
          notFound: {
            description: error.message,
            ...(error.source ? { source: error.source } : {}),
            ...(error.branding ? { branding: error.branding } : {}),
            ...(isDebug
              ? {
                  debug: {
                    route,
                    bundleApiPath,
                    error: {
                      code: errorResponse.code,
                      message: error.message,
                      ...(error.source ? { source: error.source } : {}),
                    },
                  },
                }
              : {}),
          },
        } satisfies NotFoundPageProps,
      };
    }

    getPostHogClient()?.capture({
      distinctId: `${owner}/${repo}`,
      event: "docs:page_fail",
      properties: {
        owner,
        repository: repo,
        error_message: error.message,
        $process_person_profile: false,
      },
    });

    res.statusCode =
      bundleResult.status >= 400 && bundleResult.status <= 599
        ? bundleResult.status
        : 500;

    return {
      props: {
        kind: "error" as const,
        error: {
          name: error.name ?? "BundleError",
          message: error.message,
          ...(error.source ? { source: error.source } : {}),
        },
      } satisfies ErrorPageProps,
    };
  }

  const successResponse = bundleResult.payload;

  const redirectDestination = await resolveFrontmatterRedirectDestination(
    route,
    successResponse.bundle,
  );

  if (redirectDestination) {
    return {
      redirect: {
        destination: redirectDestination,
        permanent: false,
      },
    };
  }

  if (!isDebug && successResponse.hasAgent) {
    const session = await createAgentSession({
      owner: route.owner,
      repo: route.repository,
    });

    res.setHeader(
      "Set-Cookie",
      createAgentSessionCookies(
        session.token,
        session.csrfToken,
        csrfCookiePath,
      ),
    );
  }

  const { ip, userAgent } = readVisitorHeaders(requestHeaders);

  getPostHogClient()?.capture({
    distinctId: visitorId(ip, userAgent, new Date()),
    event: "docs:page_view",
    properties: {
      ...utmProperties(requestUrl),
      owner: route.owner,
      repository: route.repository,
      ref: route.ref ?? null,
      path: route.docPath ?? null,
      has_agent: successResponse.hasAgent,
      // Raw UA lets PostHog's own bot/traffic classification engage on these
      // server-side events (its SQL functions and $virt_* properties read
      // $raw_user_agent), so our numbers reconcile with PostHog web analytics.
      $raw_user_agent: userAgent,
      $process_person_profile: false,
    },
  });

  return {
    props: {
      kind: isDebug ? ("debug" as const) : ("doc" as const),
      route,
      bundle: successResponse.bundle,
      meta: {
        hasAgent: successResponse.hasAgent,
        initialAgentPanelOpen,
        requestOrigin,
        publicPathRoute,
      },
    } satisfies DocPageProps,
  };
}) satisfies GetServerSideProps<PageProps>;

export default function RepoDocsCatchAllPage(
  props: InferGetServerSidePropsType<typeof getServerSideProps>,
) {
  if (props.kind === "raw") {
    return null;
  }

  if (props.kind === "home") {
    return <Homepage utmQuery={props.utmQuery} />;
  }

  if (props.kind === "siteNotFound") {
    return <SiteNotFoundPage />;
  }

  if (props.kind === "notFound") {
    const { debug, ...notFound } = props.notFound;

    if (debug) {
      return <DocsDebugDetails {...debug} />;
    }

    return <DocsNotFoundPage {...notFound} />;
  }

  if (props.kind === "error") {
    return <DocsBundleErrorCard error={props.error} />;
  }

  if (props.kind !== "doc" && props.kind !== "debug") {
    return null;
  }

  if (!props.bundle?.config) {
    return null;
  }

  return (
    <>
      <DocPageContext.Provider value={props}>
        {props.kind === "debug" ? <DocsDebug /> : <Docs />}
        <Preset />
      </DocPageContext.Provider>
    </>
  );
}

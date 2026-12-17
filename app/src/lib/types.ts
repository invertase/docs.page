import type { DocsNotFoundContent } from "@docs.page/renderer/components/docs-not-found";
import type { DocPageProps } from "@docs.page/renderer/lib/types";
import type { DocsDebugDetailsProps } from "@/components/docs-debug";

export type { DocPageProps } from "@docs.page/renderer/lib/types";

export type DocsNotFoundPageData = DocsNotFoundContent & {
  debug?: DocsDebugDetailsProps;
};

export type ErrorPageProps = {
  kind: "error";
  error: {
    name: string;
    message: string;
    source?: string;
  };
};

export type RawPageProps = {
  kind: "raw";
};

export type HomePageProps = {
  kind: "home";
  /** Recognised utm params of the inbound request, re-encoded for the CTA links. */
  utmQuery: string;
};

export type SiteNotFoundPageProps = {
  kind: "siteNotFound";
};

export type NotFoundPageProps = {
  kind: "notFound";
  notFound: DocsNotFoundPageData;
};

export type PageProps =
  | DocPageProps
  | ErrorPageProps
  | NotFoundPageProps
  | SiteNotFoundPageProps
  | RawPageProps
  | HomePageProps;

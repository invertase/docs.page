import { buildRobotsTxt } from "@docs.page/renderer/publishing";

export function buildDocsRepoRobotsTxt(args: {
  sitemapUrl: string;
  noindex: boolean;
}): string {
  return buildRobotsTxt(args);
}

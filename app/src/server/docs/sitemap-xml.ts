import { buildSitemapXml } from "@docs.page/renderer/publishing";
import { resolvePublicDocsPublishingContext } from "@/lib/docs-canonical";
import { buildPublicPathname } from "@/lib/docs-paths";
import { resolveDocsRoute } from "@/lib/docs-routing";
import type { GitHubDocFile } from "@/server/github/tree";

function docFileToPathSegments(file: GitHubDocFile): string[] | undefined {
  if (!file.path || file.path === "index") {
    return undefined;
  }

  return file.path.split("/").filter(Boolean);
}

export async function buildDocsRepoSitemapXml(args: {
  owner: string;
  repoSegment: string;
  headers: Headers;
  files: GitHubDocFile[];
}): Promise<string> {
  const { owner, repoSegment, headers, files } = args;
  const { origin: hostname, pathRoute } =
    await resolvePublicDocsPublishingContext({
      owner,
      repoSegment,
      headers,
    });

  const items = files.map((file) => {
    const route = resolveDocsRoute({
      owner,
      repoSegment,
      path: docFileToPathSegments(file),
      headers,
    });

    const pathname =
      buildPublicPathname({
        requestMode: pathRoute.requestMode,
        owner: pathRoute.owner,
        repository: pathRoute.repository,
        ref: pathRoute.ref,
        docPath: route.docPath,
      }) || "/";
    const priority = file.path === "index" ? 1 : 0.8;

    return {
      url: pathname,
      priority,
    };
  });

  return buildSitemapXml({ hostname, items });
}

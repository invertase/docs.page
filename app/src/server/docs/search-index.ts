import {
  buildSearchPayload,
  type DocsFlexSearchJson,
} from "@docs.page/renderer/publishing";
import { buildDocsSourceDataset } from "@/server/docs/source-dataset";
import type { GitHubDocFileList } from "@/server/github/tree";

export type {
  DocsFlexSearchDoc,
  DocsFlexSearchJson,
} from "@docs.page/renderer/publishing";

async function buildFlexSearchPayload(
  docList: GitHubDocFileList,
): Promise<DocsFlexSearchJson> {
  const dataset = await buildDocsSourceDataset(docList);
  return buildSearchPayload(dataset.documents, dataset.meta);
}

export function emptyDocsFlexSearchPayload(
  docList: GitHubDocFileList,
): DocsFlexSearchJson {
  return {
    version: 4,
    documents: [],
    meta: {
      resolvedRef: docList.resolvedRef,
      resolvedSha: docList.resolvedSha,
      truncated: docList.truncated,
      fileCount: 0,
    },
  };
}

export async function buildDocsFlexSearchIndex(
  docList: GitHubDocFileList,
): Promise<DocsFlexSearchJson> {
  return buildFlexSearchPayload(docList);
}

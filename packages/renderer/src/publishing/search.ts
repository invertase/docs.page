import type { PublishingDocument } from "./documents";

export type DocsFlexSearchDoc = {
  path: string;
  title: string;
  content: string;
};

export type DocsFlexSearchJson = {
  version: 4;
  documents: DocsFlexSearchDoc[];
  meta: {
    resolvedRef: string;
    resolvedSha: string;
    truncated: boolean;
    fileCount: number;
  };
};

/** The `search.json` payload consumed by the search worker. */
export function buildSearchPayload(
  documents: Pick<PublishingDocument, "path" | "title" | "searchContent">[],
  meta: DocsFlexSearchJson["meta"],
): DocsFlexSearchJson {
  return {
    version: 4,
    documents: documents.map((document) => ({
      path: document.path,
      title: document.title,
      content: document.searchContent,
    })),
    meta,
  };
}

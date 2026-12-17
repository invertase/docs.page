import {
  buildPublishingDocuments,
  type PublishingDocument,
} from "@docs.page/renderer/publishing";
import { type Config, defaultConfig, parseConfig } from "@/server/config";
import { getGitHubFileSourcesBatch } from "@/server/github/contents";
import type { GitHubDocFileList } from "@/server/github/tree";

export type DocsSourceDatasetDocument = PublishingDocument;

export type DocsSourceDataset = {
  documents: DocsSourceDatasetDocument[];
  meta: {
    resolvedRef: string;
    resolvedSha: string;
    truncated: boolean;
    fileCount: number;
  };
};

export function emptyDocsSourceDataset(
  docList: GitHubDocFileList,
): DocsSourceDataset {
  return {
    documents: [],
    meta: {
      resolvedRef: docList.resolvedRef,
      resolvedSha: docList.resolvedSha,
      truncated: docList.truncated,
      fileCount: 0,
    },
  };
}

export async function buildDocsSourceDataset(
  docList: GitHubDocFileList,
): Promise<DocsSourceDataset> {
  const paths = docList.files.map((file) => file.sourcePath);
  const blobs = await getGitHubFileSourcesBatch({
    owner: docList.source.owner,
    repository: docList.source.repository,
    resolvedSha: docList.resolvedSha,
    paths,
  });

  const documents = buildPublishingDocuments(docList.files, blobs);

  return {
    documents,
    meta: {
      resolvedRef: docList.resolvedRef,
      resolvedSha: docList.resolvedSha,
      truncated: docList.truncated,
      fileCount: documents.length,
    },
  };
}

export async function loadDocsConfigForResolvedSha(args: {
  owner: string;
  repository: string;
  resolvedSha: string;
}): Promise<Config> {
  const blobs = await getGitHubFileSourcesBatch({
    owner: args.owner,
    repository: args.repository,
    resolvedSha: args.resolvedSha,
    paths: ["docs.json", "docs.yaml"],
  });

  try {
    return parseConfig({
      json: blobs.get("docs.json"),
      yaml: blobs.get("docs.yaml"),
    });
  } catch {
    return defaultConfig;
  }
}

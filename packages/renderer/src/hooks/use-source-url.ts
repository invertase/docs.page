import { useDocPageContext } from "./use-doc-page-context";

/** GitHub "edit this page" URL, or null when the docs have no repository. */
export function useSourceUrl(): string | null {
  const ctx = useDocPageContext();

  if (ctx.route.requestMode === "preview") {
    return "#";
  }

  const source = ctx.bundle.source;

  if (!source.owner || !source.repository) {
    return null;
  }

  // Exports of a pull request don't know the head branch to edit.
  if (ctx.bundle.filePath && source.type === "PR") {
    return null;
  }

  const editRef =
    (source.type === "branch" || source.type === "PR") &&
    source.ref &&
    source.ref !== "HEAD"
      ? source.ref
      : ctx.bundle.baseBranch;

  const filePath = ctx.bundle.filePath ?? `docs/${ctx.bundle.path}.mdx`;

  return [
    "https://github.com/",
    source.owner,
    "/",
    source.repository,
    "/edit/",
    editRef,
    "/",
    filePath,
  ].join("");
}

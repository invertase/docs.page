import type { PublishingDocument } from "./documents";

type LlmsArgs = {
  siteTitle: string;
  siteDescription: string;
  documents: PublishingDocument[];
  /** Absolute (or base-path relative) URL of a document's page. */
  hrefFor: (document: PublishingDocument) => string;
};

function sanitizeMdLinkLabel(text: string) {
  return text.replace(/[[\]]/g, "");
}

function header({ siteTitle, siteDescription }: LlmsArgs) {
  return [`# ${siteTitle}`, "", siteDescription, "", "## Docs", ""];
}

/** `llms.txt`: a linked index of every page. */
export function buildLlmsTxt(args: LlmsArgs): string {
  const lines = header(args);

  for (const document of args.documents) {
    const href = args.hrefFor(document);
    const label = sanitizeMdLinkLabel(document.title);
    lines.push(
      document.description
        ? `- [${label}](${href}): ${document.description}`
        : `- [${label}](${href})`,
    );
  }

  return lines.join("\n");
}

/** `llms-full.txt`: every page's markdown inline. */
export function buildLlmsFullTxt(args: LlmsArgs): string {
  const lines = header(args);

  for (const document of args.documents) {
    const href = args.hrefFor(document);
    const label = sanitizeMdLinkLabel(document.title);

    lines.push(`### ${label}`);
    lines.push("");
    lines.push(`Source: ${href}`);
    lines.push("");
    lines.push("```mdx");
    lines.push(document.content.trimEnd());
    lines.push("```");
    lines.push("");
  }

  return lines.join("\n");
}

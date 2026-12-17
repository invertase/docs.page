import { Readable } from "node:stream";
import { SitemapStream, streamToPromise } from "sitemap";

export type SitemapItem = {
  /** Pathname relative to `hostname`. */
  url: string;
  priority: number;
};

export async function buildSitemapXml(args: {
  hostname: string;
  items: SitemapItem[];
}): Promise<string> {
  const items = args.items.map((item) => ({
    url: item.url,
    changefreq: "weekly" as const,
    priority: item.priority,
  }));

  const stream = new SitemapStream({ hostname: args.hostname });
  const xmlBuffer = await streamToPromise(Readable.from(items).pipe(stream));

  return xmlBuffer.toString();
}

export function buildRobotsTxt(args: {
  /** Absolute sitemap URL, or undefined to omit the Sitemap line. */
  sitemapUrl: string | undefined;
  noindex: boolean;
}): string {
  const { sitemapUrl, noindex } = args;
  const lines = ["User-agent: *"];

  if (noindex) {
    lines.push("Disallow: /");
  } else {
    lines.push("Allow: /");
    if (sitemapUrl) {
      lines.push("");
      lines.push(`Sitemap: ${sitemapUrl}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

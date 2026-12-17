import { describe, expect, test } from "bun:test";
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildPublishingDocuments,
  buildRobotsTxt,
  buildSearchPayload,
  buildSitemapXml,
} from "./index";

const sources = new Map<string, string | undefined>([
  [
    "docs/index.mdx",
    "---\ntitle: Home\ndescription: Welcome home.\n---\n\n# Ignored\n\nHello **world**.\r\n",
  ],
  [
    "docs/guide/intro.mdx",
    "# Intro [x]\n\nFirst paragraph with a [link](/a) and `code`.\n\n```js\nconst a = 1;\n```\n",
  ],
  ["docs/guide.mdx", "Plain page without heading."],
  ["docs/empty.mdx", "---\ntitle: Empty\n---\n\n   \n"],
  ["docs/missing.mdx", undefined],
  ["docs/z/10.mdx", "# Ten"],
  ["docs/z/9.mdx", "# Nine"],
]);

const files = [
  { path: "z/10", sourcePath: "docs/z/10.mdx" },
  { path: "guide/intro", sourcePath: "docs/guide/intro.mdx" },
  { path: "index", sourcePath: "docs/index.mdx" },
  { path: "empty", sourcePath: "docs/empty.mdx" },
  { path: "missing", sourcePath: "docs/missing.mdx" },
  { path: "guide", sourcePath: "docs/guide.mdx" },
  { path: "z/9", sourcePath: "docs/z/9.mdx" },
];

const documents = buildPublishingDocuments(files, sources);

describe("buildPublishingDocuments", () => {
  test("orders by depth then natural name and skips empty pages", () => {
    expect(documents.map((d) => d.path)).toEqual([
      "index",
      "guide",
      "guide/intro",
      "z/9",
      "z/10",
    ]);
  });

  test("extracts titles, descriptions and search text", () => {
    expect(documents).toMatchSnapshot();
  });
});

describe("outputs", () => {
  const hrefFor = (d: { path: string }) =>
    `https://example.com/docs${d.path === "index" ? "" : `/${d.path}`}`;

  test("search payload", () => {
    expect(
      buildSearchPayload(documents, {
        resolvedRef: "main",
        resolvedSha: "abc",
        truncated: false,
        fileCount: documents.length,
      }),
    ).toMatchSnapshot();
  });

  test("llms.txt", () => {
    expect(
      buildLlmsTxt({
        siteTitle: "Site",
        siteDescription: "About the site.",
        documents,
        hrefFor,
      }),
    ).toMatchSnapshot();
  });

  test("llms-full.txt", () => {
    expect(
      buildLlmsFullTxt({
        siteTitle: "Site",
        siteDescription: "About the site.",
        documents,
        hrefFor,
      }),
    ).toMatchSnapshot();
  });

  test("sitemap.xml", async () => {
    expect(
      await buildSitemapXml({
        hostname: "https://example.com",
        items: [
          { url: "/docs", priority: 1 },
          { url: "/docs/guide", priority: 0.8 },
        ],
      }),
    ).toMatchSnapshot();
  });

  test("robots.txt", () => {
    expect(
      buildRobotsTxt({
        sitemapUrl: "https://example.com/sitemap.xml",
        noindex: false,
      }),
    ).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n",
    );
    expect(buildRobotsTxt({ sitemapUrl: undefined, noindex: false })).toBe(
      "User-agent: *\nAllow: /\n",
    );
    expect(buildRobotsTxt({ sitemapUrl: "x", noindex: true })).toBe(
      "User-agent: *\nDisallow: /\n",
    );
  });
});

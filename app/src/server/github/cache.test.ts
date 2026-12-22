import { beforeEach, describe, expect, mock, test } from "bun:test";

const store = new Map<string, unknown>();

mock.module("@/server/redis", () => ({
  getCache: async () => ({
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, entry: unknown) => {
      store.set(key, entry);
    },
    acquireLock: async () => true,
  }),
}));

const {
  getNegativeDocsFileCache,
  hasNegativeRawDocFileCache,
  putNegativeDocsFileCache,
  putNegativeRawDocFileCache,
} = await import("./cache");

const PAGE = ["invertase", "docs.page", undefined, "index"] as const;

describe("not-found file caches", () => {
  beforeEach(() => store.clear());

  test("a raw miss does not hide the config from rendered pages", async () => {
    await putNegativeRawDocFileCache(...PAGE);

    expect(await hasNegativeRawDocFileCache(...PAGE)).toBe(true);
    expect(await getNegativeDocsFileCache(...PAGE)).toBeUndefined();
  });

  test("a rendered-page miss keeps its config and leaves raw lookups alone", async () => {
    const config = { redirects: { "/": "/overview" } };
    await putNegativeDocsFileCache(...PAGE, { config });

    expect((await getNegativeDocsFileCache(...PAGE))?.config).toEqual(config);
    expect(await hasNegativeRawDocFileCache(...PAGE)).toBe(false);
  });
});

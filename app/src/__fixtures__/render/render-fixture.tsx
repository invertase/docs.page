/**
 * Test-only helpers that render the hosted docs page tree to static HTML so the
 * output can be locked with snapshots. `next/*` modules are replaced with
 * lightweight stand-ins that still surface the props that matter (head tags,
 * link prefetch, script attributes), so a refactor that changes any of them
 * shows up as a snapshot diff.
 */
import { mock } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";

mock.module("@/lib/fonts", () => ({ fonts: {} }));

mock.module("next/head", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <next-head>{children}</next-head>
  ),
}));

mock.module("next/link", () => ({
  default: ({
    href,
    prefetch,
    children,
    ...rest
  }: {
    href: string;
    prefetch?: boolean;
    children?: ReactNode;
  }) => (
    <a
      href={href}
      data-next-link=""
      data-prefetch={prefetch === undefined ? "default" : String(prefetch)}
      {...rest}
    >
      {children}
    </a>
  ),
}));

mock.module("next/script", () => ({
  default: ({
    dangerouslySetInnerHTML,
    ...rest
  }: {
    dangerouslySetInnerHTML?: { __html: string };
  }) => (
    <next-script
      {...rest}
      data-inline={dangerouslySetInnerHTML ? "true" : undefined}
    />
  ),
}));

let currentAsPath = "/";

mock.module("next/router", () => {
  const router = {
    get asPath() {
      return currentAsPath;
    },
    get pathname() {
      return currentAsPath.split("?")[0];
    },
    query: {},
    push: async () => true,
    replace: async () => true,
    prefetch: async () => undefined,
    events: { on() {}, off() {}, emit() {} },
  };
  return { default: router, useRouter: () => router };
});

mock.module("next/dynamic", () => ({
  default: () => () => null,
}));

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "next-head": { children?: ReactNode };
      "next-script": Record<string, unknown>;
    }
  }
}

export function setAsPath(asPath: string) {
  currentAsPath = asPath;
}

const fixtureDir = import.meta.dir;

export function readFixture(name: string) {
  return readFileSync(join(fixtureDir, name), "utf8");
}

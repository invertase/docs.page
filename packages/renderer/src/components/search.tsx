"use client";

import { RiSearch2Line } from "@remixicon/react";
import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useDocPageContext } from "../hooks/use-doc-page-context";
import { getSearchIndexPathname } from "../lib/docs-paths";
import { prewarmSearch } from "../lib/search-client";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";

// Only rendered once opened, so it never affects server-rendered markup.
const SearchDialog = lazy(() => import("./search-dialog"));

export function Search() {
  const { route } = useDocPageContext();
  const searchUrl = useMemo(() => getSearchIndexPathname(route), [route]);
  const [open, setOpen] = useState(false);
  const isPreview = route.requestMode === "preview";

  const warm = useCallback(() => prewarmSearch(searchUrl), [searchUrl]);

  useHotkeys(
    "mod+k",
    (event) => {
      event.preventDefault();
      warm();
      setOpen((open) => !open);
    },
    { enableOnFormTags: true },
  );

  if (isPreview) {
    return null;
  }

  return (
    <>
      <div>
        <Button
          variant="outline"
          aria-label="Search"
          className="gap-2"
          onClick={() => setOpen(!open)}
        >
          <RiSearch2Line />
          <span className="hidden md:inline">Search</span>
          <Kbd className="hidden md:block h-[17px]">⌘K</Kbd>
        </Button>
      </div>
      {open ? (
        <Suspense fallback={null}>
          <SearchDialog
            open={open}
            onOpenChange={setOpen}
            searchUrl={searchUrl}
          />
        </Suspense>
      ) : null}
    </>
  );
}

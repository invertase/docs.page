import type { AppProps } from "next/app";
import { ThemeProvider } from "next-themes";
import { useState } from "react";
import "@/styles/globals.css";
import "streamdown/styles.css";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SetSiteThemeContext } from "@/hooks/use-site-theme";
import { fonts } from "@/lib/fonts";
import {
  getSiteThemeProviderOptions,
  type SiteThemeProviderOptions,
} from "@/lib/site-theme";
import { cn } from "@/lib/utils";

const fontVariableClasses = Object.values(fonts).map((font) => font.variable);

export default function App({ Component, pageProps }: AppProps) {
  // Client-only pages (local preview) have no server props and report their
  // site config through `SetSiteThemeContext` instead.
  const [clientSiteThemeOptions, setClientSiteThemeOptions] =
    useState<SiteThemeProviderOptions>();

  // Only doc pages carry a site `bundle`; the homepage and site-level error
  // pages get no options and keep the platform defaults.
  const siteThemeOptions =
    clientSiteThemeOptions ??
    getSiteThemeProviderOptions(pageProps?.bundle?.config);

  return (
    <SetSiteThemeContext.Provider value={setClientSiteThemeOptions}>
      <ThemeProvider attribute="class" {...siteThemeOptions}>
        <TooltipProvider>
          <SidebarProvider className="w-full">
            <div
              className={cn(
                "flex min-h-svh w-full flex-1 flex-col items-stretch overflow-x-clip font-sans",
                fontVariableClasses,
              )}
            >
              <Component {...pageProps} />
            </div>
          </SidebarProvider>
        </TooltipProvider>
      </ThemeProvider>
    </SetSiteThemeContext.Provider>
  );
}

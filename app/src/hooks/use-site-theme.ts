import { createContext, useContext, useEffect } from "react";
import {
  getSiteThemeProviderOptions,
  type SiteThemeConfig,
  type SiteThemeProviderOptions,
} from "@/lib/site-theme";

/**
 * Lets client-only pages (local preview) hand their site config to the
 * `ThemeProvider` in `_app.tsx`, which otherwise only sees server-rendered
 * `pageProps`.
 */
export const SetSiteThemeContext = createContext<
  ((options: SiteThemeProviderOptions | undefined) => void) | undefined
>(undefined);

export function useSiteThemeConfig(config: SiteThemeConfig | null | undefined) {
  const setSiteTheme = useContext(SetSiteThemeContext);
  const forcedTheme = config?.theme?.forcedTheme;
  const defaultTheme = config?.theme?.defaultTheme;

  useEffect(() => {
    if (!setSiteTheme) {
      return;
    }

    setSiteTheme(
      getSiteThemeProviderOptions({ theme: { forcedTheme, defaultTheme } }),
    );

    return () => setSiteTheme(undefined);
  }, [setSiteTheme, forcedTheme, defaultTheme]);
}

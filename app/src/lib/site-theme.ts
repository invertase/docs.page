import type { Config } from "@/server/config";

type ThemeMode = "light" | "dark";

/** The subset of `docs.json` that controls light/dark mode and the header toggle. */
export type SiteThemeConfig = {
  theme?: Pick<Partial<Config["theme"]>, "defaultTheme" | "forcedTheme">;
  header?: Pick<Partial<Config["header"]>, "showThemeToggle">;
};

export type SiteThemeProviderOptions = {
  defaultTheme?: ThemeMode;
  forcedTheme?: ThemeMode;
};

/**
 * Maps a site's `docs.json` to `next-themes` provider props.
 *
 * - `theme.forcedTheme` locks the site to one mode, ignoring both
 *   `theme.defaultTheme` and any mode the reader saved earlier.
 * - `theme.defaultTheme` sets the starting mode for readers with no saved
 *   choice. When it is omitted, the provider keeps its default and follows the
 *   reader's operating system setting.
 */
export function getSiteThemeProviderOptions(
  config: SiteThemeConfig | null | undefined,
): SiteThemeProviderOptions {
  const forcedTheme = config?.theme?.forcedTheme;

  if (forcedTheme) {
    return { forcedTheme };
  }

  const defaultTheme = config?.theme?.defaultTheme;

  return defaultTheme ? { defaultTheme } : {};
}

/**
 * Whether the header renders the light/dark toggle. A forced theme always
 * hides it, since switching modes would have no effect.
 */
export function shouldShowThemeToggle(
  config: SiteThemeConfig | null | undefined,
): boolean {
  if (config?.theme?.forcedTheme) {
    return false;
  }

  return config?.header?.showThemeToggle !== false;
}

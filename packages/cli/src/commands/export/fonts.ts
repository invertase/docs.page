import { type Config, FONTS, type FontKey } from "@docs.page/renderer/core";
import { escapeHtmlAttribute } from "./render";

/**
 * Fonts an exported page needs, mirroring the hosted app: JetBrains Mono for
 * code always, plus any fonts referenced by the theme preset. Without a preset
 * the sans font is the system stack.
 */
export function collectFontKeys(config: Config): FontKey[] {
  const keys = new Set<FontKey>(["jetbrains-mono"]);
  const preset = config.theme?.preset as
    | { build?: { fontSans?: string; fontHeading?: string } }
    | undefined;

  for (const value of [preset?.build?.fontSans, preset?.build?.fontHeading]) {
    for (const match of String(value ?? "").matchAll(
      /var\(--font-([a-z0-9-]+)\)/g,
    )) {
      const key = match[1] as FontKey;
      if (key in FONTS) {
        keys.add(key);
      }
    }
  }

  return [...keys];
}

export function renderFontTags(
  config: Config,
  options: { googleFonts: boolean },
): string {
  const keys = collectFontKeys(config);
  const variables = keys
    .map((key) => {
      const font = FONTS[key];
      return `--font-${key}: '${font.family}', ${font.fallback};`;
    })
    .join(" ");

  const tags = [`<style>:root { ${variables} }</style>`];

  if (options.googleFonts) {
    const families = keys
      .map((key) => {
        const family = FONTS[key].family.replace(/ /g, "+");
        // Instrument Serif only ships a regular weight.
        const weights =
          key === "instrument-serif" ? "" : ":wght@400;500;600;700";
        return `family=${family}${weights}`;
      })
      .join("&");
    const href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
    tags.unshift(
      '<link rel="preconnect" href="https://fonts.googleapis.com">',
      '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
      `<link rel="stylesheet" href="${escapeHtmlAttribute(href)}">`,
    );
  }

  return tags.join("\n");
}

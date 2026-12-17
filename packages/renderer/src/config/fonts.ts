/**
 * Font metadata shared by the hosted app and exported sites.
 *
 * The hosted app loads these through `next/font/google` (`app/src/lib/fonts.ts`);
 * that module only works inside the Next.js bundler, so anything that needs the
 * list of font keys (e.g. the theme preset mapping) reads it from here instead.
 * A test keeps both lists in sync.
 */
export type FontMeta = {
  /** Google Fonts family name. */
  family: string;
  /** Generic CSS fallback. */
  fallback: "sans-serif" | "serif" | "monospace";
};

export const FONTS = {
  lexend: { family: "Lexend", fallback: "sans-serif" },
  geist: { family: "Geist", fallback: "sans-serif" },
  inter: { family: "Inter", fallback: "sans-serif" },
  "noto-sans": { family: "Noto Sans", fallback: "sans-serif" },
  "nunito-sans": { family: "Nunito Sans", fallback: "sans-serif" },
  figtree: { family: "Figtree", fallback: "sans-serif" },
  roboto: { family: "Roboto", fallback: "sans-serif" },
  raleway: { family: "Raleway", fallback: "sans-serif" },
  "dm-sans": { family: "DM Sans", fallback: "sans-serif" },
  "public-sans": { family: "Public Sans", fallback: "sans-serif" },
  outfit: { family: "Outfit", fallback: "sans-serif" },
  oxanium: { family: "Oxanium", fallback: "sans-serif" },
  manrope: { family: "Manrope", fallback: "sans-serif" },
  "space-grotesk": { family: "Space Grotesk", fallback: "sans-serif" },
  montserrat: { family: "Montserrat", fallback: "sans-serif" },
  "ibm-plex-sans": { family: "IBM Plex Sans", fallback: "sans-serif" },
  "source-sans-3": { family: "Source Sans 3", fallback: "sans-serif" },
  "instrument-sans": { family: "Instrument Sans", fallback: "sans-serif" },
  "jetbrains-mono": { family: "JetBrains Mono", fallback: "monospace" },
  "geist-mono": { family: "Geist Mono", fallback: "monospace" },
  "noto-serif": { family: "Noto Serif", fallback: "serif" },
  "roboto-slab": { family: "Roboto Slab", fallback: "serif" },
  merriweather: { family: "Merriweather", fallback: "serif" },
  lora: { family: "Lora", fallback: "serif" },
  "playfair-display": { family: "Playfair Display", fallback: "serif" },
  "eb-garamond": { family: "EB Garamond", fallback: "serif" },
  "instrument-serif": { family: "Instrument Serif", fallback: "serif" },
} as const satisfies Record<string, FontMeta>;

export type FontKey = keyof typeof FONTS;

export const FONT_KEYS = Object.keys(FONTS) as FontKey[];

export type PaletteKey = "corporate_blue" | "natural_earth" | "creative_pulse";

export type PaletteToken =
  | "primary"
  | "primaryStrong"
  | "accent"
  | "secondary"
  | "background"
  | "surface"
  | "text"
  | "textMuted"
  | "border"
  | "onPrimary"
  | "onAccent";

export type Palette = {
  key: PaletteKey;
  label: string;
  tokens: Record<PaletteToken, string>;
};

export const PALETTES: Record<PaletteKey, Palette> = {
  corporate_blue: {
    key: "corporate_blue",
    label: "Azul corporativo",
    tokens: {
      primary: "#174A7E",
      primaryStrong: "#0D3158",
      accent: "#2F6FED",
      secondary: "#B9D7F2",
      background: "#F4F7FB",
      surface: "#FFFFFF",
      text: "#142337",
      textMuted: "#5E6B7A",
      border: "#D8E0EA",
      onPrimary: "#FFFFFF",
      onAccent: "#FFFFFF",
    },
  },
  natural_earth: {
    key: "natural_earth",
    label: "Tierra natural",
    tokens: {
      primary: "#365B45",
      primaryStrong: "#284536",
      accent: "#9C4F34",
      secondary: "#E4D7C6",
      background: "#F5F0E8",
      surface: "#FFFDFC",
      text: "#2A211C",
      textMuted: "#6C625B",
      border: "#D8CABA",
      onPrimary: "#FFFFFF",
      onAccent: "#FFFFFF",
    },
  },
  creative_pulse: {
    key: "creative_pulse",
    label: "Pulso creativo",
    tokens: {
      primary: "#4C1D95",
      primaryStrong: "#351267",
      accent: "#F26B4A",
      secondary: "#A7D8F0",
      background: "#F7F4FC",
      surface: "#FFFFFF",
      text: "#171525",
      textMuted: "#665F73",
      border: "#DDD6E8",
      onPrimary: "#FFFFFF",
      onAccent: "#171525",
    },
  },
};

export const PALETTE_KEYS = Object.keys(PALETTES) as PaletteKey[];

/** CSS custom properties (`--web-primary-strong`, ...) for a palette. */
export function paletteCssVars(palette: Palette): Record<`--web-${string}`, string> {
  return Object.fromEntries(
    Object.entries(palette.tokens).map(([token, hex]) => [
      `--web-${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`,
      hex,
    ]),
  ) as Record<`--web-${string}`, string>;
}

/** The only foreground/background pairs templates may use, with the WCAG kind they must satisfy (text 4.5:1, ui 3:1). */
export const COLOR_ROLE_PAIRS: {
  fg: PaletteToken;
  bg: PaletteToken;
  kind: "text" | "ui";
  use: string;
}[] = [
  { fg: "text", bg: "background", kind: "text", use: "body text on page" },
  { fg: "text", bg: "surface", kind: "text", use: "body text on cards" },
  { fg: "text", bg: "secondary", kind: "text", use: "body text on secondary bands" },
  { fg: "textMuted", bg: "background", kind: "text", use: "muted text on page" },
  { fg: "textMuted", bg: "surface", kind: "text", use: "muted text on cards" },
  { fg: "primary", bg: "background", kind: "text", use: "link on page" },
  { fg: "primary", bg: "surface", kind: "text", use: "link on cards" },
  { fg: "onPrimary", bg: "primary", kind: "text", use: "text on primary button" },
  { fg: "onPrimary", bg: "primaryStrong", kind: "text", use: "text on dark band" },
  { fg: "onAccent", bg: "accent", kind: "text", use: "text on accent button" },
  { fg: "secondary", bg: "primaryStrong", kind: "text", use: "secondary text on dark band" },
  { fg: "textMuted", bg: "surface", kind: "ui", use: "form field boundary" },
  { fg: "primary", bg: "background", kind: "ui", use: "focus ring on page" },
  { fg: "primary", bg: "surface", kind: "ui", use: "focus ring on cards" },
  { fg: "primary", bg: "secondary", kind: "ui", use: "focus ring on secondary bands" },
  { fg: "onPrimary", bg: "primaryStrong", kind: "ui", use: "focus ring on dark" },
];

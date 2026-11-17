// Shared class lists of the product template. Colours come only from the palette CSS variables.

// The reference's single soft shadow, used only under the hero product image (never on chrome).
export const PRODUCT_IMAGE_SHADOW = "0 5px 30px rgb(0 0 0 / 0.22)";

export type Tone = "background" | "surface" | "dark";

// Tile-local roles, so sections render the same markup on light and dark tiles:
// --web-tile-muted is textMuted on light / secondary on dark; --web-tile-link is primary on light / onPrimary on dark.
export const lightRoles =
  "text-[var(--web-text)] [--web-tile-muted:var(--web-text-muted)] [--web-tile-link:var(--web-primary)] [--web-focus:var(--web-primary)]";

const darkRoles =
  "text-[var(--web-on-primary)] [--web-tile-muted:var(--web-secondary)] [--web-tile-link:var(--web-on-primary)] [--web-focus:var(--web-on-primary)]";

// Full-bleed tiles with no radius; the colour change between tiles is the divider.
export const TONES: Record<Tone, string> = {
  background: `bg-[var(--web-background)] ${lightRoles}`,
  surface: `bg-[var(--web-surface)] ${lightRoles}`,
  dark: `bg-[var(--web-primary-strong)] ${darkRoles}`,
};

export const tile = "py-12 md:py-20";

// Text-heavy content is centred at ~980px; grids get a wider frame.
export const container = "mx-auto w-full max-w-[980px] px-5 md:px-8";

export const wideContainer = "mx-auto w-full max-w-[1200px] px-5 md:px-8";

const heading = "font-semibold tracking-[-0.01em]";

export const h1 = `${heading} text-[40px] leading-[1.1] md:text-[56px] md:leading-[1.07]`;

export const h2 = `${heading} text-[34px] leading-[1.12] md:text-[40px] md:leading-[1.1]`;

export const h3 = `${heading} text-[28px] leading-[1.14] md:text-[34px] md:leading-[1.18]`;

export const lead = "text-[21px] leading-[1.38] md:text-[24px] md:leading-[1.33]";

export const body = "text-[17px] leading-[1.47]";

export const muted = "text-[var(--web-tile-muted)]";

const pill =
  "inline-flex min-h-[44px] items-center justify-center rounded-[999px] px-[22px] py-[11px] text-[17px] leading-[1.18]";

export const pillPrimary = `${pill} bg-[var(--web-primary)] text-[var(--web-on-primary)] hover:bg-[var(--web-primary-strong)]`;

// Ghost pill: outline and text in the tile's link role.
export const pillOutline = `${pill} border border-[var(--web-tile-link)] text-[var(--web-tile-link)] hover:underline`;

export const textLink = "text-[var(--web-tile-link)] underline underline-offset-4 hover:no-underline";

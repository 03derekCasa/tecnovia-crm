// Shared class lists of the campaign template. Colours come only from the palette CSS variables.
// Breakpoints: mobile < md (768px) <= tablet < lg (1024px) <= desktop.

// Wide content frame with gutters that grow with the viewport.
export const container = "mx-auto w-full max-w-[1440px] px-4 md:px-8 lg:px-12";

// Vertical rhythm between sections and inside filled bands: 24 / 32 / 48 px.
export const rhythmGap = "gap-6 md:gap-8 lg:gap-12";
export const rhythmPadding = "py-6 md:py-8 lg:py-12";
export const rhythmBottom = "pb-6 md:pb-8 lg:pb-12";

// Dark band: onPrimary text and the focus ring switches to onPrimary (onPrimary/primaryStrong pair).
export const darkBand =
  "bg-[var(--web-primary-strong)] text-[var(--web-on-primary)] [--web-focus:var(--web-on-primary)]";

// The display tier (Bebas Neue) is reserved for the hero headline; it is the only uppercase text.
export const display =
  "font-[family-name:var(--web-font-display)] text-[48px] font-normal uppercase leading-[0.9] tracking-[-0.005em] md:text-[64px] lg:text-[96px]";

// Everything else is Inter, with a deliberate jump from 32px headings to 16px text.
export const h2 = "text-[24px] font-medium leading-[1.2] md:text-[32px]";

export const h3 = "text-[16px] font-medium leading-[1.75]";

export const body = "text-[16px] leading-[1.5]";

export const muted = "text-[var(--web-text-muted)]";

const pill =
  "inline-flex min-h-[48px] items-center justify-center rounded-[999px] px-8 py-3 text-[16px] font-medium leading-[1.5]";

// Primary action on light sections.
export const pillPrimary = `${pill} bg-[var(--web-primary)] text-[var(--web-on-primary)] hover:bg-[var(--web-primary-strong)]`;

// On-image pill: surface fill with a text label, readable over any photo or dark band.
export const pillOnImage = `${pill} bg-[var(--web-surface)] text-[var(--web-text)] hover:underline`;

// Ghost pill on a dark band: onPrimary outline and label.
export const pillOnDark = `${pill} border border-[var(--web-on-primary)] text-[var(--web-on-primary)] hover:underline`;

export const textLink = "font-medium text-[var(--web-primary)] underline underline-offset-4 hover:no-underline";

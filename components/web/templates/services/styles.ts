// Shared class lists of the services template. Colours come only from the palette CSS variables.

export const container = "mx-auto w-full max-w-[1200px] px-4 md:px-8";

export const band = "py-16 md:py-24";

// Dark band: light text, and the focus ring switches to onPrimary (onPrimary/primaryStrong pair).
export const darkBand =
  "bg-[var(--web-primary-strong)] text-[var(--web-on-primary)] [--web-focus:var(--web-on-primary)]";

export const h2 = "text-[28px] font-bold leading-[36px] md:text-[36px] md:leading-[44px]";

export const h3 = "text-[20px] font-bold leading-[28px] md:text-[24px] md:leading-[32px]";

export const lead = "text-[18px] leading-[28px] text-[var(--web-text-muted)]";

export const body = "text-[16px] leading-[24px] text-[var(--web-text-muted)]";

export const card = "rounded-[16px] bg-[var(--web-surface)]";

const pill =
  "inline-flex min-h-[44px] items-center justify-center rounded-[999px] px-5 py-2.5 text-[16px] font-medium leading-[20px]";

export const pillPrimary = `${pill} bg-[var(--web-primary)] text-[var(--web-on-primary)] hover:bg-[var(--web-primary-strong)]`;

export const pillSecondary = `${pill} border border-[var(--web-text-muted)] bg-[var(--web-surface)] text-[var(--web-text)] hover:bg-[var(--web-background)]`;

export const textLink = "font-medium text-[var(--web-primary)] underline underline-offset-4 hover:no-underline";

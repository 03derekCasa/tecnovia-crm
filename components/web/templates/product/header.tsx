import { clsx } from "clsx";
import { SiteHeader, type SiteHeaderClasses } from "../shared/site-header";
import type { SectionProps } from "../shared/types";
import { lightRoles, wideContainer } from "./styles";

const smallPill =
  "inline-flex min-h-[44px] items-center justify-center rounded-[999px] px-4 text-[14px] leading-[20px]";

// Minimal bar: no border and no shadow; its surface colour against the hero background is the divider.
// Menu links use the `text` role (spec section 7).
const classes: SiteHeaderClasses = {
  bar: clsx("sticky top-0 z-20 bg-[var(--web-surface)]", lightRoles),
  container: wideContainer,
  row: "flex min-h-[56px] items-center justify-between gap-6",
  brand: "text-[17px] font-semibold leading-[24px] tracking-[-0.01em]",
  desktopNav: "gap-6",
  link: "text-[14px] leading-[20px] underline-offset-4 hover:underline",
  mobileLink: "block py-3 text-[17px] leading-[24px]",
  cta: `${smallPill} bg-[var(--web-primary)] text-[var(--web-on-primary)] hover:bg-[var(--web-primary-strong)]`,
  toggle: `${smallPill} border border-[var(--web-text-muted)]`,
  panel: "bg-[var(--web-surface)]",
};

export function Header(props: SectionProps<"header">) {
  return <SiteHeader {...props} classes={classes} />;
}

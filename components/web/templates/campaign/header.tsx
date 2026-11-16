import { SiteHeader, type SiteHeaderClasses } from "../shared/site-header";
import type { SectionProps } from "../shared/types";
import { container } from "./styles";

const smallPill =
  "inline-flex min-h-[44px] items-center justify-center rounded-[999px] px-5 text-[14px] font-medium leading-[1.5]";

// Compact bar on the page background with a decorative hairline below; menu links use the `text` role.
const classes: SiteHeaderClasses = {
  bar: "sticky top-0 z-20 border-b border-[var(--web-border)] bg-[var(--web-background)] text-[var(--web-text)]",
  container,
  row: "flex min-h-[56px] items-center justify-between gap-6",
  brand: "text-[16px] font-semibold leading-[1.5]",
  desktopNav: "gap-6",
  link: "text-[16px] font-medium leading-[1.5] underline-offset-4 hover:underline",
  mobileLink: "block py-3 text-[16px] font-medium leading-[1.5]",
  cta: `${smallPill} bg-[var(--web-primary)] text-[var(--web-on-primary)] hover:bg-[var(--web-primary-strong)]`,
  toggle: `${smallPill} border border-[var(--web-text-muted)]`,
  panel: "border-b border-[var(--web-border)] bg-[var(--web-background)]",
};

export function Header(props: SectionProps<"header">) {
  return <SiteHeader {...props} classes={classes} />;
}

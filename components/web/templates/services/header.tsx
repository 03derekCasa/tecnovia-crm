import { SiteHeader, type SiteHeaderClasses } from "../shared/site-header";
import type { SectionProps } from "../shared/types";
import { container, pillPrimary, pillSecondary } from "./styles";

const classes: SiteHeaderClasses = {
  bar: "sticky top-0 z-20 border-b border-[var(--web-border)] bg-[var(--web-surface)] text-[var(--web-text)]",
  container,
  row: "flex min-h-[72px] items-center justify-between gap-6",
  brand: "text-[20px] font-bold leading-[28px]",
  desktopNav: "gap-8",
  link: "text-[16px] font-medium leading-[20px] underline-offset-4 hover:underline",
  mobileLink: "block py-3 text-[18px] font-medium leading-[24px]",
  cta: pillPrimary,
  toggle: pillSecondary,
  panel: "border-b border-[var(--web-border)] bg-[var(--web-surface)]",
};

export function Header(props: SectionProps<"header">) {
  return <SiteHeader {...props} classes={classes} />;
}

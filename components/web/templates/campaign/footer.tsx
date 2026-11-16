import { clsx } from "clsx";
import { SiteFooterContent, type SiteFooterClasses } from "../shared/site-footer";
import type { SectionProps } from "../shared/types";
import { container, muted } from "./styles";

// Page background under a single decorative hairline; link list in the `text` role, muted fine print.
const classes: SiteFooterClasses = {
  container,
  row: "flex flex-col gap-6 md:flex-row md:items-start md:justify-between",
  text: clsx(muted, "max-w-[480px] text-[14px] leading-[1.5]"),
  linkList: "flex flex-wrap gap-x-6 gap-y-2",
  link: "text-[14px] font-medium leading-[2] underline-offset-4 hover:underline",
  legal: clsx(muted, "mt-6 border-t border-[var(--web-border)] pt-6 text-[12px] leading-[1.5]"),
};

export function Footer({ section, anchor, ctx }: SectionProps<"footer">) {
  return (
    <footer id={anchor} className="border-t border-[var(--web-border)] py-8 lg:py-12">
      <SiteFooterContent section={section} ctx={ctx} classes={classes} />
    </footer>
  );
}

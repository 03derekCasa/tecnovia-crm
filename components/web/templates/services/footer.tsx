import { clsx } from "clsx";
import { SiteFooterContent, type SiteFooterClasses } from "../shared/site-footer";
import type { SectionProps } from "../shared/types";
import { container, darkBand } from "./styles";

const classes: SiteFooterClasses = {
  container,
  row: "flex flex-col gap-8 md:flex-row md:items-start md:justify-between",
  text: "max-w-[480px] text-[16px] leading-[24px]",
  linkList: "flex flex-wrap gap-x-6 gap-y-3",
  link: "text-[16px] leading-[24px] underline underline-offset-4 hover:no-underline",
  legal: "mt-10 border-t border-[var(--web-secondary)] pt-6 text-[14px] leading-[20px] text-[var(--web-secondary)]",
};

export function Footer({ section, anchor, ctx }: SectionProps<"footer">) {
  return (
    <footer id={anchor} className={clsx(darkBand, "py-12 md:py-16")}>
      <SiteFooterContent section={section} ctx={ctx} classes={classes} />
    </footer>
  );
}

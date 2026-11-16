import { clsx } from "clsx";
import { SiteFooterContent, type SiteFooterClasses } from "../shared/site-footer";
import { muted, wideContainer } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

const classes: SiteFooterClasses = {
  container: wideContainer,
  row: "flex flex-col gap-6 md:flex-row md:items-start md:justify-between",
  text: clsx(muted, "max-w-[480px] text-[14px] leading-[1.43]"),
  linkList: "flex flex-wrap gap-x-6 gap-y-2",
  link: "text-[14px] leading-[2] underline underline-offset-4 hover:no-underline",
  legal: clsx(muted, "mt-8 border-t border-[var(--web-border)] pt-6 text-[12px] leading-[1.33]"),
};

// Quiet footer, always a light tile (only value and cta can be dark): small muted copy, text-role links
// and a fine-print legal row under a decorative hairline.
export function Footer({ section, anchor, ctx, tone }: TileSectionProps<"footer">) {
  return (
    <Tile as="footer" anchor={anchor} tone={tone} className="py-12 md:py-16">
      <SiteFooterContent section={section} ctx={ctx} classes={classes} />
    </Tile>
  );
}

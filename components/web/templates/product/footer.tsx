import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import { muted, wideContainer } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// Quiet footer, always a light tile (only value and cta can be dark): small muted copy, text-role links
// and a fine-print legal row under a decorative hairline.
export function Footer({ section, anchor, ctx, tone }: TileSectionProps<"footer">) {
  return (
    <Tile as="footer" anchor={anchor} tone={tone} className="py-12 md:py-16">
      <div className={clsx(wideContainer, "flex flex-col gap-6 md:flex-row md:items-start md:justify-between")}>
        {section.text && <p className={clsx(muted, "max-w-[480px] text-[14px] leading-[1.43]")}>{section.text}</p>}
        {section.links.length > 0 && (
          <nav aria-label="Pie de página">
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              {section.links.map((link, i) => (
                <li key={i}>
                  <SafeLink
                    link={link}
                    anchors={ctx.anchors}
                    className="text-[14px] leading-[2] underline underline-offset-4 hover:no-underline"
                  />
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      {section.legal && (
        <div className={wideContainer}>
          <p className={clsx(muted, "mt-8 border-t border-[var(--web-border)] pt-6 text-[12px] leading-[1.33]")}>
            {section.legal}
          </p>
        </div>
      )}
    </Tile>
  );
}

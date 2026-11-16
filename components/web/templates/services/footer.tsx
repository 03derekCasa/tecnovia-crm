import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { container, darkBand } from "./styles";

export function Footer({ section, anchor, ctx }: SectionProps<"footer">) {
  return (
    <footer id={anchor} className={clsx(darkBand, "py-12 md:py-16")}>
      <div className={clsx(container, "flex flex-col gap-8 md:flex-row md:items-start md:justify-between")}>
        {section.text && <p className="max-w-[480px] text-[16px] leading-[24px]">{section.text}</p>}
        {section.links.length > 0 && (
          <nav aria-label="Pie de página">
            <ul className="flex flex-wrap gap-x-6 gap-y-3">
              {section.links.map((link, i) => (
                <li key={i}>
                  <SafeLink
                    link={link}
                    anchors={ctx.anchors}
                    className="text-[16px] leading-[24px] underline underline-offset-4 hover:no-underline"
                  />
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      {section.legal && (
        <div className={container}>
          <p className="mt-10 border-t border-[var(--web-secondary)] pt-6 text-[14px] leading-[20px] text-[var(--web-secondary)]">
            {section.legal}
          </p>
        </div>
      )}
    </footer>
  );
}

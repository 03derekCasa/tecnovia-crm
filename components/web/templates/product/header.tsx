import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { lightRoles, wideContainer } from "./styles";

// Minimal bar: no border and no shadow; its surface colour against the hero background is the divider.
// Menu links use the `text` role (spec section 7). Below 768px they collapse into a CSS-only <details> menu.
const navLink = "text-[14px] leading-[20px] underline-offset-4 hover:underline";
const smallPill =
  "inline-flex min-h-[44px] items-center justify-center rounded-[999px] px-4 text-[14px] leading-[20px]";
const ctaPill = `${smallPill} bg-[var(--web-primary)] text-[var(--web-on-primary)] hover:bg-[var(--web-primary-strong)]`;

export function Header({ section, anchor, ctx }: SectionProps<"header">) {
  const hasNav = section.links.length > 0 || section.cta !== null;
  return (
    <header id={anchor} className={clsx("sticky top-0 z-20 bg-[var(--web-surface)]", lightRoles)}>
      <div className={clsx(wideContainer, "flex min-h-[56px] items-center justify-between gap-6")}>
        <span className="text-[17px] font-semibold leading-[24px] tracking-[-0.01em]">{section.brand}</span>
        {hasNav && (
          <>
            <nav aria-label="Principal" className="hidden items-center gap-6 md:flex">
              <ul className="flex items-center gap-6">
                {section.links.map((link, i) => (
                  <li key={i}>
                    <SafeLink link={link} anchors={ctx.anchors} className={navLink} />
                  </li>
                ))}
              </ul>
              {section.cta && <SafeLink link={section.cta} anchors={ctx.anchors} className={ctaPill} />}
            </nav>
            <details className="group md:hidden">
              <summary
                className={clsx(
                  smallPill,
                  "cursor-pointer list-none border border-[var(--web-text-muted)] [&::-webkit-details-marker]:hidden",
                )}
              >
                <span className="group-open:hidden">Menú</span>
                <span className="hidden group-open:inline">Cerrar</span>
              </summary>
              <nav aria-label="Principal" className="absolute inset-x-0 top-full bg-[var(--web-surface)]">
                <ul className={clsx(wideContainer, "flex flex-col py-2")}>
                  {section.links.map((link, i) => (
                    <li key={i}>
                      <SafeLink link={link} anchors={ctx.anchors} className="block py-3 text-[17px] leading-[24px]" />
                    </li>
                  ))}
                </ul>
                {section.cta && (
                  <div className={clsx(wideContainer, "pb-6 pt-2")}>
                    <SafeLink link={section.cta} anchors={ctx.anchors} className={clsx(ctaPill, "w-full")} />
                  </div>
                )}
              </nav>
            </details>
          </>
        )}
      </div>
    </header>
  );
}

import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { container, pillPrimary, pillSecondary } from "./styles";

const navLink = "text-[16px] font-medium leading-[20px] underline-offset-4 hover:underline";

// Below 768px the nav collapses into a CSS-only <details> menu (no client JS).
export function Header({ section, anchor, ctx }: SectionProps<"header">) {
  const hasNav = section.links.length > 0 || section.cta !== null;
  return (
    <header
      id={anchor}
      className="sticky top-0 z-20 border-b border-[var(--web-border)] bg-[var(--web-surface)] text-[var(--web-text)]"
    >
      <div className={clsx(container, "flex min-h-[72px] items-center justify-between gap-6")}>
        <span className="text-[20px] font-bold leading-[28px]">{section.brand}</span>
        {hasNav && (
          <>
            <nav aria-label="Principal" className="hidden items-center gap-8 md:flex">
              <ul className="flex items-center gap-6">
                {section.links.map((link, i) => (
                  <li key={i}>
                    <SafeLink link={link} anchors={ctx.anchors} className={navLink} />
                  </li>
                ))}
              </ul>
              {section.cta && <SafeLink link={section.cta} anchors={ctx.anchors} className={pillPrimary} />}
            </nav>
            <details className="group md:hidden">
              <summary className={clsx(pillSecondary, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                <span className="group-open:hidden">Menú</span>
                <span className="hidden group-open:inline">Cerrar</span>
              </summary>
              <nav
                aria-label="Principal"
                className="absolute inset-x-0 top-full border-b border-[var(--web-border)] bg-[var(--web-surface)]"
              >
                <ul className={clsx(container, "flex flex-col py-2")}>
                  {section.links.map((link, i) => (
                    <li key={i}>
                      <SafeLink
                        link={link}
                        anchors={ctx.anchors}
                        className="block py-3 text-[18px] font-medium leading-[24px]"
                      />
                    </li>
                  ))}
                </ul>
                {section.cta && (
                  <div className={clsx(container, "pb-6 pt-2")}>
                    <SafeLink link={section.cta} anchors={ctx.anchors} className={clsx(pillPrimary, "w-full")} />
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

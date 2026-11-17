import { clsx } from "clsx";
import type { LinkField } from "@/lib/web/document";
import { SafeLink } from "./safe-link";
import type { SectionProps } from "./types";

// Class slots a template fills; the structure and behaviour below are shared by every template.
export type SiteHeaderClasses = {
  /** The <header> bar (position, background, text colour, divider). */
  bar: string;
  /** Page-width container, reused by the mobile panel rows. */
  container: string;
  /** Row inside the bar (height, gaps). */
  row: string;
  brand: string;
  /** Desktop nav gap. */
  desktopNav: string;
  link: string;
  mobileLink: string;
  cta: string;
  /** Mobile "Menú"/"Cerrar" toggle. */
  toggle: string;
  /** Mobile panel surface. */
  panel: string;
};

// Brand, anchor nav and CTA. Below 768px the nav collapses into a CSS-only <details> menu (no client JS).
export function SiteHeader({
  section,
  anchor,
  ctx,
  classes: c,
}: SectionProps<"header"> & { classes: SiteHeaderClasses }) {
  const hasNav = section.links.length > 0 || section.cta !== null;
  const links = (className: string) => (link: LinkField, i: number) => (
    <li key={i}>
      <SafeLink link={link} anchors={ctx.anchors} className={className} />
    </li>
  );
  return (
    <header id={anchor} className={c.bar}>
      <div className={clsx(c.container, c.row)}>
        <span className={c.brand}>{section.brand}</span>
        {hasNav && (
          <>
            <nav aria-label="Principal" className={clsx("hidden items-center md:flex", c.desktopNav)}>
              <ul className="flex items-center gap-6">{section.links.map(links(c.link))}</ul>
              {section.cta && <SafeLink link={section.cta} anchors={ctx.anchors} className={c.cta} />}
            </nav>
            <details className="group md:hidden">
              <summary className={clsx(c.toggle, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                <span className="group-open:hidden">Menú</span>
                <span className="hidden group-open:inline">Cerrar</span>
              </summary>
              <nav aria-label="Principal" className={clsx("absolute inset-x-0 top-full", c.panel)}>
                <ul className={clsx(c.container, "flex flex-col py-2")}>{section.links.map(links(c.mobileLink))}</ul>
                {section.cta && (
                  <div className={clsx(c.container, "pb-6 pt-2")}>
                    <SafeLink link={section.cta} anchors={ctx.anchors} className={clsx(c.cta, "w-full")} />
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

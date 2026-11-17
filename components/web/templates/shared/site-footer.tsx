import { clsx } from "clsx";
import { SafeLink } from "./safe-link";
import type { SectionProps } from "./types";

export type SiteFooterClasses = {
  /** Page-width container, reused by the legal row. */
  container: string;
  /** Row holding the text and the link list. */
  row: string;
  text: string;
  linkList: string;
  link: string;
  /** Fine-print row, usually under a divider. */
  legal: string;
};

// Footer content (text, link list, legal row); the template supplies the <footer> element and its surface.
export function SiteFooterContent({
  section,
  ctx,
  classes: c,
}: Pick<SectionProps<"footer">, "section" | "ctx"> & { classes: SiteFooterClasses }) {
  return (
    <>
      <div className={clsx(c.container, c.row)}>
        {section.text && <p className={c.text}>{section.text}</p>}
        {section.links.length > 0 && (
          <nav aria-label="Pie de página">
            <ul className={c.linkList}>
              {section.links.map((link, i) => (
                <li key={i}>
                  <SafeLink link={link} anchors={ctx.anchors} className={c.link} />
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
      {section.legal && (
        <div className={c.container}>
          <p className={c.legal}>{section.legal}</p>
        </div>
      )}
    </>
  );
}

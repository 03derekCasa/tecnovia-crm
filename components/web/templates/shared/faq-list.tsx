import { clsx } from "clsx";
import type { SectionProps } from "./types";

export type FaqListClasses = {
  /** Wrapper spacing below the section title. */
  list: string;
  /** Question row type and padding. */
  question: string;
  answer: string;
};

// Native <details> rows: accordion without client JS, separated by decorative `border` hairlines.
export function FaqList({ items, classes: c }: { items: SectionProps<"faq">["section"]["items"]; classes: FaqListClasses }) {
  return (
    <div className={clsx(c.list, "border-t border-[var(--web-border)]")}>
      {items.map((item, i) => (
        <details key={i} className="group border-b border-[var(--web-border)]">
          <summary
            className={clsx(
              "flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden",
              c.question,
            )}
          >
            {item.question}
            <span aria-hidden="true" className="inline-block shrink-0 text-[24px] leading-none group-open:rotate-45">
              +
            </span>
          </summary>
          <p className={c.answer}>{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

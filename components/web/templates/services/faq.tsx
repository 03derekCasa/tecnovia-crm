import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { band, body, container, h2 } from "./styles";

// Native <details> rows: accordion without client JS, separated by decorative hairlines.
export function Faq({ section, anchor }: SectionProps<"faq">) {
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-surface)]")}>
      <div className={clsx(container, "max-w-[864px]")}>
        <h2 className={h2}>{section.title}</h2>
        <div className="mt-8 border-t border-[var(--web-border)]">
          {section.items.map((item, i) => (
            <details key={i} className="group border-b border-[var(--web-border)]">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 py-5 text-[18px] font-medium leading-[24px] [&::-webkit-details-marker]:hidden">
                {item.question}
                <span aria-hidden="true" className="inline-block shrink-0 text-[24px] leading-none group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className={clsx(body, "pb-5")}>{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

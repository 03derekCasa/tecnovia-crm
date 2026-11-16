import { clsx } from "clsx";
import { body, container, h2, muted } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// Native <details> rows: accordion without client JS, separated by decorative hairlines.
export function Faq({ section, anchor, tone }: TileSectionProps<"faq">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={container}>
        <h2 className={clsx(h2, "text-center")}>{section.title}</h2>
        <div className="mt-10 border-t border-[var(--web-border)] md:mt-16">
          {section.items.map((item, i) => (
            <details key={i} className="group border-b border-[var(--web-border)]">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 py-5 text-[19px] font-semibold leading-[1.3] [&::-webkit-details-marker]:hidden">
                {item.question}
                <span aria-hidden="true" className="inline-block shrink-0 text-[24px] leading-none group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className={clsx(body, muted, "pb-5")}>{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </Tile>
  );
}

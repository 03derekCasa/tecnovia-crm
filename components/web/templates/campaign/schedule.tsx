import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { body, container, h2, h3, muted } from "./styles";

// Programme as a hairline list: time left, title and detail right; decorative `border` dividers.
export function Schedule({ section, anchor }: SectionProps<"schedule">) {
  return (
    <section id={anchor}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        {section.items.length > 0 && (
          <ol className="mt-6 border-t border-[var(--web-border)] md:mt-8">
            {section.items.map((item, i) => (
              <li
                key={i}
                className="grid gap-1 border-b border-[var(--web-border)] py-6 md:grid-cols-[160px_1fr] md:gap-8"
              >
                <span className="text-[16px] font-medium leading-[1.75] tabular-nums">{item.time}</span>
                <div>
                  <h3 className={h3}>{item.title}</h3>
                  {item.text && <p className={clsx(body, muted)}>{item.text}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

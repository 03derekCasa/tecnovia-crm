import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { band, body, container, h2, h3 } from "./styles";

export function Steps({ section, anchor }: SectionProps<"steps">) {
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-surface)]")}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        <ol className="mt-10 grid gap-8 md:grid-cols-3">
          {section.items.map((item, i) => (
            <li key={i}>
              <span
                aria-hidden="true"
                className="flex h-11 w-11 items-center justify-center rounded-[999px] bg-[var(--web-primary)] text-[18px] font-bold text-[var(--web-on-primary)]"
              >
                {i + 1}
              </span>
              <h3 className={clsx(h3, "mt-4")}>{item.title}</h3>
              {item.text && <p className={clsx(body, "mt-2")}>{item.text}</p>}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

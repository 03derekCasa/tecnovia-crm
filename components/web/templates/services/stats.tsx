import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { band, container, darkBand, h2 } from "./styles";

// Dark band: figures in onPrimary, labels in secondary (both listed pairs on primaryStrong).
export function Stats({ section, anchor }: SectionProps<"stats">) {
  return (
    <section id={anchor} className={clsx(band, darkBand)}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        <dl className="mt-10 grid gap-8 sm:grid-cols-2 md:grid-cols-3">
          {section.items.map((item, i) => (
            <div key={i} className="flex flex-col-reverse">
              <dt className="mt-2 text-[16px] leading-[24px] text-[var(--web-secondary)]">{item.label}</dt>
              <dd className="text-[44px] font-bold leading-[52px] md:text-[52px] md:leading-[64px]">{item.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

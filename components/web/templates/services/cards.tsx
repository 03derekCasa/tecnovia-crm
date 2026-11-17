import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { WebImage } from "../shared/web-image";
import { band, body, card, container, h2, h3, lead, textLink } from "./styles";

export function Cards({ section, anchor, ctx }: SectionProps<"cards">) {
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-background)]")}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        {section.intro && <p className={clsx(lead, "mt-3 max-w-[640px]")}>{section.intro}</p>}
        <ul className="mt-10 grid gap-6 md:grid-cols-3 md:gap-8">
          {section.items.map((item, i) => (
            <li key={i} className={clsx(card, "flex flex-col overflow-hidden")}>
              {item.image && (
                <WebImage image={item.image} resolveMedia={ctx.resolveMedia} className="aspect-[4/3] overflow-hidden" />
              )}
              <div className="flex flex-1 flex-col p-6">
                <h3 className={h3}>{item.title}</h3>
                {item.text && <p className={clsx(body, "mt-2")}>{item.text}</p>}
                {item.link && (
                  <SafeLink link={item.link} anchors={ctx.anchors} className={clsx(textLink, "mt-4 self-start")} />
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

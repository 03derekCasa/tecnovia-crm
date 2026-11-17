import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { WebImage } from "../shared/web-image";
import { band, card, container, h2 } from "./styles";

export function Testimonials({ section, anchor, ctx }: SectionProps<"testimonials">) {
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-background)]")}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        <ul className="mt-10 grid gap-6 md:grid-cols-3 md:gap-8">
          {section.items.map((item, i) => (
            <li key={i}>
              <figure className={clsx(card, "m-0 flex h-full flex-col p-6")}>
                <blockquote className="m-0 flex-1 text-[18px] leading-[28px]">
                  <p>{item.quote}</p>
                </blockquote>
                <figcaption className="mt-6 flex items-center gap-3">
                  {item.image && (
                    <WebImage
                      image={item.image}
                      resolveMedia={ctx.resolveMedia}
                      className="h-12 w-12 shrink-0 overflow-hidden rounded-[999px]"
                    />
                  )}
                  <span>
                    <span className="block font-medium">{item.author}</span>
                    {item.role && (
                      <span className="block text-[14px] leading-[20px] text-[var(--web-text-muted)]">{item.role}</span>
                    )}
                  </span>
                </figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

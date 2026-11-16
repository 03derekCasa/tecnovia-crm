import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { WebImage } from "../shared/web-image";
import { body, container, h2, muted } from "./styles";

// Flat, zero-radius quote cards on surface.
export function Testimonials({ section, anchor, ctx }: SectionProps<"testimonials">) {
  return (
    <section id={anchor}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        {section.items.length > 0 && (
          <ul className="mt-6 grid gap-2 md:mt-8 md:grid-cols-3">
            {section.items.map((item, i) => (
              <li key={i}>
                <figure className="m-0 flex h-full flex-col bg-[var(--web-surface)] p-6 md:p-8">
                  <blockquote className={clsx(body, "m-0 flex-1")}>
                    <p>{item.quote}</p>
                  </blockquote>
                  <figcaption className="mt-6 flex items-center gap-3">
                    {item.image && (
                      <WebImage
                        image={item.image}
                        resolveMedia={ctx.resolveMedia}
                        className="h-12 w-12 shrink-0 overflow-hidden"
                      />
                    )}
                    <span>
                      <span className="block font-medium">{item.author}</span>
                      {item.role && <span className={clsx(muted, "block text-[14px] leading-[1.5]")}>{item.role}</span>}
                    </span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

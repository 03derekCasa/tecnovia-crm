import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { hasImage, WebImage } from "../shared/web-image";
import { body, container, h2, h3, muted, pillOnImage, textLink } from "./styles";

// Highlights: flat, zero-radius, shadowless cards. The photo is the card (staged on surface); metadata sits
// right below it. A link becomes the on-image pill anchored bottom-left, or a text link when there is no photo.
export function Cards({ section, anchor, ctx }: SectionProps<"cards">) {
  return (
    <section id={anchor}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        {section.intro && <p className={clsx(body, muted, "mt-2 max-w-[640px]")}>{section.intro}</p>}
        {section.items.length > 0 && (
          <ul className="mt-6 grid gap-x-2 gap-y-6 sm:grid-cols-2 md:mt-8 lg:grid-cols-3">
            {section.items.map((item, i) => {
              const photo = item.image && hasImage(item.image, ctx.resolveMedia) ? item.image : null;
              return (
                <li key={i} className="flex flex-col gap-2">
                  {photo && (
                    <div className="relative">
                      <WebImage
                        image={photo}
                        resolveMedia={ctx.resolveMedia}
                        className="aspect-[4/5] overflow-hidden bg-[var(--web-surface)]"
                      />
                      {item.link && (
                        <div className="absolute bottom-4 left-4">
                          <SafeLink link={item.link} anchors={ctx.anchors} className={pillOnImage} />
                        </div>
                      )}
                    </div>
                  )}
                  <h3 className={h3}>{item.title}</h3>
                  {item.text && <p className={clsx(body, muted)}>{item.text}</p>}
                  {item.link && !photo && (
                    <SafeLink link={item.link} anchors={ctx.anchors} className={clsx(textLink, "self-start")} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

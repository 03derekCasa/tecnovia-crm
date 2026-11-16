import { clsx } from "clsx";
import type { SectionProps } from "../shared/types";
import { hasImage, WebImage } from "../shared/web-image";
import { container, h2 } from "./styles";

// Editorial rhythm: one full-width tile, then a 2-up row, repeated. A half tile left alone at the end
// takes the full width so the grid never leaves a hole. Tiles whose media cannot be shown are skipped first.
function isWide(index: number, count: number) {
  return index % 3 === 0 || (index % 3 === 1 && index === count - 1);
}

export function Gallery({ section, anchor, ctx }: SectionProps<"gallery">) {
  const tiles = section.items.filter((image) => hasImage(image, ctx.resolveMedia));
  return (
    <section id={anchor}>
      <div className={container}>
        <h2 className={h2}>{section.title}</h2>
        {tiles.length > 0 && (
          <ul className="mt-6 grid gap-2 md:mt-8 md:grid-cols-2">
            {tiles.map((image, i) => {
              const wide = isWide(i, tiles.length);
              return (
                <li key={i} className={clsx("min-w-0", wide && "md:col-span-2")}>
                  <WebImage
                    image={image}
                    resolveMedia={ctx.resolveMedia}
                    className={clsx(
                      "aspect-[4/5] overflow-hidden bg-[var(--web-surface)]",
                      wide && "md:aspect-[16/9]",
                    )}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

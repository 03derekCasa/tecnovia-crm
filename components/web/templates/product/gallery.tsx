import { clsx } from "clsx";
import { WebImage } from "../shared/web-image";
import { container, h2, wideContainer } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// Rectangular, unrounded images side by side on desktop, stacked on mobile.
export function Gallery({ section, anchor, ctx, tone }: TileSectionProps<"gallery">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={clsx(container, "text-center")}>
        <h2 className={h2}>{section.title}</h2>
      </div>
      {section.items.length > 0 && (
        <ul className={clsx(wideContainer, "mt-10 grid gap-4 md:mt-16 md:grid-cols-3")}>
          {section.items.map((image, i) => (
            <li key={i}>
              <WebImage image={image} resolveMedia={ctx.resolveMedia} className="aspect-square overflow-hidden" />
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

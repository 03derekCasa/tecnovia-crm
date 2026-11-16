import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import { WebImage } from "../shared/web-image";
import { body, container, h2, h3, lead, muted, textLink, wideContainer } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// Feature tiles: square image (inline card imagery is the only rounded imagery), title, short text, optional link.
export function Cards({ section, anchor, ctx, tone }: TileSectionProps<"cards">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={clsx(container, "text-center")}>
        <h2 className={h2}>{section.title}</h2>
        {section.intro && <p className={clsx(lead, muted, "mx-auto mt-4 max-w-[720px]")}>{section.intro}</p>}
      </div>
      {section.items.length > 0 && (
        <ul className={clsx(wideContainer, "mt-10 grid gap-10 md:mt-16 md:grid-cols-3 md:gap-8")}>
          {section.items.map((item, i) => (
            <li key={i} className="flex flex-col text-center">
              {item.image && (
                <WebImage
                  image={item.image}
                  resolveMedia={ctx.resolveMedia}
                  className="mb-6 aspect-square overflow-hidden rounded-[18px]"
                />
              )}
              <h3 className={h3}>{item.title}</h3>
              {item.text && <p className={clsx(body, muted, "mt-2")}>{item.text}</p>}
              {item.link && (
                <SafeLink link={item.link} anchors={ctx.anchors} className={clsx(body, textLink, "mt-4 self-center")} />
              )}
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

import { clsx } from "clsx";
import { body, container, h2, h3, muted, wideContainer } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// The <ol> already announces the order; the large numeral is decorative.
export function Steps({ section, anchor, tone }: TileSectionProps<"steps">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={clsx(container, "text-center")}>
        <h2 className={h2}>{section.title}</h2>
      </div>
      {section.items.length > 0 && (
        <ol className={clsx(wideContainer, "mt-10 grid gap-10 text-center md:mt-16 md:grid-cols-3 md:gap-8")}>
          {section.items.map((item, i) => (
            <li key={i}>
              <span
                aria-hidden="true"
                className="block text-[40px] font-semibold leading-[1.1] text-[var(--web-tile-link)] md:text-[56px] md:leading-[1.07]"
              >
                {i + 1}
              </span>
              <h3 className={clsx(h3, "mt-3")}>{item.title}</h3>
              {item.text && <p className={clsx(body, muted, "mt-2")}>{item.text}</p>}
            </li>
          ))}
        </ol>
      )}
    </Tile>
  );
}

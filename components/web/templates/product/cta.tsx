import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import { container, h2, lead, muted, pillPrimary } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// Closing call to action, centred; usually a dark tile.
export function Cta({ section, anchor, ctx, tone }: TileSectionProps<"cta">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={clsx(container, "text-center")}>
        <h2 className={h2}>{section.title}</h2>
        {section.text && <p className={clsx(lead, muted, "mx-auto mt-4 max-w-[720px]")}>{section.text}</p>}
        <div className="mt-8">
          <SafeLink link={section.cta} anchors={ctx.anchors} className={pillPrimary} />
        </div>
      </div>
    </Tile>
  );
}

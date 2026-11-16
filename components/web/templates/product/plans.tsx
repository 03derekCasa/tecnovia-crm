import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import { body, container, h2, lightRoles, muted, pillOutline, pillPrimary } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// 1 to 3 cards, centred whatever the count.
const GRID: Record<number, string> = {
  1: "max-w-[400px]",
  2: "max-w-[820px] md:grid-cols-2",
  3: "max-w-[1200px] md:grid-cols-3",
};

// Utility cards: 18px radius, decorative `border` hairline, no shadow. Always light, even inside a dark tile.
// The featured plan is marked with a "Recomendado" label (accent fill + onAccent), never by colour alone.
export function Plans({ section, anchor, ctx, tone }: TileSectionProps<"plans">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={clsx(container, "text-center")}>
        <h2 className={h2}>{section.title}</h2>
      </div>
      {section.items.length > 0 && (
        <ul
          className={clsx(
            "mx-auto mt-10 grid w-full gap-6 px-5 md:mt-16 md:px-8",
            GRID[section.items.length] ?? GRID[3],
          )}
        >
          {section.items.map((plan, i) => (
            <li
              key={i}
              className={clsx(
                lightRoles,
                "flex flex-col rounded-[18px] bg-[var(--web-background)] p-6 md:p-8",
                plan.featured ? "border-2 border-[var(--web-primary)]" : "border border-[var(--web-border)]",
              )}
            >
              {plan.featured && (
                <p className="mb-4 self-start rounded-[999px] bg-[var(--web-accent)] px-3 py-1 text-[14px] font-semibold leading-[20px] text-[var(--web-on-accent)]">
                  Recomendado
                </p>
              )}
              <h3 className="text-[21px] font-semibold leading-[1.24] tracking-[-0.01em]">{plan.name}</h3>
              {plan.price && (
                <p className="mt-2 text-[34px] font-semibold leading-[1.18] tracking-[-0.01em]">{plan.price}</p>
              )}
              {plan.features.length > 0 && (
                <ul className={clsx(body, "mt-6 flex flex-col gap-2")}>
                  {plan.features.map((feature, j) => (
                    <li key={j} className="flex gap-3">
                      <span aria-hidden="true" className="text-[var(--web-primary)]">
                        ✓
                      </span>
                      <span className={muted}>{feature}</span>
                    </li>
                  ))}
                </ul>
              )}
              {plan.cta && (
                // mt-auto keeps the buttons aligned at the bottom of cards of different heights.
                <div className="mt-auto pt-8">
                  <SafeLink
                    link={plan.cta}
                    anchors={ctx.anchors}
                    className={clsx(plan.featured ? pillPrimary : pillOutline, "w-full")}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

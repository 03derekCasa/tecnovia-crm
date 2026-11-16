import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import { WebImage } from "../shared/web-image";
import { body, container, h1, lead, muted, pillOutline, pillPrimary, PRODUCT_IMAGE_SHADOW } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

// The page's only h1. Centred stack with the product image as protagonist below, carrying the single image shadow.
export function Hero({ section, anchor, ctx, tone }: TileSectionProps<"hero">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={clsx(container, "text-center")}>
        {section.eyebrow && <p className={clsx(body, muted, "mb-2 font-semibold")}>{section.eyebrow}</p>}
        <h1 className={h1}>{section.title}</h1>
        {section.text && <p className={clsx(lead, "mx-auto mt-4 max-w-[720px]")}>{section.text}</p>}
        {(section.primaryCta || section.secondaryCta) && (
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            {section.primaryCta && <SafeLink link={section.primaryCta} anchors={ctx.anchors} className={pillPrimary} />}
            {section.secondaryCta && (
              <SafeLink link={section.secondaryCta} anchors={ctx.anchors} className={pillOutline} />
            )}
          </div>
        )}
        <WebImage
          image={section.image}
          resolveMedia={ctx.resolveMedia}
          eager
          className="mt-10 aspect-[16/9] overflow-hidden md:mt-16"
          style={{ boxShadow: PRODUCT_IMAGE_SHADOW }}
        />
      </div>
    </Tile>
  );
}

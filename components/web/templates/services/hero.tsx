import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { WebImage } from "../shared/web-image";
import { container, lead, pillPrimary, pillSecondary } from "./styles";

// The page's only h1. Copy left and 4:3 image right on desktop; image below the copy on mobile.
export function Hero({ section, anchor, ctx }: SectionProps<"hero">) {
  return (
    <section id={anchor} className="bg-[var(--web-background)]">
      <div className={clsx(container, "grid items-center gap-10 py-12 md:grid-cols-2 md:gap-16 md:py-20")}>
        <div>
          {section.eyebrow && (
            <p className="mb-3 text-[14px] font-medium uppercase leading-[20px] text-[var(--web-text-muted)]">
              {section.eyebrow}
            </p>
          )}
          <h1 className="text-[36px] font-bold leading-[44px] md:text-[52px] md:leading-[64px]">{section.title}</h1>
          {section.text && <p className={clsx(lead, "mt-4 max-w-[560px]")}>{section.text}</p>}
          {(section.primaryCta || section.secondaryCta) && (
            <div className="mt-8 flex flex-wrap gap-3">
              {section.primaryCta && <SafeLink link={section.primaryCta} anchors={ctx.anchors} className={pillPrimary} />}
              {section.secondaryCta && (
                <SafeLink link={section.secondaryCta} anchors={ctx.anchors} className={pillSecondary} />
              )}
            </div>
          )}
        </div>
        <WebImage
          image={section.image}
          resolveMedia={ctx.resolveMedia}
          eager
          className="aspect-[4/3] overflow-hidden rounded-[16px] bg-[var(--web-surface)]"
        />
      </div>
    </section>
  );
}

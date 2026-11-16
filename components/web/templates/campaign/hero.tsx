import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { hasImage, WebImage } from "../shared/web-image";
import { body, container, darkBand, display, pillOnDark, pillOnImage, rhythmPadding } from "./styles";

// The page's only h1. Full-bleed photo (4:5 on mobile, 16:9 from tablet up, art-directed through mobileMedia).
// The headline block always sits on a solid primaryStrong band so it reads over any photo: anchored bottom-left
// over the photo from tablet up, overlapping the photo's lower edge on mobile.
export function Hero({ section, anchor, ctx }: SectionProps<"hero">) {
  const photo = hasImage(section.image, ctx.resolveMedia);
  return (
    <section id={anchor} className={clsx("relative", photo && "md:grid")}>
      {photo && (
        <>
          <WebImage
            image={section.image}
            resolveMedia={ctx.resolveMedia}
            eager
            className="aspect-[4/5] overflow-hidden bg-[var(--web-surface)] md:absolute md:inset-0 md:aspect-auto"
          />
          {/* Reserves the 16:9 frame, capped so the next section stays in reach on wide screens; a taller
              headline block grows the hero instead of overflowing it. */}
          <div
            aria-hidden="true"
            className="hidden w-full md:col-start-1 md:row-start-1 md:block md:aspect-[16/9] md:max-h-[760px]"
          />
        </>
      )}
      <div
        className={clsx(
          container,
          "relative",
          photo ? "-mt-12 md:col-start-1 md:row-start-1 md:mt-0 md:self-end md:py-8 lg:py-12" : rhythmPadding,
        )}
      >
        <div className={clsx(darkBand, "p-6 md:max-w-[720px] md:p-8 lg:max-w-[960px] lg:p-10")}>
          {section.eyebrow && (
            <p className="mb-3 text-[14px] font-medium leading-[1.5] text-[var(--web-secondary)]">{section.eyebrow}</p>
          )}
          <h1 className={display}>{section.title}</h1>
          {section.text && <p className={clsx(body, "mt-4 max-w-[640px]")}>{section.text}</p>}
          {(section.primaryCta || section.secondaryCta) && (
            <div className="mt-6 flex flex-wrap gap-3">
              {section.primaryCta && <SafeLink link={section.primaryCta} anchors={ctx.anchors} className={pillOnImage} />}
              {section.secondaryCta && (
                <SafeLink link={section.secondaryCta} anchors={ctx.anchors} className={pillOnDark} />
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

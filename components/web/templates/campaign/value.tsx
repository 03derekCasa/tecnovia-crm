import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { body, container, h2, muted, pillPrimary } from "./styles";

// Main message right under the photo: one statement and the primary action.
export function Value({ section, anchor, ctx }: SectionProps<"value">) {
  return (
    <section id={anchor}>
      <div className={container}>
        <div className="max-w-[880px]">
          <h2 className={h2}>{section.title}</h2>
          {section.text && <p className={clsx(body, muted, "mt-4 max-w-[640px]")}>{section.text}</p>}
          {section.cta && (
            <div className="mt-6">
              <SafeLink link={section.cta} anchors={ctx.anchors} className={pillPrimary} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

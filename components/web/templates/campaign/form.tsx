import { clsx } from "clsx";
import { LeadForm, type LeadFormClasses } from "../shared/lead-form";
import { leadFormContext, type SectionProps } from "../shared/types";
import { body, container, h2, muted, pillPrimary, rhythmPadding, textLink } from "./styles";

// Flat fields (no radius) with a textMuted boundary, on a full-bleed surface band.
const classes: LeadFormClasses = {
  form: "min-w-0",
  input:
    "w-full border border-[var(--web-text-muted)] bg-[var(--web-background)] px-4 py-3 text-[16px] leading-[1.5] text-[var(--web-text)]",
  label: "mb-2 block text-[14px] font-medium leading-[1.5]",
  consentLink: textLink,
  submit: pillPrimary,
  note: clsx(muted, "mt-4 text-[14px] leading-[1.5]"),
};

// Registration.
export function Form({ section, anchor, ctx }: SectionProps<"form">) {
  return (
    <section id={anchor} className={clsx("bg-[var(--web-surface)]", rhythmPadding)}>
      <div className={clsx(container, "grid gap-6 md:grid-cols-[5fr_7fr] md:gap-12")}>
        <div>
          <h2 className={h2}>{section.title}</h2>
          {section.text && <p className={clsx(body, muted, "mt-4")}>{section.text}</p>}
        </div>
        <LeadForm anchor={anchor} ctx={leadFormContext(ctx)} submitLabel={section.submitLabel} classes={classes} />
      </div>
    </section>
  );
}

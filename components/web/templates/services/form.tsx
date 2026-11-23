import { clsx } from "clsx";
import { LeadForm, type LeadFormClasses } from "../shared/lead-form";
import { leadFormContext, type SectionProps } from "../shared/types";
import { band, body, card, container, h2, lead, pillPrimary, textLink } from "./styles";

// Soft fill (background inside the surface card) with a textMuted boundary.
const classes: LeadFormClasses = {
  form: clsx(card, "p-6 md:p-8"),
  input:
    "w-full rounded-[8px] border border-[var(--web-text-muted)] bg-[var(--web-background)] px-4 py-3 text-[16px] leading-[24px] text-[var(--web-text)]",
  label: "mb-2 block text-[14px] font-medium leading-[20px]",
  consentLink: textLink,
  submit: pillPrimary,
  note: clsx(body, "mt-4 text-[14px] leading-[20px]"),
};

export function Form({ section, anchor, ctx }: SectionProps<"form">) {
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-background)]")}>
      <div className={clsx(container, "grid gap-10 md:grid-cols-[5fr_7fr] md:gap-16")}>
        <div>
          <h2 className={h2}>{section.title}</h2>
          {section.text && <p className={clsx(lead, "mt-4")}>{section.text}</p>}
        </div>
        <LeadForm anchor={anchor} ctx={leadFormContext(ctx)} submitLabel={section.submitLabel} classes={classes} />
      </div>
    </section>
  );
}

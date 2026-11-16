import { clsx } from "clsx";
import { SafeLink } from "../shared/safe-link";
import type { SectionProps } from "../shared/types";
import { band, body, card, container, h2, lead, pillPrimary, textLink } from "./styles";

// Fields of the public form contract (spec section 11). Disabled until submissions go live (phase 5).
const FIELDS = [
  { name: "firstName", label: "Nombre", type: "text", autoComplete: "given-name" },
  { name: "lastName", label: "Apellidos", type: "text", autoComplete: "family-name" },
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  { name: "phone", label: "Teléfono (opcional)", type: "tel", autoComplete: "tel" },
  { name: "company", label: "Empresa (opcional)", type: "text", autoComplete: "organization" },
] as const;

// Soft fill (background inside the surface card) with a textMuted boundary.
const input =
  "w-full rounded-[8px] border border-[var(--web-text-muted)] bg-[var(--web-background)] px-4 py-3 text-[16px] leading-[24px] text-[var(--web-text)]";
const label = "mb-2 block text-[14px] font-medium leading-[20px]";

export function Form({ section, anchor, ctx }: SectionProps<"form">) {
  const fieldId = (name: string) => `${anchor}-${name}`;
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-background)]")}>
      <div className={clsx(container, "grid gap-10 md:grid-cols-[5fr_7fr] md:gap-16")}>
        <div>
          <h2 className={h2}>{section.title}</h2>
          {section.text && <p className={clsx(lead, "mt-4")}>{section.text}</p>}
        </div>
        <form className={clsx(card, "p-6 md:p-8")}>
          <fieldset
            disabled
            aria-describedby={fieldId("note")}
            className="m-0 grid min-w-0 gap-5 border-0 p-0 sm:grid-cols-2"
          >
            {FIELDS.map((field) => (
              <div key={field.name} className={field.name === "email" ? "sm:col-span-2" : undefined}>
                <label htmlFor={fieldId(field.name)} className={label}>
                  {field.label}
                </label>
                <input
                  id={fieldId(field.name)}
                  name={field.name}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  className={input}
                />
              </div>
            ))}
            <div className="sm:col-span-2">
              <label htmlFor={fieldId("message")} className={label}>
                Mensaje
              </label>
              <textarea id={fieldId("message")} name="message" rows={5} className={input} />
            </div>
            <div className="flex items-start gap-3 sm:col-span-2">
              <input
                id={fieldId("consent")}
                name="consent"
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--web-primary)]"
              />
              <label htmlFor={fieldId("consent")} className="text-[14px] leading-[20px]">
                Acepto que {ctx.companyName} trate mis datos para responder a mi solicitud.
                {ctx.privacyUrl && (
                  <>
                    {" "}
                    <SafeLink
                      link={{ label: "Política de privacidad", href: ctx.privacyUrl }}
                      anchors={ctx.anchors}
                      className={textLink}
                    />
                  </>
                )}
              </label>
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className={clsx(pillPrimary, "w-full cursor-not-allowed sm:w-auto")}>
                {section.submitLabel}
              </button>
            </div>
          </fieldset>
          <p id={fieldId("note")} className={clsx(body, "mt-4 text-[14px] leading-[20px]")}>
            El envío del formulario todavía no está disponible.
          </p>
        </form>
      </div>
    </section>
  );
}

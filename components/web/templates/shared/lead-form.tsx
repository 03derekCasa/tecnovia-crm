import { clsx } from "clsx";
import { SafeLink } from "./safe-link";
import type { RenderContext } from "./types";

// Fields of the public form contract (spec section 11). Disabled until submissions go live (phase 5).
const FIELDS = [
  { name: "firstName", label: "Nombre", type: "text", autoComplete: "given-name" },
  { name: "lastName", label: "Apellidos", type: "text", autoComplete: "family-name" },
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  { name: "phone", label: "Teléfono (opcional)", type: "tel", autoComplete: "tel" },
  { name: "company", label: "Empresa (opcional)", type: "text", autoComplete: "organization" },
] as const;

export type LeadFormClasses = {
  /** The <form> surface (fill, radius, padding). */
  form: string;
  /** Field control; its boundary must use textMuted (spec section 7). */
  input: string;
  label: string;
  consentLink: string;
  submit: string;
  note: string;
};

// Contact/registration form shared by every template. Field ids are prefixed with the section anchor.
export function LeadForm({
  anchor,
  ctx,
  submitLabel,
  classes: c,
}: {
  anchor: string;
  ctx: RenderContext;
  submitLabel: string;
  classes: LeadFormClasses;
}) {
  const fieldId = (name: string) => `${anchor}-${name}`;
  return (
    <form className={c.form}>
      <fieldset disabled aria-describedby={fieldId("note")} className="m-0 grid min-w-0 gap-5 border-0 p-0 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <div key={field.name} className={field.name === "email" ? "sm:col-span-2" : undefined}>
            <label htmlFor={fieldId(field.name)} className={c.label}>
              {field.label}
            </label>
            <input
              id={fieldId(field.name)}
              name={field.name}
              type={field.type}
              autoComplete={field.autoComplete}
              className={c.input}
            />
          </div>
        ))}
        <div className="sm:col-span-2">
          <label htmlFor={fieldId("message")} className={c.label}>
            Mensaje
          </label>
          <textarea id={fieldId("message")} name="message" rows={5} className={c.input} />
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
                  className={c.consentLink}
                />
              </>
            )}
          </label>
        </div>
        <div className="sm:col-span-2">
          <button type="submit" className={clsx(c.submit, "w-full cursor-not-allowed sm:w-auto")}>
            {submitLabel}
          </button>
        </div>
      </fieldset>
      <p id={fieldId("note")} className={c.note}>
        El envío del formulario todavía no está disponible.
      </p>
    </form>
  );
}

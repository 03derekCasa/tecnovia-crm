"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { clsx } from "clsx";
import { useState, useSyncExternalStore } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { webFormSchema, type WebFormInput } from "@/lib/validations/webForm";
import { submitLeadForm, type SubmitResult } from "@/lib/web/form-submit";
import { SafeLink } from "./safe-link";
import type { LeadFormContext } from "./types";

// Fields of the public form contract (spec section 11), named as in the schema and the JSON body.
const FIELDS = [
  { name: "firstName", label: "Nombre", type: "text", autoComplete: "given-name", required: true },
  { name: "lastName", label: "Apellidos", type: "text", autoComplete: "family-name", required: true },
  { name: "email", label: "Email", type: "email", autoComplete: "email", required: true },
  { name: "phone", label: "Teléfono (opcional)", type: "tel", autoComplete: "tel", required: false },
  { name: "companyName", label: "Empresa (opcional)", type: "text", autoComplete: "organization", required: false },
] as const;

const DEFAULT_VALUES: WebFormInput = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  companyName: "",
  message: "",
  consent: false,
  website: "",
};

const SUCCESS_MESSAGE = "Gracias. Hemos recibido tu solicitud y te responderemos pronto.";
const PREVIEW_MESSAGE = "Vista previa: el formulario funciona, pero no se ha enviado.";

// Field errors inherit the section text colour; no new colours (spec section 7).
const ERROR_CLASS = "mt-2 text-[14px] font-medium leading-[20px]";

type FieldName = keyof WebFormInput;

const noSubscription = () => () => {};

// False in the server render and during hydration, true once the client has taken over.
function useHydrated() {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}

export type LeadFormClasses = {
  /** The <form> surface (fill, radius, padding). */
  form: string;
  /** Field control; its boundary must use textMuted (spec section 7). */
  input: string;
  label: string;
  consentLink: string;
  submit: string;
  /** Messages under the form: "not available yet", preview, success and failure. */
  note: string;
};

// Contact/registration form shared by every template. Field ids are prefixed with the section anchor.
// Disabled in CRM renders; the draft preview validates without sending; public pages post to the page endpoint.
export function LeadForm({
  anchor,
  ctx,
  submitLabel,
  classes: c,
}: {
  anchor: string;
  ctx: LeadFormContext;
  submitLabel: string;
  classes: LeadFormClasses;
}) {
  const fieldId = (name: string) => `${anchor}-${name}`;
  const enabled = ctx.form.kind !== "disabled";
  // Until hydration attaches the submit handler a native submit would bypass it, so the controls stay disabled.
  const hydrated = useHydrated();
  const [result, setResult] = useState<SubmitResult | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof webFormSchema>, unknown, WebFormInput>({
    resolver: zodResolver(webFormSchema),
    defaultValues: DEFAULT_VALUES,
  });

  async function onSubmit(values: WebFormInput) {
    const next = await submitLeadForm(ctx.form, values);
    if (next.status === "error") {
      for (const [name, messages] of Object.entries(next.fieldErrors ?? {})) {
        if (name in DEFAULT_VALUES && messages[0]) setError(name as FieldName, { message: messages[0] });
      }
    }
    setResult(next);
  }

  if (result?.status === "sent") {
    return (
      <div className={c.form}>
        {/* Focus moves here: the submit button that had it is gone. */}
        <p role="status" tabIndex={-1} ref={(el) => el?.focus()} className={c.note}>
          {SUCCESS_MESSAGE}
        </p>
      </div>
    );
  }

  const errorId = (name: FieldName) => fieldId(`${name}-error`);
  const a11y = (name: FieldName) =>
    errors[name] ? { "aria-invalid": true, "aria-describedby": errorId(name) } : {};
  const fieldError = (name: FieldName) =>
    errors[name]?.message && (
      <p id={errorId(name)} className={ERROR_CLASS}>
        {errors[name].message}
      </p>
    );

  return (
    // method="post": should a native submit ever happen, the data must not end up in a URL.
    <form
      method="post"
      // The Spanish Zod messages and aria-invalid replace the browser bubbles; `required` stays for semantics.
      noValidate
      className={c.form}
      onSubmit={
        enabled
          ? (event) => {
              // Cleared before validation, so an earlier status or alert never sits next to new field errors.
              setResult(null);
              return handleSubmit(onSubmit)(event);
            }
          : undefined
      }
    >
      <fieldset
        disabled={!enabled || !hydrated}
        aria-describedby={enabled ? undefined : fieldId("note")}
        className="m-0 grid min-w-0 gap-5 border-0 p-0 sm:grid-cols-2"
      >
        {FIELDS.map((field) => (
          <div key={field.name} className={field.name === "email" ? "sm:col-span-2" : undefined}>
            <label htmlFor={fieldId(field.name)} className={c.label}>
              {field.label}
            </label>
            <input
              id={fieldId(field.name)}
              type={field.type}
              autoComplete={field.autoComplete}
              required={enabled && field.required}
              className={c.input}
              {...a11y(field.name)}
              {...register(field.name)}
            />
            {fieldError(field.name)}
          </div>
        ))}
        <div className="sm:col-span-2">
          <label htmlFor={fieldId("message")} className={c.label}>
            Mensaje
          </label>
          <textarea
            id={fieldId("message")}
            rows={5}
            required={enabled}
            className={c.input}
            {...a11y("message")}
            {...register("message")}
          />
          {fieldError("message")}
        </div>
        <div className="sm:col-span-2">
          <div className="flex items-start gap-3">
            <input
              id={fieldId("consent")}
              type="checkbox"
              required={enabled}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--web-primary)]"
              {...a11y("consent")}
              {...register("consent")}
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
          {fieldError("consent")}
        </div>
        {enabled && (
          // Honeypot: off screen, out of the tab order and hidden from assistive tech; people never fill it.
          <div aria-hidden="true" className="sr-only">
            <label htmlFor={fieldId("website")}>Sitio web</label>
            <input id={fieldId("website")} type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
          </div>
        )}
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={enabled && isSubmitting}
            className={clsx(c.submit, "w-full sm:w-auto", enabled ? "disabled:cursor-wait" : "cursor-not-allowed")}
          >
            {submitLabel}
          </button>
        </div>
      </fieldset>
      {!enabled && (
        <p id={fieldId("note")} className={c.note}>
          El envío del formulario todavía no está disponible.
        </p>
      )}
      {result?.status === "preview" && (
        <p role="status" className={c.note}>
          {PREVIEW_MESSAGE}
        </p>
      )}
      {result?.status === "error" && (
        <p role="alert" className={c.note}>
          {result.message}
        </p>
      )}
    </form>
  );
}

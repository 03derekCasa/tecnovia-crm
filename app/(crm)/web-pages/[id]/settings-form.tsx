"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { validationFailure } from "@/lib/sales/errors";
import { webPageSettingsSchema } from "@/lib/validations/web";
import type { WebDocument } from "@/lib/web/document";
import { updateWebPageSettingsAction } from "../actions";

type Meta = WebDocument["meta"];
type Fields = { seoTitle: string; seoDescription: string; privacyUrl: string; slug: string };

// Invalid stored meta arrives as null: start empty so the user can save valid values.
const EMPTY_META: Meta = { seoTitle: "", seoDescription: "", ogImage: null, favicon: null, privacyUrl: "" };

export function WebPageSettingsForm({ pageId, draftVersion, meta, slug, slugLocked }: {
  pageId: string;
  draftVersion: number;
  meta: Meta | null;
  slug: string;
  slugLocked: boolean;
}) {
  const router = useRouter();
  const current = meta ?? EMPTY_META;
  const [fields, setFields] = useState<Fields>({
    seoTitle: current.seoTitle,
    seoDescription: current.seoDescription,
    privacyUrl: current.privacyUrl,
    slug,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const setField = (field: keyof Fields) => (value: string) => setFields((f) => ({ ...f, [field]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // Images are not edited here: keep whatever the draft already has.
    const input = {
      meta: { ...current, seoTitle: fields.seoTitle, seoDescription: fields.seoDescription, privacyUrl: fields.privacyUrl },
      slug: fields.slug,
    };
    const parsed = webPageSettingsSchema.safeParse(input);
    if (!parsed.success) {
      const failure = validationFailure(parsed.error);
      setErrors(failure.ok ? {} : (failure.fieldErrors ?? {}));
      setFormError(null);
      return;
    }
    startTransition(async () => {
      const result = await updateWebPageSettingsAction(pageId, draftVersion, input);
      if (result.ok) {
        setErrors({});
        setFormError(null);
        toast.success(result.message);
        router.refresh();
        return;
      }
      setErrors(result.fieldErrors ?? {});
      setFormError(result.fieldErrors ? null : result.message);
      toast.error(result.message);
    });
  };

  return (
    <Card className="p-5 sm:p-6">
      <form onSubmit={submit} noValidate>
        <section className="crm-form-section">
          <h3 className="crm-form-title">Ajustes de la página</h3>
          <p className="crm-form-copy">Lo que muestran los buscadores y la dirección pública de la landing.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field id="settings-seo-title" label="Título SEO" value={fields.seoTitle} maxLength={70} counter error={errors["meta.seoTitle"]} onChange={setField("seoTitle")} />
            <Field id="settings-privacy-url" label="URL de la política de privacidad" value={fields.privacyUrl} maxLength={300} type="url" placeholder="https://" error={errors["meta.privacyUrl"]} onChange={setField("privacyUrl")} />
            <div className="sm:col-span-2">
              <Field id="settings-seo-description" label="Descripción SEO" value={fields.seoDescription} maxLength={160} counter multiline error={errors["meta.seoDescription"]} onChange={setField("seoDescription")} />
            </div>
            <Field
              id="settings-slug"
              label="Dirección"
              value={fields.slug}
              maxLength={60}
              readOnly={slugLocked}
              help={slugLocked ? `/p/${fields.slug} · La dirección no se puede cambiar después de publicar.` : `/p/${fields.slug || "tu-landing"}`}
              error={errors.slug}
              onChange={setField("slug")}
            />
          </div>
        </section>
        {formError && <p role="alert" className="crm-error mt-4">{formError}</p>}
        <div className="mt-6 flex justify-end border-t border-line-soft pt-5">
          <Button type="submit" disabled={pending}><Save size={14} aria-hidden="true" /> {pending ? "Guardando…" : "Guardar ajustes"}</Button>
        </div>
      </form>
    </Card>
  );
}

function Field({ id, label, value, onChange, maxLength, error, help, counter, multiline, readOnly, type, placeholder }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  error?: string;
  help?: string;
  counter?: boolean;
  multiline?: boolean;
  readOnly?: boolean;
  type?: string;
  placeholder?: string;
}) {
  const describedBy = [error ? `${id}-error` : help && `${id}-help`, counter && `${id}-count`].filter(Boolean).join(" ") || undefined;
  const props = {
    id,
    value,
    maxLength,
    readOnly,
    placeholder,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    className: "crm-field",
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="crm-label">{label}</label>
        {counter && <span id={`${id}-count`} className="crm-help tabular-nums">{value.length}/{maxLength}</span>}
      </div>
      {multiline ? <textarea rows={3} {...props} /> : <input type={type ?? "text"} {...props} />}
      {error ? <p id={`${id}-error`} className="crm-error">{error}</p> : help && <p id={`${id}-help`} className="crm-help">{help}</p>}
    </div>
  );
}

"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { validationFailure } from "@/lib/sales/errors";
import { webPageSettingsSchema } from "@/lib/validations/web";
import type { WebDocument } from "@/lib/web/document";
import { META_IMAGE_FIELDS } from "@/lib/web/editor/fields";
import { updateWebPageSettingsAction } from "../actions";
import { TextField } from "../text-field";
import { ImagePicker } from "./edit/image-picker";
import { PageMediaProvider } from "./media-picker";
import { isSettingsDirty, useUnsavedSettings, type SettingsFields } from "./unsaved-settings";

type Meta = WebDocument["meta"];

// Invalid stored meta arrives as null: start empty so the user can save valid values.
const EMPTY_META: Meta = {
  seoTitle: "",
  seoDescription: "",
  ogImage: { media: null, crop: null },
  favicon: { media: null, crop: null },
  privacyUrl: "",
};

export function WebPageSettingsForm({ pageId, draftVersion, meta, slug, slugLocked }: {
  pageId: string;
  draftVersion: number;
  meta: Meta | null;
  slug: string;
  slugLocked: boolean;
}) {
  const router = useRouter();
  const current = meta ?? EMPTY_META;
  const [saved] = useState<SettingsFields>({
    seoTitle: current.seoTitle,
    seoDescription: current.seoDescription,
    privacyUrl: current.privacyUrl,
    slug,
    ogImage: current.ogImage,
    favicon: current.favicon,
  });
  const [fields, setFields] = useState<SettingsFields>(saved);
  const { setDirty } = useUnsavedSettings();
  const dirty = isSettingsDirty(saved, fields);

  // The form remounts after a save, so the cleanup also clears the flag then.
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const setField = (field: keyof SettingsFields) => (value: SettingsFields[typeof field]) =>
    setFields((f) => ({ ...f, [field]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { slug: nextSlug, ...meta } = fields;
    const input = { meta, slug: nextSlug };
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
            <TextField id="settings-seo-title" label="Título SEO" value={fields.seoTitle} maxLength={70} counter error={errors["meta.seoTitle"]} onChange={setField("seoTitle")} />
            <TextField id="settings-privacy-url" label="URL de la política de privacidad" value={fields.privacyUrl} maxLength={300} type="url" placeholder="https://" error={errors["meta.privacyUrl"]} onChange={setField("privacyUrl")} />
            <div className="sm:col-span-2">
              <TextField id="settings-seo-description" label="Descripción SEO" value={fields.seoDescription} maxLength={160} counter multiline error={errors["meta.seoDescription"]} onChange={setField("seoDescription")} />
            </div>
            <TextField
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
        <section className="crm-form-section">
          <h3 className="crm-form-title">Imágenes de la página</h3>
          <p className="crm-form-copy">La imagen que se ve al compartir la landing y el icono de la pestaña del navegador.</p>
          <PageMediaProvider pageId={pageId}>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {META_IMAGE_FIELDS.map((field) => {
                const key = field.key as "ogImage" | "favicon";
                return (
                  <fieldset key={key} className="space-y-2">
                    <legend className="crm-label">{field.label}</legend>
                    <ImagePicker
                      ratio={field.ratio!}
                      value={fields[key]}
                      removable={field.optional === true}
                      disabled={pending}
                      onChange={setField(key)}
                    />
                  </fieldset>
                );
              })}
            </div>
          </PageMediaProvider>
        </section>
        {formError && <p role="alert" className="crm-error mt-4">{formError}</p>}
        <div className="mt-6 flex justify-end border-t border-line-soft pt-5">
          <Button type="submit" disabled={pending}><Save size={14} aria-hidden="true" /> {pending ? "Guardando…" : "Guardar ajustes"}</Button>
        </div>
      </form>
    </Card>
  );
}

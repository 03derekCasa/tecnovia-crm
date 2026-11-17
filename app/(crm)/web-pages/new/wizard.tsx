"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clsx } from "clsx";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { validationFailure } from "@/lib/sales/errors";
import { createWebPageSchema } from "@/lib/validations/web";
import { PALETTE_KEYS, PALETTES, type PaletteKey } from "@/lib/web/palettes";
import { slugify } from "@/lib/web/slug";
import { TEMPLATE_KEYS, TEMPLATES, type TemplateKey } from "@/lib/web/templates";
import { createWebPageAction } from "../actions";
import { ScaledFrame } from "../scaled-frame";

const STEPS = ["Datos", "Plantilla", "Paleta", "Confirmar"] as const;
const DEFAULT_PALETTE: PaletteKey = "corporate_blue";
const DETAIL_FIELDS = ["internalName", "publicName", "objective", "campaign", "slug"] as const;
const detailsSchema = createWebPageSchema.pick({ internalName: true, publicName: true, objective: true, campaign: true, slug: true });

type Details = Record<(typeof DETAIL_FIELDS)[number], string>;
type FieldErrors = Record<string, string>;

const demoSrc = (template: TemplateKey, palette: PaletteKey) => `/web-render/demo/${template}/${palette}`;

export function CreateWebPageWizard({ companyName }: { companyName: string }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [details, setDetails] = useState<Details>({ internalName: "", publicName: "", objective: "", campaign: "", slug: "" });
  const [slugEdited, setSlugEdited] = useState(false);
  const [template, setTemplate] = useState<TemplateKey | null>(null);
  const [palette, setPalette] = useState<PaletteKey | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [pending, startTransition] = useTransition();

  const setField = (field: keyof Details, value: string) =>
    setDetails((current) => ({
      ...current,
      [field]: value,
      // The slug follows the public name until the user edits it.
      ...(field === "publicName" && !slugEdited ? { slug: slugify(value) } : {}),
    }));

  const nextFromDetails = () => {
    const parsed = detailsSchema.safeParse(details);
    if (!parsed.success) {
      const failure = validationFailure(parsed.error);
      return setErrors(failure.ok ? {} : (failure.fieldErrors ?? {}));
    }
    setErrors({});
    setStep(1);
  };

  const create = () => {
    if (!template || !palette) return;
    startTransition(async () => {
      const result = await createWebPageAction({ ...details, template, palette });
      if (result.ok) {
        toast.success(result.message);
        router.push(`/web-pages/${result.data!.id}`);
        return;
      }
      toast.error(result.message);
      if (result.fieldErrors) {
        setErrors(result.fieldErrors);
        if (DETAIL_FIELDS.some((field) => result.fieldErrors?.[field])) setStep(0);
      }
    });
  };

  return (
    <div className="space-y-5">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Pasos">
        {STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? "step" : undefined}
            className={clsx(
              "flex items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-bold",
              index === step ? "border-ink bg-ink text-white" : index < step ? "border-line-strong bg-panel text-ink" : "border-line-soft bg-card text-muted",
            )}
          >
            <span className="grid h-5 w-5 place-items-center rounded-full border border-current text-[10px]">
              {index < step ? <Check size={11} aria-hidden="true" /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      <Card className="p-5 sm:p-6">
        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="internalName" label="Nombre interno" required value={details.internalName} maxLength={80} help="Solo lo ve el equipo." error={errors.internalName} onChange={(v) => setField("internalName", v)} />
            <TextField id="publicName" label="Nombre público" required value={details.publicName} maxLength={80} help="Título que verán los visitantes." error={errors.publicName} onChange={(v) => setField("publicName", v)} />
            <TextField id="campaign" label="Campaña" value={details.campaign} maxLength={80} error={errors.campaign} onChange={(v) => setField("campaign", v)} />
            <div>
              <label htmlFor="company" className="crm-label">Empresa</label>
              <input id="company" readOnly value={companyName} className="crm-field" />
            </div>
            <TextField id="slug" label="Dirección provisional" required value={details.slug} maxLength={60} help={`/p/${details.slug || "tu-landing"}`} error={errors.slug} onChange={(v) => { setSlugEdited(true); setField("slug", v); }} />
            <div className="sm:col-span-2">
              <label htmlFor="objective" className="crm-label">Objetivo</label>
              <textarea id="objective" value={details.objective} maxLength={300} onChange={(e) => setField("objective", e.target.value)} aria-invalid={errors.objective ? true : undefined} aria-describedby={errors.objective ? "objective-error" : undefined} className="crm-field" />
              {errors.objective && <p id="objective-error" className="crm-error">{errors.objective}</p>}
            </div>
          </div>
        )}

        {step === 1 && (
          <div role="group" aria-label="Plantilla" className="grid gap-4 md:grid-cols-3">
            {TEMPLATE_KEYS.map((key) => (
              <div key={key} className={clsx("relative rounded-2xl border p-3", template === key ? "border-ink" : "border-line-soft")}>
                <ScaledFrame src={demoSrc(key, palette ?? DEFAULT_PALETTE)} title={`Vista previa de ${TEMPLATES[key].label}`} width={1280} height={900} scale={0.22} lazy interactive={false} />
                <button type="button" aria-pressed={template === key} onClick={() => setTemplate(key)} className="mt-3 block w-full text-left after:absolute after:inset-0 after:rounded-2xl">
                  <span className="flex items-center gap-2 text-sm font-bold text-ink">
                    {template === key && <Check size={14} aria-hidden="true" />}
                    {TEMPLATES[key].label}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-secondary">{TEMPLATES[key].description}</span>
                </button>
              </div>
            ))}
          </div>
        )}

        {step === 2 && template && (
          <div className="space-y-4">
            <div role="group" aria-label="Paleta" className="flex flex-wrap gap-2">
              {PALETTE_KEYS.map((key) => (
                <Button key={key} type="button" size="sm" variant={palette === key ? "primary" : "secondary"} aria-pressed={palette === key} onClick={() => setPalette(key)}>
                  <span className="flex" aria-hidden="true">
                    {(["primary", "accent", "secondary", "background"] as const).map((token) => (
                      <span key={token} className="-ml-1 h-4 w-4 rounded-full border border-white first:ml-0" style={{ backgroundColor: PALETTES[key].tokens[token] }} />
                    ))}
                  </span>
                  {PALETTES[key].label}
                </Button>
              ))}
            </div>
            <ScaledFrame src={demoSrc(template, palette ?? DEFAULT_PALETTE)} title={`Vista previa de ${TEMPLATES[template].label} con ${PALETTES[palette ?? DEFAULT_PALETTE].label}`} width={1280} height={800} scale={0.6} />
          </div>
        )}

        {step === 3 && template && palette && (
          <dl className="grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2">
            {[
              ["Nombre interno", details.internalName],
              ["Nombre público", details.publicName],
              ["Empresa", companyName || "—"],
              ["Campaña", details.campaign || "—"],
              ["Dirección", `/p/${details.slug}`],
              ["Plantilla", TEMPLATES[template].label],
              ["Paleta", PALETTES[palette].label],
              ["Objetivo", details.objective || "—"],
            ].map(([term, value]) => (
              <div key={term}>
                <dt className="font-bold text-secondary">{term}</dt>
                <dd className="mt-0.5 break-words text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-6 flex flex-wrap justify-between gap-2 border-t border-line-soft pt-4">
          {step > 0 ? (
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setStep(step - 1)}>Atrás</Button>
          ) : <span />}
          {step === 0 && <Button type="button" onClick={nextFromDetails}>Siguiente</Button>}
          {step === 1 && <Button type="button" disabled={!template} onClick={() => setStep(2)}>Siguiente</Button>}
          {step === 2 && <Button type="button" disabled={!palette} onClick={() => setStep(3)}>Siguiente</Button>}
          {step === 3 && <Button type="button" disabled={pending} onClick={create}>{pending ? "Creando…" : "Crear borrador"}</Button>}
        </div>
      </Card>
    </div>
  );
}

function TextField({ id, label, value, onChange, error, help, required, maxLength }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
  required?: boolean;
  maxLength: number;
}) {
  const describedBy = error ? `${id}-error` : help ? `${id}-help` : undefined;
  return (
    <div>
      <label htmlFor={id} className={clsx("crm-label", required && "crm-label-required")}>{label}</label>
      <input id={id} value={value} maxLength={maxLength} required={required} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className="crm-field" />
      {error ? <p id={`${id}-error`} className="crm-error">{error}</p> : help && <p id={`${id}-help`} className="crm-help">{help}</p>}
    </div>
  );
}

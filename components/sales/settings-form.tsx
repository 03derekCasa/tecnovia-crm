"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveCompanySettingsAction, uploadLogoAction } from "@/app/(crm)/settings/actions";
import { SubmitButton } from "@/components/forms/submit-button";
import { validateLogoFile } from "@/lib/sales/logo";
import type { CompanySettings } from "@/lib/sales/types";

type FieldProps = {
  name: string;
  label: string;
  defaultValue: string | number | null;
  error?: string;
  disabled: boolean;
  required?: boolean;
  help?: string;
  inputMode?: "numeric" | "decimal";
  maxLength?: number;
};

const logoPreview = "mb-2 h-12 w-auto max-w-[200px] rounded-lg border border-[#E3E2EC] bg-white object-contain p-1";

function Field({ name, label, defaultValue, error, disabled, required, help, inputMode, maxLength }: FieldProps) {
  const id = `settings-${name}`;
  return (
    <div>
      <label className={`crm-label${required ? " crm-label-required" : ""}`} htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        defaultValue={defaultValue ?? ""}
        disabled={disabled}
        required={required}
        inputMode={inputMode}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : help ? `${id}-help` : undefined}
        className="crm-field"
      />
      {error ? <p id={`${id}-error`} className="crm-error">{error}</p> : help ? <p id={`${id}-help`} className="crm-help">{help}</p> : null}
    </div>
  );
}

export function SettingsForm({ settings, logoUrl, isAdmin }: { settings: CompanySettings; logoUrl: string | null; isAdmin: boolean }) {
  const router = useRouter();
  const [state, formAction, isPending] =useActionState(saveCompanySettingsAction, null);
  const [uploading, setUploading] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const readOnly = !isAdmin;
  const errors = state && !state.ok ? state.fieldErrors ?? {} : {};

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message);
      router.refresh();
    } else {
      toast.error(state.message);
    }
  }, [state, router]);

  async function uploadLogo(file: File | undefined) {
    if (!file || uploading) return;
    const reset = () => {
      if (logoInput.current) logoInput.current.value = "";
    };
    const invalid = validateLogoFile(file);
    if (invalid) {
      toast.error(invalid);
      reset();
      return;
    }
    const formData = new FormData();
    formData.set("logo", file);
    setUploading(true);
    try {
      const result = await uploadLogoAction(formData);
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    } catch (error) {
      console.error("Logo upload failed", error);
      toast.error(error instanceof Error && error.message ? error.message : "No se pudo subir el logo. Inténtalo de nuevo.");
    } finally {
      setUploading(false);
      reset();
    }
  }

  const field = (name: keyof CompanySettings, formName: string, label: string, extra: Partial<FieldProps> = {}) => (
    <Field name={formName} label={label} defaultValue={settings[name] as string | number | null} error={errors[formName]} disabled={readOnly} {...extra} />
  );

  return (
    // onSubmit instead of action=: React 19 resets uncontrolled fields after a form action, which would wipe the input on validation errors.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="crm-card rounded-2xl p-5">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Datos de empresa</h3>
        <p className="crm-form-copy">Aparecen en presupuestos, pedidos y facturas.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {field("trade_name", "tradeName", "Nombre comercial", { required: true, maxLength: 200 })}
          {field("legal_name", "legalName", "Razón social", { maxLength: 200 })}
          {field("tax_id", "taxId", "NIF", { maxLength: 50 })}
          {field("address", "address", "Dirección", { maxLength: 250 })}
          {field("city", "city", "Ciudad", { maxLength: 120 })}
          {field("postal_code", "postalCode", "CP", { maxLength: 20 })}
          {field("country", "country", "País", { maxLength: 100 })}
          {field("email", "email", "Email", { maxLength: 200 })}
          {field("phone", "phone", "Teléfono", { maxLength: 40 })}
          <div>
            <label className="crm-label" htmlFor="settings-logo">Logo</label>
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, no need for the image optimizer
              <img src={logoUrl} alt="Logo de la empresa" className={logoPreview} />
            ) : (
              <figure className="mb-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- small static preview, same markup as the uploaded logo */}
                <img src="/brand/tecnovia-logo.png" alt="Logo por defecto de Tecnovia" className={logoPreview} />
                <figcaption className="crm-help">Logo por defecto (Tecnovia)</figcaption>
              </figure>
            )}
            {isAdmin && (
              <input
                ref={logoInput}
                id="settings-logo"
                type="file"
                accept="image/png,image/jpeg"
                disabled={uploading}
                onChange={(event) => uploadLogo(event.target.files?.[0])}
                className="crm-field py-2"
              />
            )}
            <p className="crm-help">PNG o JPG, máximo 1 MB.</p>
          </div>
        </div>
      </section>

      <section className="crm-form-section">
        <h3 className="crm-form-title">Ventas</h3>
        <p className="crm-form-copy">Valores por defecto para nuevos presupuestos y facturas.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {field("quote_validity_days", "quoteValidityDays", "Validez del presupuesto (días)", { required: true, inputMode: "numeric" })}
          {field("invoice_due_days", "invoiceDueDays", "Vencimiento de facturas (días)", { required: true, inputMode: "numeric" })}
          {field("default_tax_rate", "defaultTaxRate", "IVA por defecto (%)", { required: true, inputMode: "decimal" })}
          <div>
            <label className="crm-label crm-label-required" htmlFor="settings-currency">Moneda</label>
            <select id="settings-currency" name="currency" defaultValue={settings.currency} disabled={readOnly} className="crm-field">
              <option value="EUR">EUR</option>
            </select>
            <p className="crm-help">Preparado para otras monedas</p>
          </div>
          {field("quote_prefix", "quotePrefix", "Serie presupuestos", { required: true, maxLength: 6 })}
          {field("order_prefix", "orderPrefix", "Serie pedidos", { required: true, maxLength: 6 })}
          {field("invoice_prefix", "invoicePrefix", "Serie facturas", { required: true, maxLength: 6 })}
        </div>
      </section>

      {isAdmin && (
        <div className="mt-6 flex justify-end">
          <SubmitButton pending={isPending}>Guardar configuración</SubmitButton>
        </div>
      )}
    </form>
  );
}

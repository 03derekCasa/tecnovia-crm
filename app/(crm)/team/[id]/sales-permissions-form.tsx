"use client";
import { useState } from "react";
import { Save } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";

type Flags = { salesEnabled: boolean; canViewCosts: boolean; canManageInvoices: boolean; canManageProducts: boolean };

const DEPENDENT: { name: keyof Omit<Flags, "salesEnabled">; label: string }[] = [
  { name: "canViewCosts", label: "Ver costes" },
  { name: "canManageInvoices", label: "Gestionar facturas y cobros" },
  { name: "canManageProducts", label: "Gestionar productos" },
];

export function SalesPermissionsForm({ action, initial }: { action: (formData: FormData) => void | Promise<void>; initial: Flags }) {
  const [salesEnabled, setSalesEnabled] = useState(initial.salesEnabled);

  return (
    <form action={action} className="crm-card rounded-2xl p-5 sm:p-6">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Permisos de ventas</h3>
        <p className="crm-form-copy">Los administradores ya tienen todos los permisos de ventas.</p>
        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-[#111116]" htmlFor="salesEnabled">
            <input id="salesEnabled" type="checkbox" name="salesEnabled" checked={salesEnabled} onChange={(e) => setSalesEnabled(e.target.checked)} />
            Puede vender
          </label>
          {DEPENDENT.map(({ name, label }) => (
            <label key={name} className="flex items-center gap-2 text-xs font-semibold text-[#111116]" htmlFor={name}>
              <input id={name} type="checkbox" name={name} defaultChecked={initial[name]} disabled={!salesEnabled} />
              {label}
            </label>
          ))}
          <p className="crm-help">Los demás permisos solo se aplican si &quot;Puede vender&quot; está activado.</p>
        </div>
      </section>
      <div className="mt-6 flex justify-end border-t border-[#E3E2EC] pt-5"><SubmitButton pendingText="Guardando permisos…"><Save size={14} /> Guardar permisos</SubmitButton></div>
    </form>
  );
}

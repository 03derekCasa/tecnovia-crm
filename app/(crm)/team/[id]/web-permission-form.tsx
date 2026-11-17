import { Save } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";

export function WebPermissionForm({ action, initial }: { action: (formData: FormData) => void | Promise<void>; initial: boolean }) {
  return (
    <form action={action} className="crm-card rounded-2xl p-5 sm:p-6">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Páginas web</h3>
        <p className="crm-form-copy">Los administradores ya pueden gestionar y publicar páginas web.</p>
        <div className="mt-4 space-y-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-ink" htmlFor="canManageWeb">
            <input id="canManageWeb" type="checkbox" name="canManageWeb" defaultChecked={initial} />
            Puede gestionar páginas web
          </label>
          <p className="crm-help">Publicar una página sigue reservado a los administradores.</p>
        </div>
      </section>
      <div className="mt-6 flex justify-end border-t border-line-soft pt-5"><SubmitButton pendingText="Guardando permisos…"><Save size={14} /> Guardar permisos</SubmitButton></div>
    </form>
  );
}

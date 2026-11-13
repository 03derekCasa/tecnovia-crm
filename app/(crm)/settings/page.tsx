import { requireUser } from "@/lib/auth";
import { getSalesPermissions } from "@/lib/sales/permissions";
import { getCompanySettings, getCompanyLogoUrl } from "@/lib/services/sales/settings";
import { SettingsForm } from "@/components/sales/settings-form";
import { UserRound, ShieldCheck, Database, Palette } from "lucide-react";

export default async function SettingsPage() {
  const { user, profile } = await requireUser();
  const permissions = getSalesPermissions(profile);
  const [settings, logoUrl] = permissions.canSell
    ? await Promise.all([getCompanySettings(), getCompanyLogoUrl()])
    : [null, null];

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Workspace</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-ink">Configuración</h2>
        <p className="mt-1 text-xs text-secondary">Información básica del entorno actual.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="crm-card rounded-2xl p-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><UserRound size={17} /></span>
            <div>
              <h3 className="text-xs font-bold text-ink">Cuenta</h3>
              <p className="text-[10px] text-muted">Usuario autenticado</p>
            </div>
          </div>
          <dl className="mt-5 space-y-3 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-muted">Email</dt>
              <dd className="truncate font-medium text-secondary">{user.email || "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">Rol</dt>
              <dd className="font-medium text-secondary">{permissions.isAdmin ? "Administrador" : "Empleado"}</dd>
            </div>
          </dl>
        </section>

        <section className="crm-card rounded-2xl p-5">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-card p-4"><ShieldCheck size={18} className="mx-auto text-brand-700" /><p className="mt-2 text-[10px] font-bold text-secondary">RLS activo</p></div>
            <div className="rounded-xl bg-card p-4"><Database size={18} className="mx-auto text-brand-600" /><p className="mt-2 text-[10px] font-bold text-secondary">Supabase</p></div>
            <div className="rounded-xl bg-card p-4"><Palette size={18} className="mx-auto text-brand-700" /><p className="mt-2 text-[10px] font-bold text-secondary">Tecnovia UI</p></div>
          </div>
        </section>
      </div>

      {settings && <SettingsForm settings={settings} logoUrl={logoUrl} isAdmin={permissions.isAdmin} />}
    </div>
  );
}

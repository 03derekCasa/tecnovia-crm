import Link from "next/link";
import { listEmployees } from "@/lib/services/people";
import { createWorkspaceUserAction } from "./actions";
import { Plus, ShieldCheck, UserRound, ArrowUpRight, UsersRound } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";
import { EmptyState } from "@/components/ui/empty-state";

export default async function TeamPage() {
  const employees = await listEmployees();
  const admins = employees.filter((e:any)=>e.role === "ADMIN").length;

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="crm-kicker">Personas</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Equipo</h2>
          <p className="mt-1 text-xs text-[#55545F]">Gestiona fichas de trabajadores, roles, documentación y acceso al workspace.</p>
        </div>
        <div className="flex gap-2">
          <span className="rounded-xl bg-white px-3 py-2 text-[10px] font-semibold text-[#55545F] shadow-sm ring-1 ring-[#E3E2EC]"><b className="text-[#111116]">{employees.length}</b> usuarios</span>
          <span className="rounded-xl bg-brand-50 px-3 py-2 text-[10px] font-semibold text-brand-700"><b>{admins}</b> admins</span>
        </div>
      </header>

      <details className="crm-card group rounded-2xl">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-xs font-bold text-[#111116]">
          <span className="inline-flex items-center gap-2"><Plus size={14} className="text-brand-700"/> Crear usuario</span>
          <span className="text-[10px] font-medium text-[#8A8996] group-open:hidden">Empleado o administrador</span>
        </summary>
        <form action={createWorkspaceUserAction} encType="multipart/form-data" className="border-t border-[#E3E2EC] p-5 sm:p-6">
          <section className="crm-form-section">
            <h3 className="crm-form-title">Ficha del trabajador</h3>
            <p className="crm-form-copy">Nombre, fotografía y puesto. La ficha podrá ampliarse después.</p>
            <div className="mt-4 space-y-4">
              <div><label className="crm-label" htmlFor="employee-first">Nombre</label><input id="employee-first" name="firstName" className="crm-field" /></div>
              <div><label className="crm-label" htmlFor="employee-last">Apellidos</label><input id="employee-last" name="lastName" className="crm-field" /></div>
              <div><label className="crm-label" htmlFor="employee-job">Puesto</label><input id="employee-job" name="jobTitle" className="crm-field" placeholder="Ej. Desarrollador backend" /></div>
              <div><label className="crm-label" htmlFor="employee-dept">Departamento</label><input id="employee-dept" name="department" className="crm-field" placeholder="Ej. Tecnología" /></div>
              <div><label className="crm-label" htmlFor="employee-avatar">Foto</label><input id="employee-avatar" name="avatar" type="file" accept="image/*" className="block w-full rounded-[10px] border border-dashed border-[#D2D1DD] bg-[#F4F4F8] px-3 py-3 text-[10px] text-[#55545F]" /></div>
            </div>
          </section>

          <section className="crm-form-section">
            <h3 className="crm-form-title">Acceso</h3>
            <p className="crm-form-copy">Credenciales iniciales y nivel de permisos.</p>
            <div className="mt-4 space-y-4">
              <div><label className="crm-label crm-label-required" htmlFor="employee-email">Email</label><input id="employee-email" name="email" type="email" required className="crm-field" /><p className="crm-help">Será el correo utilizado para iniciar sesión.</p></div>
              <div><label className="crm-label crm-label-required" htmlFor="employee-password">Contraseña inicial</label><input id="employee-password" name="password" type="password" minLength={8} required className="crm-field" /><p className="crm-help">Mínimo 8 caracteres.</p></div>
              <div><label className="crm-label" htmlFor="employee-role">Rol</label><select id="employee-role" name="role" className="crm-field"><option value="EMPLOYEE">Empleado</option><option value="ADMIN">Administrador</option></select><p className="crm-help">Los administradores pueden ver RRHH, nóminas y solicitudes del equipo.</p></div>
            </div>
          </section>

          <div className="mt-6 flex justify-end border-t border-[#E3E2EC] pt-5"><SubmitButton pendingText="Creando usuario…"><Plus size={14}/> Crear usuario</SubmitButton></div>
        </form>
      </details>

      {employees.length === 0 ? (
        <EmptyState icon={<UsersRound size={20}/>} title="Todavía no hay usuarios" description="Crea el primer trabajador para empezar a gestionar el equipo." />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-4"><div className="flex items-center gap-2"><UsersRound size={15} className="text-brand-700"/><h3 className="text-sm font-bold text-[#111116]">Directorio interno</h3></div></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]"><tr><th className="px-5 py-3">Usuario</th><th className="px-4 py-3">Rol</th><th className="px-4 py-3">Puesto</th><th className="px-4 py-3">Departamento</th><th className="px-5 py-3 text-right">Ficha</th></tr></thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {employees.map((e:any)=>{
                  const name = [e.first_name,e.last_name].filter(Boolean).join(" ") || e.email;
                  return <tr key={e.id} className="crm-table-row">
                    <td className="px-5 py-3.5"><div className="flex items-center gap-3">{e.avatar_url ? <img src={e.avatar_url} alt={name} className="h-9 w-9 rounded-xl object-cover ring-1 ring-[#E3E2EC]"/> : <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#F4F4F8] text-[10px] font-black text-[#55545F]">{(e.first_name?.[0] || e.email?.[0] || "U").toUpperCase()}</span>}<div><Link href={`/team/${e.id}`} className="text-xs font-bold text-[#111116] hover:underline">{name}</Link><p className="mt-0.5 text-[10px] text-[#8A8996]">{e.email}</p></div></div></td>
                    <td className="px-4 py-3.5">{e.role === "ADMIN" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[9px] font-bold text-brand-700"><ShieldCheck size={11}/> Admin</span> : <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F4F4F8] px-2.5 py-1 text-[9px] font-bold text-[#55545F]"><UserRound size={11}/> Empleado</span>}</td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{e.job_title || "—"}</td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{e.department || "—"}</td>
                    <td className="px-5 py-3.5 text-right"><Link href={`/team/${e.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-[#F4F4F8] px-2.5 text-[10px] font-bold text-[#55545F] hover:bg-brand-50 hover:text-brand-700">Abrir <ArrowUpRight size={12}/></Link></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

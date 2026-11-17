import { notFound } from "next/navigation";
import { getEmployee } from "@/lib/services/people";
import { Save, FileText, WalletCards, UploadCloud, ExternalLink, ClipboardList, UserRound, CalendarDays, ListChecks } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { updateEmployeeAction, addDocumentAction, addPayrollAction, uploadAvatarAction, updateSalesPermissionsAction, updateWebPermissionAction } from "./actions";
import { SalesPermissionsForm } from "./sales-permissions-form";
import { WebPermissionForm } from "./web-permission-form";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { SubmitButton } from "@/components/forms/submit-button";

const MONTHS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];

export default async function EmployeeDetailPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { profile, documents, payrolls, requests } = await getEmployee(params.id);
  if (!profile) notFound();
  const name = [profile.first_name,profile.last_name].filter(Boolean).join(" ") || profile.email;

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Equipo", href: "/team" }, { label: name }]} />

      <section className="crm-card overflow-hidden rounded-2xl">
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              {profile.avatar_url ? <img src={profile.avatar_url} alt={name} className="h-14 w-14 rounded-2xl object-cover ring-1 ring-line-soft"/> : <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-sm font-black text-brand-700">{(profile.first_name?.[0] || profile.email?.[0] || "U").toUpperCase()}</span>}
              <div><p className="crm-kicker">{profile.role === "ADMIN" ? "Administrador" : "Empleado"}</p><h2 className="mt-1 text-xl font-bold tracking-[-.035em] text-ink">{name}</h2><p className="mt-1 text-xs text-secondary">{profile.job_title || "Sin puesto definido"}{profile.department ? ` · ${profile.department}` : ""}</p></div>
            </div>
            <form action={uploadAvatarAction.bind(null, params.id)} encType="multipart/form-data" className="flex flex-wrap items-end gap-2">
              <div><label className="crm-label" htmlFor="avatar">Foto de perfil</label><input id="avatar" type="file" name="avatar" accept="image/*" required className="block max-w-56 rounded-[10px] border border-line-strong bg-white px-2 py-2 text-[9px] text-secondary"/></div>
              <SubmitButton variant="secondary" pendingText="Subiendo…" className="min-h-10">Subir foto</SubmitButton>
            </form>
          </div>
        </div>
        <SectionTabs items={[{ label: "Ficha", href: "#ficha", active: true }, { label: `Documentos (${documents.length})`, href: "#documentos" }, { label: `Nóminas (${payrolls.length})`, href: "#nominas" }, { label: `Solicitudes (${requests.length})`, href: "#solicitudes" }]} />
      </section>

      <div id="ficha" className="grid scroll-mt-24 grid-cols-1 gap-4 xl:grid-cols-[1.15fr_.85fr]">
        <form action={updateEmployeeAction.bind(null, params.id)} className="crm-card rounded-2xl p-5 sm:p-6">
          <section className="crm-form-section">
            <h3 className="crm-form-title">Datos laborales</h3>
            <p className="crm-form-copy">Información principal de la ficha del trabajador.</p>
            <div className="mt-4 space-y-4">
              <div><label className="crm-label" htmlFor="firstName">Nombre</label><input id="firstName" name="firstName" defaultValue={profile.first_name || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="lastName">Apellidos</label><input id="lastName" name="lastName" defaultValue={profile.last_name || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="role">Rol</label><select id="role" name="role" defaultValue={profile.role} className="crm-field"><option value="EMPLOYEE">Empleado</option><option value="ADMIN">Administrador</option></select></div>
              <div><label className="crm-label" htmlFor="jobTitle">Puesto</label><input id="jobTitle" name="jobTitle" defaultValue={profile.job_title || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="department">Departamento</label><input id="department" name="department" defaultValue={profile.department || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="startDate">Fecha de alta</label><input id="startDate" type="date" name="startDate" defaultValue={profile.start_date || ""} className="crm-field"/></div>
            </div>
          </section>

          <section className="crm-form-section">
            <h3 className="crm-form-title">Contacto y emergencia</h3>
            <div className="mt-4 space-y-4">
              <div><label className="crm-label" htmlFor="phone">Teléfono</label><input id="phone" name="phone" defaultValue={profile.phone || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="emergencyContact">Contacto de emergencia</label><input id="emergencyContact" name="emergencyContact" defaultValue={profile.emergency_contact || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="address">Dirección</label><input id="address" name="address" defaultValue={profile.address || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="city">Ciudad</label><input id="city" name="city" defaultValue={profile.city || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="postalCode">Código postal</label><input id="postalCode" name="postalCode" defaultValue={profile.postal_code || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="country">País</label><input id="country" name="country" defaultValue={profile.country || ""} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="notes">Notas internas</label><textarea id="notes" name="notes" rows={4} defaultValue={profile.notes || ""} className="crm-field"/></div>
            </div>
          </section>

          <div className="mt-6 flex justify-end border-t border-line-soft pt-5"><SubmitButton pendingText="Guardando datos…"><Save size={14}/> Guardar ficha</SubmitButton></div>
        </form>

        <div className="space-y-4">
          <SalesPermissionsForm
            action={updateSalesPermissionsAction.bind(null, params.id)}
            initial={{ salesEnabled: profile.sales_enabled === true, canViewCosts: profile.can_view_costs === true, canManageInvoices: profile.can_manage_invoices === true, canManageProducts: profile.can_manage_products === true }}
          />
          <WebPermissionForm action={updateWebPermissionAction.bind(null, params.id)} initial={profile.can_manage_web === true} />
          <section id="documentos" className="crm-card scroll-mt-24 rounded-2xl p-5">
            <div className="flex items-center gap-2"><FileText size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Añadir documento</h3></div>
            <form action={addDocumentAction.bind(null, params.id)} className="mt-4 space-y-4" encType="multipart/form-data">
              <div><label className="crm-label crm-label-required" htmlFor="doc-title">Título</label><input id="doc-title" name="title" required className="crm-field" placeholder="Ej. Contrato de trabajo"/></div>
              <div><label className="crm-label" htmlFor="doc-category">Categoría</label><select id="doc-category" name="category" className="crm-field"><option value="GENERAL">General</option><option value="CONTRACT">Contrato</option><option value="POLICY">Política</option><option value="CERTIFICATE">Certificado</option></select></div>
              <div><label className="crm-label" htmlFor="doc-url">URL externa</label><input id="doc-url" name="fileUrl" type="url" className="crm-field"/><p className="crm-help">Opcional si subes el archivo directamente.</p></div>
              <div><label className="crm-label" htmlFor="doc-file">Archivo</label><input id="doc-file" type="file" name="file" className="block w-full rounded-[10px] border border-dashed border-line-strong bg-card px-3 py-3 text-[10px] text-secondary"/></div>
              <SubmitButton pendingText="Guardando documento…"><UploadCloud size={14}/> Guardar documento</SubmitButton>
            </form>
          </section>

          <section id="nominas" className="crm-card scroll-mt-24 rounded-2xl p-5">
            <div className="flex items-center gap-2"><WalletCards size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Publicar nómina</h3></div>
            <form action={addPayrollAction.bind(null, params.id)} className="mt-4 space-y-4" encType="multipart/form-data">
              <div><label className="crm-label" htmlFor="payroll-year">Año</label><input id="payroll-year" name="year" type="number" min="2000" max="2200" defaultValue={new Date().getFullYear()} className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="payroll-month">Mes</label><select id="payroll-month" name="month" defaultValue={new Date().getMonth()+1} className="crm-field">{MONTHS.map((m,i)=><option key={m} value={i+1}>{m}</option>)}</select></div>
              <div><label className="crm-label" htmlFor="gross">Bruto</label><input id="gross" name="grossAmount" type="number" step="0.01" min="0" className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="net">Neto</label><input id="net" name="netAmount" type="number" step="0.01" min="0" className="crm-field"/></div>
              <div><label className="crm-label" htmlFor="payroll-file">PDF de nómina</label><input id="payroll-file" type="file" name="file" accept="application/pdf" className="block w-full rounded-[10px] border border-dashed border-line-strong bg-card px-3 py-3 text-[10px] text-secondary"/></div>
              <SubmitButton pendingText="Publicando nómina…">Publicar nómina</SubmitButton>
            </form>
          </section>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <section className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><FileText size={14} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Documentos</h3></div><span className="text-[10px] text-muted">{documents.length}</span></div><div className="mt-3 divide-y divide-line-soft">{documents.map((d:any)=><div key={d.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-xs font-semibold text-ink">{d.title}</p><p className="text-[9px] uppercase text-muted">{d.category}</p></div>{d.signed_url && <a href={d.signed_url} target="_blank" rel="noreferrer" className="grid h-8 w-8 place-items-center rounded-lg bg-card text-secondary hover:bg-brand-50 hover:text-brand-700"><ExternalLink size={13}/></a>}</div>)}{documents.length===0&&<p className="py-6 text-center text-[10px] text-muted">Todavía no hay documentos.</p>}</div></section>
        <section className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><WalletCards size={14} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Nóminas</h3></div><span className="text-[10px] text-muted">{payrolls.length}</span></div><div className="mt-3 divide-y divide-line-soft">{payrolls.slice(0,6).map((p:any)=><div key={p.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-xs font-semibold text-ink">{MONTHS[p.period_month-1]} {p.period_year}</p><p className="text-[10px] text-muted">Neto {new Intl.NumberFormat("es-ES",{style:"currency",currency:p.currency||"EUR"}).format(Number(p.net_amount||0))}</p></div>{p.signed_url && <a href={p.signed_url} target="_blank" rel="noreferrer" className="grid h-8 w-8 place-items-center rounded-lg bg-card text-secondary hover:bg-brand-50 hover:text-brand-700"><ExternalLink size={13}/></a>}</div>)}{payrolls.length===0&&<p className="py-6 text-center text-[10px] text-muted">Todavía no hay nóminas.</p>}</div></section>
        <section id="solicitudes" className="crm-card scroll-mt-24 rounded-2xl p-5"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><ClipboardList size={14} className="text-brand-700"/><h3 className="text-xs font-bold text-ink">Solicitudes internas</h3></div><span className="text-[10px] text-muted">{requests.length}</span></div><div className="mt-3 divide-y divide-line-soft">{requests.slice(0,6).map((r:any)=><div key={r.id} className="py-3"><div className="flex items-center justify-between gap-2"><p className="truncate text-xs font-semibold text-ink">{r.subject}</p><StatusBadge status={r.status}/></div><p className="mt-1 text-[10px] text-muted">{r.type}</p></div>)}{requests.length===0&&<p className="py-6 text-center text-[10px] text-muted">Sin solicitudes internas.</p>}</div></section>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <a href="/attendance" className="crm-card flex items-center gap-3 rounded-2xl p-4 hover:bg-card"><UserRound size={17} className="text-brand-700"/><div><p className="text-xs font-bold text-ink">Horarios</p><p className="text-[10px] text-muted">Fichajes y jornada</p></div></a>
        <a href="/calendar" className="crm-card flex items-center gap-3 rounded-2xl p-4 hover:bg-card"><CalendarDays size={17} className="text-attention-700"/><div><p className="text-xs font-bold text-ink">Ausencias</p><p className="text-[10px] text-muted">Permisos y coberturas</p></div></a>
        <a href="/onboarding" className="crm-card flex items-center gap-3 rounded-2xl p-4 hover:bg-card"><ListChecks size={17} className="text-brand-700"/><div><p className="text-xs font-bold text-ink">Check de inicio</p><p className="text-[10px] text-muted">Tareas de incorporación</p></div></a>
      </div>
    </div>
  );
}

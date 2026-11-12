import { listAdmissions } from "@/lib/services/hr-extended";
import { createCandidateAction, updateCandidateStatusAction, hireCandidateAction } from "./actions";
import { FileText, UserPlus2, ExternalLink, BriefcaseBusiness, Mail, CheckCircle2, Users } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { EntryTabs } from "@/components/navigation/section-tabs";

export default async function AdmissionsPage() {
  const candidates = await listAdmissions();
  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Talento</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Procesos de admisión</h2>
        <p className="mt-1 max-w-2xl text-xs text-[#55545F]">Registra candidaturas, adjunta el CV y avanza cada proceso hasta convertir una contratación en empleado.</p>
      </header>
      <EntryTabs entry="talent" />

      <details className="crm-card rounded-2xl" open={candidates.length === 0}>
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-xs font-bold text-[#111116]"><span className="inline-flex items-center gap-2"><UserPlus2 size={14} className="text-brand-700"/> Añadir candidatura</span><span className="text-[10px] font-medium text-[#8A8996]">Nuevo proceso</span></summary>
        <form action={createCandidateAction} encType="multipart/form-data" className="border-t border-[#E3E2EC] p-5 sm:p-6">
          <section className="crm-form-section">
            <h3 className="crm-form-title">Datos del candidato</h3>
            <p className="crm-form-copy">Los campos obligatorios están marcados. No usamos el placeholder como etiqueta.</p>
            <div className="mt-4 max-w-2xl space-y-4">
              <div><label className="crm-label crm-label-required" htmlFor="candidate-first">Nombre</label><input id="candidate-first" name="firstName" required className="crm-field" /></div>
              <div><label className="crm-label" htmlFor="candidate-last">Apellidos</label><input id="candidate-last" name="lastName" className="crm-field" /></div>
              <div><label className="crm-label crm-label-required" htmlFor="candidate-email">Email</label><input id="candidate-email" name="email" type="email" required className="crm-field" /></div>
              <div><label className="crm-label" htmlFor="candidate-phone">Teléfono</label><input id="candidate-phone" name="phone" type="tel" className="crm-field" /></div>
            </div>
          </section>

          <section className="crm-form-section">
            <h3 className="crm-form-title">Vacante</h3>
            <div className="mt-4 max-w-2xl space-y-4">
              <div><label className="crm-label" htmlFor="candidate-job">Puesto</label><input id="candidate-job" name="jobTitle" className="crm-field" /></div>
              <div><label className="crm-label" htmlFor="candidate-department">Departamento</label><input id="candidate-department" name="department" className="crm-field" /></div>
              <div><label className="crm-label" htmlFor="candidate-notes">Notas de selección</label><textarea id="candidate-notes" name="notes" rows={4} className="crm-field" placeholder="Resumen de la entrevista, disponibilidad, expectativas…" /></div>
              <div><label className="crm-label" htmlFor="candidate-cv">Currículum PDF</label><input id="candidate-cv" className="block w-full rounded-[10px] border border-dashed border-[#D2D1DD] bg-[#F4F4F8] px-3 py-3 text-[10px] text-[#55545F]" type="file" name="cv" accept="application/pdf"/><p className="crm-help">Adjunta el CV para conservarlo en el expediente del proceso.</p></div>
            </div>
          </section>

          <div className="mt-6 flex justify-end border-t border-[#E3E2EC] pt-5"><SubmitButton pendingText="Creando proceso…"><UserPlus2 size={14}/> Crear proceso</SubmitButton></div>
        </form>
      </details>

      {candidates.length === 0 ? (
        <EmptyState icon={<Users size={20}/>} title="Todavía no hay procesos de admisión" description="Crea una candidatura para empezar a gestionar el proceso de selección." />
      ) : (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {candidates.map((c:any)=><article key={c.id} className="crm-card rounded-2xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-[#111116]">{c.first_name} {c.last_name||''}</h3><StatusBadge status={c.status} label={c.status === 'NEW' ? 'Nuevo' : undefined}/></div><p className="mt-1 flex items-center gap-1.5 text-[10px] text-[#8A8996]"><Mail size={11}/>{c.email}</p><p className="mt-1 flex items-center gap-1.5 text-[10px] text-[#8A8996]"><BriefcaseBusiness size={11}/>{c.job_title||'Puesto por definir'}{c.department?` · ${c.department}`:''}</p></div>
              {c.cv_signed_url&&<a href={c.cv_signed_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-[9px] bg-[#F4F4F8] px-2.5 py-1.5 text-[10px] font-bold text-[#55545F] hover:bg-brand-50 hover:text-brand-700"><ExternalLink size={12}/> Ver CV</a>}
            </div>
            {c.notes&&<p className="mt-4 rounded-xl bg-[#F4F4F8] p-3 text-xs leading-5 text-[#55545F]">{c.notes}</p>}
            {c.status!=='HIRED'&&c.status!=='REJECTED'&&<div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E3E2EC] pt-4">
              {c.status!=='INTERVIEW'&&<form action={updateCandidateStatusAction.bind(null,c.id,'INTERVIEW')}><SubmitButton variant="secondary" pendingText="Actualizando…" className="min-h-8 px-2.5 text-[9px]">Pasar a entrevista</SubmitButton></form>}
              {c.status!=='OFFER'&&<form action={updateCandidateStatusAction.bind(null,c.id,'OFFER')}><SubmitButton variant="accent" pendingText="Actualizando…" className="min-h-8 px-2.5 text-[9px]">Hacer oferta</SubmitButton></form>}
              <form action={updateCandidateStatusAction.bind(null,c.id,'REJECTED')}><SubmitButton variant="danger" pendingText="Descartando…" className="min-h-8 px-2.5 text-[9px]">Descartar candidato</SubmitButton></form>
              <details className="ml-auto"><summary className="cursor-pointer list-none rounded-[9px] bg-[#111116] px-3 py-2 text-[9px] font-bold text-white">Contratar candidato</summary><form action={hireCandidateAction.bind(null,c.id)} className="mt-2 w-64 rounded-xl border border-[#E3E2EC] bg-white p-3 shadow-soft"><label className="crm-label crm-label-required" htmlFor={`hire-${c.id}`}>Contraseña inicial</label><input id={`hire-${c.id}`} name="password" type="password" minLength={8} required className="crm-field"/><p className="crm-help">Mínimo 8 caracteres. Al contratar se crea automáticamente su ficha y checklist de inicio.</p><SubmitButton pendingText="Creando empleado…" className="mt-3 w-full"><CheckCircle2 size={11}/> Crear empleado</SubmitButton></form></details>
            </div>}
          </article>)}
        </div>
      )}
    </div>
  );
}

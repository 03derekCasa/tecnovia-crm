import { requireUser } from "@/lib/auth";
import { getMyWorkspace } from "@/lib/services/people";
import { listEmployeeRequestsForAdmin } from "@/lib/services/hr";
import { StatusBadge } from "@/components/ui/badge";
import { ClipboardList, Plus, Check, X, MessageSquareText } from "lucide-react";
import { createInternalRequestAction, reviewInternalRequestAction } from "./actions";
import { format } from "date-fns";
import { SubmitButton } from "@/components/forms/submit-button";
import { EmptyState } from "@/components/ui/empty-state";
import { EntryTabs } from "@/components/navigation/section-tabs";

const TYPE_LABELS: Record<string,string> = { GENERAL:"General", HR:"RRHH", DOCUMENT:"Documento", PAYROLL:"Nómina", SCHEDULE:"Horario", OTHER:"Otro" };

export default async function EmployeeRequestsPage() {
  const { profile } = await requireUser();
  const isAdmin = profile.role === "ADMIN";
  const requests = isAdmin ? (await listEmployeeRequestsForAdmin()).filter((r:any) => r.requester?.role !== "ADMIN") : (await getMyWorkspace()).requests;

  return (
    <div className="space-y-5">
      <header><p className="crm-kicker">{isAdmin ? "Bandeja del equipo" : "Mi espacio"}</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">{isAdmin ? "Solicitudes internas" : "Mis solicitudes"}</h2><p className="mt-1 text-xs text-[#55545F]">{isAdmin ? "Revisa y responde peticiones de empleados." : "Pide documentación, consulta RRHH, comunica una incidencia o plantea una petición."}</p></header>
      <EntryTabs entry="absences" />

      {!isAdmin && <details className="crm-card group rounded-2xl" open={requests.length===0}><summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-xs font-bold text-[#111116]"><span className="inline-flex items-center gap-2"><Plus size={14} className="text-brand-700"/> Nueva solicitud</span><span className="text-[10px] font-medium text-[#8A8996] group-open:hidden">Abrir formulario</span></summary><form action={createInternalRequestAction} className="border-t border-[#E3E2EC] p-5 sm:p-6">
        <div className="space-y-4">
          <div><label className="crm-label" htmlFor="request-type">Tipo</label><select id="request-type" name="type" className="crm-field">{Object.entries(TYPE_LABELS).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className="crm-label crm-label-required" htmlFor="request-subject">Asunto</label><input id="request-subject" name="subject" required className="crm-field"/></div>
          <div><label className="crm-label crm-label-required" htmlFor="request-message">Mensaje</label><textarea id="request-message" name="message" required rows={5} className="crm-field"/><p className="crm-help">Explica brevemente qué necesitas para que administración pueda responder sin pedir contexto adicional.</p></div>
        </div>
        <div className="mt-5 flex justify-end"><SubmitButton pendingText="Enviando solicitud…">Enviar solicitud</SubmitButton></div>
      </form></details>}

      {requests.length===0 ? <EmptyState icon={<ClipboardList size={20}/>} title="No hay solicitudes todavía" description={isAdmin ? "Las peticiones de empleados aparecerán aquí." : "Cuando envíes una solicitud podrás consultar aquí su estado y la respuesta."}/> : <div className="space-y-3">
        {requests.map((r:any)=>{
          const requester = r.requester;
          return <article key={r.id} className="crm-card rounded-2xl p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#F4F4F8] px-2 py-1 text-[9px] font-bold text-[#55545F]">{TYPE_LABELS[r.type] || r.type}</span><StatusBadge status={r.status}/></div><h3 className="mt-2 text-sm font-bold text-[#111116]">{r.subject}</h3><p className="mt-1 text-[10px] text-[#8A8996]">{isAdmin ? `${[requester?.first_name,requester?.last_name].filter(Boolean).join(" ") || requester?.email} · ` : ""}{format(new Date(r.created_at),"dd/MM/yyyy HH:mm")}</p></div><ClipboardList size={17} className="text-[#CFCEDB]"/></div>
            <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-[#55545F]">{r.message}</p>
            {r.admin_response && <div className="mt-3 rounded-xl bg-brand-50 p-3"><p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[.1em] text-brand-700"><MessageSquareText size={11}/> Respuesta</p><p className="mt-1 text-xs text-brand-900">{r.admin_response}</p></div>}
            {isAdmin && r.status === "PENDING" && <div className="mt-4 border-t border-[#E3E2EC] pt-4"><div><label className="crm-label" htmlFor={`response-${r.id}`}>Respuesta al empleado</label><form action={reviewInternalRequestAction.bind(null,r.id,"APPROVED")} className="flex flex-col gap-2 sm:flex-row"><input id={`response-${r.id}`} name="adminResponse" className="crm-field flex-1" placeholder="Opcional: añade contexto a la aprobación"/><SubmitButton variant="success" pendingText="Aprobando…" className="shrink-0"><Check size={12}/> Aprobar solicitud</SubmitButton></form><form action={reviewInternalRequestAction.bind(null,r.id,"REJECTED")} className="mt-2 flex justify-end"><SubmitButton variant="danger" pendingText="Rechazando…"><X size={12}/> Rechazar solicitud</SubmitButton></form></div></div>}
          </article>;
        })}
      </div>}
    </div>
  );
}

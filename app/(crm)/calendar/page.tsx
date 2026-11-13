import { listCalendarData } from "@/lib/services/hr";
import { TeamCalendar } from "@/components/calendar/team-calendar";
import { AbsenceRequestForm } from "@/components/calendar/absence-request-form";
import { CoverageOfferButton } from "@/components/calendar/coverage-offer-button";
import { ABSENCE_TYPE_LABELS as TYPE_LABELS, personLabel } from "@/lib/hr/absence-labels";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { AbsenceReviewCard } from "@/components/calendar/absence-review-card";
import { coverageSummary, isPastStart, overlappingAbsences, workingDays } from "@/lib/hr/absence-review";
import { Umbrella, UserCheck, Check, X, HandHeart, Send, Inbox } from "lucide-react";
import { answerCoverageAction } from "./actions";
import { format } from "date-fns";
import { canOfferCoverage } from "@/lib/hr/calendar-view";
import { EntryTabs } from "@/components/navigation/section-tabs";

const fmtDate = (iso?: string | null) => (iso ? format(new Date(iso + "T00:00:00"), "dd/MM/yyyy") : "");

export default async function CalendarPage() {
  const data = await listCalendarData();
  const isAdmin = data.role === "ADMIN";
  const today = new Date().toISOString().slice(0, 10);

  const ownAbsences = data.absences.filter((a:any) => a.employee_id === data.userId);
  const visibleAbsences = isAdmin ? data.absences : ownAbsences;
  const pending = visibleAbsences.filter((a:any)=>a.status === "PENDING");
  const reviewItems = isAdmin
    ? pending.map((a:any) => ({
        id: a.id,
        name: personLabel(a.employee, a.employee_id === data.userId),
        own: a.employee_id === data.userId,
        typeLabel: TYPE_LABELS[a.type] || a.type,
        startLabel: format(new Date(a.start_date+"T00:00:00"),"dd/MM/yyyy"),
        endLabel: format(new Date(a.end_date+"T00:00:00"),"dd/MM/yyyy"),
        days: workingDays(a.start_date, a.end_date),
        reason: a.reason ?? null,
        pastStart: isPastStart(a.start_date, today),
        overlapNames: overlappingAbsences(a, data.absences as any[]).map((o:any) => personLabel(o.employee)),
        coverage: coverageSummary(a.id, data.coverages as any[]),
      }))
    : [];
  // The inbox shows pending items to admins; the list below is their history.
  const listedAbsences = isAdmin ? visibleAbsences.filter((a:any)=>a.status !== "PENDING") : visibleAbsences;

  // Con el nuevo flujo, requester_id es el compañero que se ofrece y
  // requested_cover_user_id es la persona que estará ausente.
  const incomingCoverage = data.coverages.filter((c:any)=>c.requested_cover_user_id === data.userId && c.status === "PENDING");
  const outgoingCoverage = data.coverages.filter((c:any)=>c.requester_id === data.userId);
  const offeredAbsenceIds = new Set(outgoingCoverage.filter((c:any)=>c.status !== "CANCELLED").map((c:any)=>c.absence_id));

  const availableForCoverage = data.absences
    .filter((a:any) => canOfferCoverage(a, { userId: data.userId, isAdmin, today, offeredAbsenceIds }))
    .slice(0, 8);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Disponibilidad</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Calendario y ausencias</h2>
          <p className="mt-1 text-xs text-[#55545F]">Solicita permisos y deja que el equipo se coordine mediante ofertas voluntarias de cobertura.</p>
        </div>
        <div className="flex gap-2">
          <span className="rounded-xl bg-white px-3 py-2 text-[10px] font-semibold text-[#55545F] shadow-sm ring-1 ring-[#E3E2EC]"><b className="text-attention-700">{pending.length}</b> pendientes</span>
          <span className="rounded-xl bg-white px-3 py-2 text-[10px] font-semibold text-[#55545F] shadow-sm ring-1 ring-[#E3E2EC]"><b className="text-brand-600">{incomingCoverage.length}</b> ofertas de cobertura</span>
        </div>
      </div>
      <EntryTabs entry="absences" />

      {isAdmin && (
        <section className="crm-card rounded-2xl p-5" aria-labelledby="absence-inbox-title">
          <div className="flex items-center gap-2">
            <Inbox size={15} className="text-brand-600" aria-hidden="true" />
            <h3 id="absence-inbox-title" className="text-sm font-bold text-ink">Pendientes de aprobar ({reviewItems.length})</h3>
          </div>
          {reviewItems.length === 0 ? (
            <EmptyState title="No hay ausencias pendientes" description="Las nuevas solicitudes de ausencia aparecerán aquí para que las apruebes o rechaces." />
          ) : (
            <div className="mt-4 space-y-3">{reviewItems.map((item:any) => <div key={item.id} id={`absence-${item.id}`}><AbsenceReviewCard item={item} /></div>)}</div>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[1.35fr_.65fr]">
        <TeamCalendar absences={data.absences as any} userId={data.userId} isAdmin={isAdmin} offeredAbsenceIds={Array.from(offeredAbsenceIds)} today={today} />

        <div className="space-y-4">
          <AbsenceRequestForm openByDefault={!isAdmin && ownAbsences.length === 0} />

          {!isAdmin && availableForCoverage.length > 0 && (
            <section className="crm-card rounded-2xl p-4">
              <div className="flex items-center gap-2"><HandHeart size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-[#111116]">Compañeros que necesitan cobertura</h3></div>
              <p className="mt-1 text-[10px] leading-4 text-[#8A8996]">Si estás disponible, puedes ofrecerte. El compañero ausente decidirá si acepta tu cobertura.</p>
              <div className="mt-3 space-y-2">
                {availableForCoverage.map((a:any) => {
                  const employeeName = personLabel(a.employee);
                  return (
                    <div key={a.id} className="rounded-xl border border-[#D2D1DD] p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-bold text-[#111116]">{employeeName}</p>
                          <p className="mt-1 text-[10px] text-[#55545F]">{TYPE_LABELS[a.type] || a.type} · {format(new Date(a.start_date+"T00:00:00"),"dd/MM/yyyy")} → {format(new Date(a.end_date+"T00:00:00"),"dd/MM/yyyy")}</p>
                        </div>
                        <StatusBadge status={a.status}/>
                      </div>
                      <CoverageOfferButton absenceId={a.id}/>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {incomingCoverage.length > 0 && (
            <section className="crm-card rounded-2xl p-4">
              <div className="flex items-center gap-2"><UserCheck size={15} className="text-brand-600"/><h3 className="text-xs font-bold text-[#111116]">Ofertas recibidas</h3></div>
              <p className="mt-1 text-[10px] text-[#8A8996]">Tus compañeros se han ofrecido para cubrir tus ausencias.</p>
              <div className="mt-3 space-y-2">
                {incomingCoverage.map((c:any)=><div key={c.id} className="rounded-xl border border-[#D2D1DD] p-3">
                  <p className="text-xs font-bold text-[#111116]">{personLabel(c.requester)}</p>
                  <p className="mt-1 text-[10px] text-[#55545F]">Se ofrece para {fmtDate(c.absences?.start_date)} → {fmtDate(c.absences?.end_date)}</p>
                  {c.message&&<p className="mt-2 text-[10px] text-[#55545F]">“{c.message}”</p>}
                  <div className="mt-3 flex gap-2">
                    <form action={answerCoverageAction.bind(null,c.id,"ACCEPTED")}><button className="inline-flex items-center gap-1 rounded-lg bg-success-50 px-2.5 py-1.5 text-[9px] font-bold text-success-700"><Check size={11}/> Aceptar</button></form>
                    <form action={answerCoverageAction.bind(null,c.id,"DECLINED")}><button className="inline-flex items-center gap-1 rounded-lg bg-clay-50 px-2.5 py-1.5 text-[9px] font-bold text-clay-700"><X size={11}/> Rechazar</button></form>
                  </div>
                </div>)}
              </div>
            </section>
          )}

          {!isAdmin && outgoingCoverage.length > 0 && (
            <section className="crm-card rounded-2xl p-4">
              <div className="flex items-center gap-2"><Send size={14} className="text-[#55545F]"/><h3 className="text-xs font-bold text-[#111116]">Mis ofertas de cobertura</h3></div>
              <div className="mt-3 space-y-2">
                {outgoingCoverage.slice(0,5).map((c:any)=><div key={c.id} className="flex items-center justify-between gap-3 rounded-xl bg-[#F4F4F8] px-3 py-2"><div><p className="text-[10px] font-semibold text-[#55545F]">{fmtDate(c.absences?.start_date)} → {fmtDate(c.absences?.end_date)}</p><p className="text-[9px] text-[#8A8996]">Oferta enviada</p></div><StatusBadge status={c.status}/></div>)}
              </div>
            </section>
          )}
        </div>
      </div>

      <section className="crm-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#E3E2EC] px-5 py-4"><div className="flex items-center gap-2"><Umbrella size={15} className="text-brand-600"/><h3 className="text-sm font-bold text-[#111116]">{isAdmin ? "Ausencias resueltas" : "Mis ausencias"}</h3></div></div>
        <div className="divide-y divide-[#E3E2EC]">{listedAbsences.slice().reverse().map((a:any)=>{
          const employeeName = personLabel(a.employee, a.employee_id === data.userId);
          return <div key={a.id} className="px-5 py-4"><div className="flex flex-wrap items-center gap-2"><p className="text-xs font-bold text-[#111116]">{isAdmin ? `${employeeName} · ` : ""}{TYPE_LABELS[a.type] || a.type}</p><StatusBadge status={a.status}/></div><p className="mt-1 text-[10px] text-[#8A8996]">{format(new Date(a.start_date+"T00:00:00"),"dd/MM/yyyy")} → {format(new Date(a.end_date+"T00:00:00"),"dd/MM/yyyy")}{a.reason ? ` · ${a.reason}` : ""}</p>{a.admin_notes && <p className="mt-1 text-[10px] text-[#55545F]"><b>{a.status === "REJECTED" ? "Motivo del rechazo:" : "Nota:"}</b> {a.admin_notes}</p>}</div>;
        })}{listedAbsences.length===0&&<p className="px-5 py-10 text-center text-xs text-[#8A8996]">Sin ausencias registradas.</p>}</div>
      </section>
    </div>
  );
}

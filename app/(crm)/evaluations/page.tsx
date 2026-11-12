import { getEvaluationData } from "@/lib/services/hr-extended";
import { savePerformanceReviewAction } from "./actions";
import { Star, MessageSquareText, CalendarRange } from "lucide-react";
import { SearchSelect } from "@/components/forms/search-select";
import { SubmitButton } from "@/components/forms/submit-button";
import { EmptyState } from "@/components/ui/empty-state";
import { EntryTabs } from "@/components/navigation/section-tabs";

function stars(score:number){return Array.from({length:5},(_,i)=><Star key={i} size={13} className={i<score?'fill-attention-500 text-attention-500':'text-[#D2D1DD]'}/>)}

export default async function EvaluationsPage(){
  const data=await getEvaluationData();
  const isAdmin=data.role==='ADMIN';
  const currentYear=new Date().getFullYear();
  const employeeOptions=data.employees.map((e:any)=>({value:e.id,label:[e.first_name,e.last_name].filter(Boolean).join(' ')||e.email,meta:e.job_title||e.email}));

  return <div className="space-y-5">
    <header><p className="crm-kicker">Desempeño</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">{isAdmin?'Evaluaciones':'Mis evaluaciones'}</h2><p className="mt-1 text-xs text-[#55545F]">Evaluaciones trimestrales con una puntuación de 1 a 5 y comentarios de seguimiento.</p></header>
    <EntryTabs entry="talent" />

    {isAdmin&&<details className="crm-card rounded-2xl" open={data.reviews.length===0}><summary className="cursor-pointer list-none px-5 py-4 text-xs font-bold text-[#111116]">+ Nueva evaluación trimestral</summary><form action={savePerformanceReviewAction} className="border-t border-[#E3E2EC] p-5 sm:p-6">
      <div className="space-y-4">
        <SearchSelect name="employeeId" label="Empleado" required allowEmpty={false} options={employeeOptions} placeholder="Escribe un nombre…" />
        <div className="max-w-2xl space-y-4">
          <div><label className="crm-label" htmlFor="review-year">Año</label><input id="review-year" name="year" type="number" defaultValue={currentYear} min="2000" max="2200" className="crm-field"/></div>
          <div><label className="crm-label" htmlFor="review-quarter">Trimestre</label><select id="review-quarter" name="quarter" className="crm-field"><option value="1">T1</option><option value="2">T2</option><option value="3">T3</option><option value="4">T4</option></select></div>
          <div><label className="crm-label" htmlFor="review-score">Puntuación</label><select id="review-score" name="score" className="crm-field"><option value="5">5 · Excelente</option><option value="4">4 · Muy bien</option><option value="3">3 · Correcto</option><option value="2">2 · Mejorable</option><option value="1">1 · Insuficiente</option></select><p className="crm-help">La puntuación se muestra siempre acompañada de texto, no solo de color.</p></div>
        </div>
        <div><label className="crm-label" htmlFor="review-comment">Comentario</label><textarea id="review-comment" name="comment" rows={5} className="crm-field" placeholder="Fortalezas, puntos de mejora y próximos objetivos…"/></div>
      </div>
      <div className="mt-5 flex justify-end border-t border-[#E3E2EC] pt-5"><SubmitButton pendingText="Guardando evaluación…">Guardar evaluación</SubmitButton></div>
    </form></details>}

    {data.reviews.length===0 ? <EmptyState icon={<Star size={20}/>} title="Todavía no hay evaluaciones" description={isAdmin ? "Crea la primera evaluación trimestral del equipo." : "Cuando se publique una evaluación aparecerá aquí."}/> : <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">{data.reviews.map((r:any)=><article key={r.id} className="crm-card rounded-2xl p-5"><div className="flex items-start justify-between gap-3"><div>{isAdmin&&<p className="text-xs font-bold text-[#111116]">{[r.employee?.first_name,r.employee?.last_name].filter(Boolean).join(' ')||r.employee?.email}</p>}<p className={`${isAdmin?'mt-1 ':''}flex items-center gap-1.5 text-[10px] text-[#8A8996]`}><CalendarRange size={11}/> {r.period_year} · T{r.quarter}</p></div><div className="flex items-center gap-2"><div className="flex gap-0.5">{stars(Number(r.score))}</div><span className="text-[10px] font-bold text-[#55545F]">{r.score}/5</span></div></div>{r.comment&&<div className="mt-4 rounded-xl bg-[#F4F4F8] p-3"><p className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-[#8A8996]"><MessageSquareText size={11}/> Comentario</p><p className="mt-2 text-xs leading-5 text-[#55545F]">{r.comment}</p></div>}<p className="mt-3 text-[9px] text-[#8A8996]">Evaluador: {[r.reviewer?.first_name,r.reviewer?.last_name].filter(Boolean).join(' ')||r.reviewer?.email||'Administración'}</p></article>)}</div>}
  </div>
}

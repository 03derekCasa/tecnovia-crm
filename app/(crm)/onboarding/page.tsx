import { getOnboardingData } from "@/lib/services/hr-extended";
import { toggleOnboardingTaskAction } from "./actions";
import { CheckCircle2, Circle, Laptop2, KeyRound, UsersRound, FileCheck2, AlertTriangle, ClipboardCheck, Search, UserRound } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchSelect } from "@/components/forms/search-select";
import { SubmitButton } from "@/components/forms/submit-button";
import { EntryTabs } from "@/components/navigation/section-tabs";

const ICONS: Record<string, any> = { EQUIPMENT: Laptop2, ACCESS: KeyRound, PEOPLE: UsersRound, DOCUMENTS: FileCheck2 };

export default async function OnboardingPage(props: { searchParams?: Promise<{ employeeId?: string }> }) {
  const searchParams = await props.searchParams;
  const selectedEmployeeId = typeof searchParams?.employeeId === "string" ? searchParams.employeeId : "";
  const data = await getOnboardingData(selectedEmployeeId || undefined);

  if (data.setupRequired) {
    return <div className="space-y-5">
      <div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Incorporación</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Check de inicio</h2></div>
      <EntryTabs entry="talent" />
      <section className="rounded-2xl border border-attention-100 bg-attention-50 p-5">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-attention-100 text-attention-700"><AlertTriangle size={16}/></span>
          <div><h3 className="text-sm font-bold text-attention-700">Módulo pendiente de configurar</h3><p className="mt-1 text-xs leading-5 text-attention-700">{data.setupMessage}</p></div>
        </div>
      </section>
    </div>;
  }

  const isAdmin = data.role === "ADMIN";
  const done = data.tasks.filter((t:any)=>t.status === "DONE").length;
  const pct = data.tasks.length ? Math.round(done / data.tasks.length * 100) : 0;
  const employeeOptions = (data.employees ?? []).map((employee:any)=>({
    value: employee.id,
    label: [employee.first_name, employee.last_name].filter(Boolean).join(" ") || employee.email,
    meta: [employee.job_title, employee.department].filter(Boolean).join(" · ") || employee.email,
  }));
  const selectedName = data.selectedEmployee ? ([data.selectedEmployee.first_name,data.selectedEmployee.last_name].filter(Boolean).join(" ") || data.selectedEmployee.email) : null;

  return <div className="space-y-5">
    <div><p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Incorporación</p><h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Check de inicio</h2><p className="mt-1 text-xs text-[#55545F]">Cada empleado consulta únicamente su checklist. Como administrador, busca a una persona para revisar su progreso.</p></div>
    <EntryTabs entry="talent" />

    {isAdmin && (
      <section className="crm-card rounded-2xl p-5 sm:p-6">
        <div className="flex items-center gap-2"><Search size={15} className="text-brand-700"/><h3 className="text-xs font-bold text-[#111116]">Buscar empleado</h3></div>
        <p className="mt-1 text-[10px] text-[#8A8996]">No se muestran todos los checklists a la vez. Selecciona un usuario para comprobar sus tareas.</p>
        <form method="get" action="/onboarding" className="mt-4 flex max-w-2xl flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1"><SearchSelect name="employeeId" label="Empleado" options={employeeOptions} defaultValue={selectedEmployeeId} allowEmpty={false} placeholder="Escribe un nombre o puesto…" /></div>
          <SubmitButton pendingText="Cargando…" className="sm:mb-[1px]">Ver checklist</SubmitButton>
        </form>
      </section>
    )}

    {!isAdmin && <section className="crm-card rounded-2xl p-5"><div className="flex items-center justify-between gap-4"><div><p className="text-xs font-bold text-[#111116]">Mi progreso de incorporación</p><p className="mt-1 text-[10px] text-[#8A8996]">{done} de {data.tasks.length} tareas completadas</p></div><span className="text-xl font-black text-success-700">{pct}%</span></div><div className="mt-4 h-2 overflow-hidden rounded-full bg-[#F4F4F8]"><div className="h-full rounded-full bg-success-600" style={{width:`${pct}%`}}/></div></section>}

    {isAdmin && selectedName && (
      <section className="crm-card rounded-2xl p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><UserRound size={16}/></span><div><h3 className="text-sm font-bold text-[#111116]">{selectedName}</h3><p className="mt-0.5 text-[10px] text-[#8A8996]">{data.selectedEmployee?.job_title || "Sin puesto definido"}{data.selectedEmployee?.department ? ` · ${data.selectedEmployee.department}` : ""}</p></div></div>
          <div className="text-right"><p className="text-lg font-black text-success-700">{pct}%</p><p className="text-[9px] text-[#8A8996]">{done}/{data.tasks.length} completadas</p></div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-[#F4F4F8]"><div className="h-full rounded-full bg-success-600" style={{width:`${pct}%`}}/></div>
      </section>
    )}

    {isAdmin && !selectedEmployeeId ? (
      <EmptyState icon={<Search size={20}/>} title="Busca un empleado para revisar su checklist" description="Selecciona una persona arriba y verás únicamente sus tareas de incorporación y su progreso."/>
    ) : data.tasks.length === 0 ? (
      <EmptyState icon={<ClipboardCheck size={20}/>} title="No hay tareas de incorporación" description={isAdmin ? "Este empleado todavía no tiene tareas de inicio asignadas." : "Cuando se te asignen tareas de incorporación podrás consultarlas y completarlas aquí."}/>
    ) : (
      <section className="crm-card rounded-2xl p-5">
        <div className="mb-4"><h3 className="text-sm font-bold text-[#111116]">{isAdmin ? `Checklist de ${selectedName}` : "Mi checklist"}</h3><p className="mt-1 text-[10px] text-[#8A8996]">Marca cada tarea cuando esté realmente completada.</p></div>
        <div className="space-y-2">{data.tasks.map((task:any)=>{const Icon=ICONS[task.category]||Circle; const completed=task.status==='DONE'; return <div key={task.id} className={`flex items-center gap-3 rounded-xl border p-3 ${completed?'border-success-100 bg-success-50/50':'border-[#D2D1DD] bg-white'}`}><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${completed?'bg-success-100 text-success-700':'bg-[#F4F4F8] text-[#55545F]'}`}><Icon size={15}/></span><div className="min-w-0 flex-1"><p className={`text-xs font-bold ${completed?'text-success-800 line-through':'text-[#111116]'}`}>{task.title}</p>{task.description&&<p className="mt-0.5 text-[10px] leading-4 text-[#8A8996]">{task.description}</p>}</div><form action={toggleOnboardingTaskAction.bind(null,task.id,!completed)}><button title={completed?'Marcar pendiente':'Completar'} className={`grid h-8 w-8 place-items-center rounded-lg ${completed?'bg-success-600 text-white':'bg-[#F4F4F8] text-[#8A8996] hover:bg-success-50 hover:text-success-700'}`}>{completed?<CheckCircle2 size={15}/>:<Circle size={15}/>}</button></form></div>})}</div>
      </section>
    )}
  </div>;
}

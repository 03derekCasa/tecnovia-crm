import Link from "next/link";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { getAttendanceData } from "@/lib/services/hr-extended";
import { clockInAction, clockOutAction } from "./actions";
import { Clock3, LogIn, LogOut, CalendarDays, UsersRound, AlertTriangle, History } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { SubmitButton } from "@/components/forms/submit-button";

function time(value?: string | null) {
  return value ? format(new Date(value), "HH:mm") : "—";
}

export default async function AttendancePage() {
  const data = await getAttendanceData();

  if (data.setupRequired) {
    return (
      <div className="space-y-5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Jornada</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Horarios y fichajes</h2>
        </div>
        <section className="rounded-2xl border border-attention-100 bg-attention-50 p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-attention-100 text-attention-700"><AlertTriangle size={16}/></span>
            <div>
              <h3 className="text-sm font-bold text-attention-700">Módulo pendiente de configurar</h3>
              <p className="mt-1 text-xs leading-5 text-attention-700">{data.setupMessage}</p>
              <p className="mt-2 text-[10px] text-attention-700">La página ya no se bloqueará mientras la base de datos termina de configurarse.</p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  const ownToday = data.records.find((r: any) => r.employee_id === data.userId && r.work_date === today);
  const isAdmin = data.role === "ADMIN";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.14em] text-brand-600">Jornada</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Horarios y fichajes</h2>
          <p className="mt-1 text-xs text-[#55545F]">Registra tu entrada y salida. Las vacaciones y permisos se gestionan desde el calendario.</p>
        </div>
        <Link href="/calendar" className="inline-flex w-fit items-center gap-2 rounded-xl border border-[#D2D1DD] bg-white px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">
          <CalendarDays size={13}/> Pedir vacaciones / permiso
        </Link>
      </div>

      <section className="crm-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-600"><Clock3 size={21}/></span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8A8996]">Hoy · {format(new Date(), "dd MMM yyyy", { locale: es })}</p>
              <p className="mt-1 text-sm font-bold text-[#111116]">
                {!ownToday ? "Jornada todavía no iniciada" : ownToday.clock_out ? `Jornada cerrada · ${time(ownToday.clock_in)}–${time(ownToday.clock_out)}` : `Entrada registrada a las ${time(ownToday.clock_in)}`}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            {!ownToday && <form action={clockInAction}><SubmitButton variant="accent" pendingText="Registrando entrada…"><LogIn size={14}/> Fichar entrada</SubmitButton></form>}
            {ownToday && !ownToday.clock_out && <form action={clockOutAction}><SubmitButton pendingText="Registrando salida…"><LogOut size={14}/> Fichar salida</SubmitButton></form>}
            {ownToday?.clock_out && <span className="rounded-xl bg-success-50 px-4 py-2.5 text-xs font-bold text-success-700">Jornada completada</span>}
          </div>
        </div>
      </section>

      {isAdmin && (
        <section className="crm-card overflow-hidden rounded-2xl">
          <div className="flex items-center gap-2 border-b border-[#E3E2EC] px-5 py-4"><UsersRound size={15} className="text-brand-700"/><h3 className="text-sm font-bold text-[#111116]">Fichajes de hoy</h3></div>
          {data.todayRecords.length === 0 ? <div className="p-4"><EmptyState icon={<Clock3 size={20}/>} title="Todavía no hay fichajes hoy" description="Las entradas y salidas del equipo aparecerán aquí a medida que se registren."/></div> : <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]"><tr><th className="px-5 py-3">Empleado</th><th className="px-4 py-3">Puesto</th><th className="px-4 py-3">Entrada</th><th className="px-4 py-3">Salida</th><th className="px-5 py-3">Estado</th></tr></thead><tbody className="divide-y divide-[#E3E2EC]">
            {data.todayRecords.map((r: any) => <tr key={r.id} className="crm-table-row"><td className="px-5 py-3.5 text-xs font-bold text-[#111116]">{[r.employee?.first_name,r.employee?.last_name].filter(Boolean).join(" ") || r.employee?.email}</td><td className="px-4 py-3.5 text-xs text-[#55545F]">{r.employee?.job_title || "—"}</td><td className="px-4 py-3.5 text-xs text-[#55545F]">{time(r.clock_in)}</td><td className="px-4 py-3.5 text-xs text-[#55545F]">{time(r.clock_out)}</td><td className="px-5 py-3.5"><span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[9px] font-bold ${r.clock_out ? "crm-status-neutral" : "crm-status-brand"}`}><span aria-hidden="true">{r.clock_out ? "✓" : "●"}</span>{r.clock_out ? "Finalizado" : "Trabajando"}</span></td></tr>)}
          </tbody></table></div>}
        </section>
      )}

      <section className="crm-card overflow-hidden rounded-2xl">
        <div className="border-b border-[#E3E2EC] px-5 py-4"><h3 className="text-sm font-bold text-[#111116]">Historial reciente</h3></div>
        {data.records.length === 0 ? <div className="p-4"><EmptyState icon={<History size={20}/>} title="Aún no hay historial de fichajes" description="Después del primer fichaje podrás consultar aquí las entradas y salidas recientes."/></div> : <div className="divide-y divide-[#E3E2EC]">{data.records.slice(0, 20).map((r:any)=><div key={r.id} className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-[#F4F4F8]"><div><p className="text-xs font-semibold text-[#111116]">{format(new Date(`${r.work_date}T00:00:00`), "dd/MM/yyyy")}</p>{isAdmin && r.employee && <p className="text-[10px] text-[#8A8996]">{[r.employee.first_name,r.employee.last_name].filter(Boolean).join(" ") || r.employee.email}</p>}</div><p className="text-xs text-[#55545F]">{time(r.clock_in)} → {time(r.clock_out)}</p></div>)}</div>}
      </section>
    </div>
  );
}

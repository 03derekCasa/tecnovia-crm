"use client";

import { useMemo, useState } from "react";
import {
  addMonths,
  subMonths,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  isWithinInterval,
  parseISO,
  format,
} from "date-fns";
import { es } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import { ABSENCE_TYPE_LABELS } from "@/lib/hr/absence-labels";
import { STATUS_LABELS } from "@/components/ui/badge";

type Absence = {
  id: string;
  start_date: string;
  end_date: string;
  type: string;
  status: string;
  employee_id: string;
  employee?: { first_name?: string | null; last_name?: string | null } | null;
};

const COLORS: Record<string, string> = {
  VACATION: "bg-brand-500",
  PERSONAL: "bg-brand-500",
  MEDICAL: "bg-clay-500",
  REMOTE: "bg-brand-500",
  ABSENT: "bg-brand-500",
  OTHER: "bg-[#8A8996]",
};

export function TeamCalendar({ absences, currentUserId }: { absences: Absence[]; currentUserId: string }) {
  const [cursor, setCursor] = useState(startOfMonth(new Date()));
  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [cursor]);

  function dayAbsences(day: Date) {
    return absences.filter(absence => {
      try {
        return isWithinInterval(day, { start: parseISO(absence.start_date), end: parseISO(absence.end_date) });
      } catch {
        return false;
      }
    });
  }

  return (
    <div className="crm-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-[#E3E2EC] px-4 py-3 sm:px-5">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#8A8996]">Calendario de equipo</p>
          <h3 className="mt-0.5 text-sm font-bold capitalize text-[#111116]">{format(cursor, "MMMM yyyy", { locale: es })}</h3>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setCursor(subMonths(cursor, 1))} className="grid h-8 w-8 place-items-center rounded-lg text-[#55545F] hover:bg-[#F4F4F8]" aria-label="Mes anterior"><ChevronLeft size={15}/></button>
          <button onClick={() => setCursor(startOfMonth(new Date()))} className="rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Hoy</button>
          <button onClick={() => setCursor(addMonths(cursor, 1))} className="grid h-8 w-8 place-items-center rounded-lg text-[#55545F] hover:bg-[#F4F4F8]" aria-label="Mes siguiente"><ChevronRight size={15}/></button>
        </div>
      </div>

      <div className="grid grid-cols-7 border-b border-[#E3E2EC] bg-[#F4F4F8] text-center text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
        {['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(day => <div key={day} className="py-2.5">{day}</div>)}
      </div>

      <div className="grid grid-cols-7">
        {days.map(day => {
          const dayItems = dayAbsences(day);
          const currentMonth = isSameMonth(day, cursor);
          const today = isSameDay(day, new Date());
          return (
            <div key={day.toISOString()} className={clsx("min-h-[94px] border-b border-r border-[#E3E2EC] p-2 transition-colors hover:bg-[#F4F4F8]/80", !currentMonth && "bg-[#F4F4F8]/40 text-[#8A8996]")}>
              <div className="flex items-center justify-between">
                <span className={clsx("grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold", today ? "bg-[#111116] text-white" : currentMonth ? "text-[#55545F]" : "text-[#8A8996]")}>{format(day,"d")}</span>
                {dayItems.length > 3 && <span className="text-[8px] font-bold text-[#8A8996]">+{dayItems.length-3}</span>}
              </div>
              <div className="mt-1.5 space-y-1">
                {dayItems.slice(0,3).map(item => {
                  const own = item.employee_id === currentUserId;
                  const employeeName = item.employee ? ([item.employee.first_name,item.employee.last_name].filter(Boolean).join(" ") || "Compañero") : own ? "Tú" : "Ausencia";
                  return <div key={item.id} title={`${employeeName} · ${ABSENCE_TYPE_LABELS[item.type] ?? item.type} · ${STATUS_LABELS[item.status] ?? item.status}`} className={clsx("flex items-center gap-1 rounded-md px-1.5 py-1 text-[8px] font-semibold", item.status === "REJECTED" ? "bg-[#F4F4F8] text-[#8A8996] line-through" : item.status === "PENDING" ? "bg-attention-50 text-attention-700" : "bg-white text-[#55545F] ring-1 ring-[#E3E2EC]")}><span className={clsx("h-1.5 w-1.5 shrink-0 rounded-full", COLORS[item.type] || COLORS.OTHER)}/><span className="truncate">{employeeName}</span></div>;
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

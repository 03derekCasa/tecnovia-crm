"use client";

import { useEffect, useMemo, useState } from "react";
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
  parseISO,
  format,
} from "date-fns";
import { es } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { clsx } from "clsx";
import { ABSENCE_TYPE_LABELS, personLabel } from "@/lib/hr/absence-labels";
import { absencesOn, canOfferCoverage, nextAbsenceAfter, visibleAbsences } from "@/lib/hr/calendar-view";
import { Modal } from "@/components/ui/modal";
import { AbsenceChip, AbsenceRow, TypeIcon, type CalendarAbsence } from "./absence-parts";

const ADMIN_TYPES = ["VACATION", "PERSONAL", "MEDICAL", "REMOTE", "OTHER"];
const MAX_PER_DAY = 3;

export function TeamCalendar({ absences, userId, isAdmin, offeredAbsenceIds, today }: {
  absences: CalendarAbsence[];
  userId: string;
  isAdmin: boolean;
  offeredAbsenceIds: string[];
  today: string;
}) {
  const [cursor, setCursor] = useState(startOfMonth(new Date()));
  const [openDay, setOpenDay] = useState<Date | null>(null);
  const visible = useMemo(() => visibleAbsences(absences), [absences]);
  const offered = useMemo(() => new Set(offeredAbsenceIds), [offeredAbsenceIds]);
  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 1 });
    return eachDayOfInterval({ start, end });
  }, [cursor]);
  const agenda = useMemo(
    () => days.filter(day => isSameMonth(day, cursor)).map(day => ({ day, items: absencesOn(day, visible) })).filter(entry => entry.items.length > 0),
    [days, cursor, visible],
  );
  const next = agenda.length === 0 ? nextAbsenceAfter(endOfMonth(cursor), visible) : null;

  // Employees see colleagues as Ausente / Teletrabajo, plus their own real types.
  const legendTypes = isAdmin
    ? ADMIN_TYPES
    : Array.from(new Set(["ABSENT", "REMOTE", ...visible.filter(a => a.employee_id === userId).map(a => a.type)]));

  const offerable = (absence: CalendarAbsence) => canOfferCoverage(absence, { userId, isAdmin, today, offeredAbsenceIds: offered });
  const renderRows = (items: CalendarAbsence[], onReview?: () => void) => (
    <ul className="space-y-2">
      {items.map(item => <AbsenceRow key={item.id} absence={item} userId={userId} canOffer={offerable(item)} isAdmin={isAdmin} onReview={onReview} />)}
    </ul>
  );

  const dayItems = openDay ? absencesOn(openDay, visible) : [];
  // A refresh may leave the open day empty: close the panel (Modal returns focus).
  useEffect(() => { if (openDay && dayItems.length === 0) setOpenDay(null); }, [openDay, dayItems.length]);

  return (
    <div className="crm-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-[#E3E2EC] px-4 py-3 sm:px-5">
        <div>
          <p className="text-[9px] font-bold uppercase tracking-[.14em] text-[#8A8996]">Calendario de equipo</p>
          <h3 className="mt-0.5 text-sm font-bold capitalize text-ink">{format(cursor, "MMMM yyyy", { locale: es })}</h3>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setCursor(subMonths(cursor, 1))} className="grid h-8 w-8 place-items-center rounded-lg text-[#55545F] hover:bg-card" aria-label="Mes anterior"><ChevronLeft size={15}/></button>
          <button onClick={() => setCursor(startOfMonth(new Date()))} className="rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-[#55545F] hover:bg-card">Hoy</button>
          <button onClick={() => setCursor(addMonths(cursor, 1))} className="grid h-8 w-8 place-items-center rounded-lg text-[#55545F] hover:bg-card" aria-label="Mes siguiente"><ChevronRight size={15}/></button>
        </div>
      </div>

      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[#E3E2EC] px-4 py-2.5 text-[11px] font-semibold text-[#55545F] sm:px-5" aria-label="Leyenda">
        {legendTypes.map(type => (
          <li key={type} className="inline-flex items-center gap-1.5"><TypeIcon type={type} />{ABSENCE_TYPE_LABELS[type] ?? type}</li>
        ))}
        <li className="inline-flex items-center gap-1.5 rounded-md bg-attention-50 px-1.5 py-0.5 text-attention-700"><Clock size={11} aria-hidden="true" />Pendiente</li>
        <li className="inline-flex items-center gap-1.5 rounded-md bg-panel px-1.5 py-0.5 ring-1 ring-[#E3E2EC]">Aprobada</li>
      </ul>

      {agenda.length === 0 && (
        <div className="px-4 py-6 text-center sm:px-5">
          <p className="text-xs font-semibold text-[#55545F]">Sin ausencias este mes</p>
          {next && (
            <button onClick={() => setCursor(startOfMonth(parseISO(next.start_date)))} className="mt-2 rounded-lg bg-brand-50 px-2.5 py-1.5 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100">
              Próxima: {personLabel(next.employee, next.employee_id === userId)}, {format(parseISO(next.start_date), "d MMM", { locale: es })}
            </button>
          )}
        </div>
      )}

      <div className="hidden sm:block">
        <div className="grid grid-cols-7 border-b border-[#E3E2EC] bg-card text-center text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
          {['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(day => <div key={day} className="py-2.5">{day}</div>)}
        </div>

        <div className="grid grid-cols-7">
          {days.map(day => {
            const items = absencesOn(day, visible);
            const inMonth = isSameMonth(day, cursor);
            const isToday = isSameDay(day, new Date());
            const weekend = day.getDay() === 0 || day.getDay() === 6;
            const cellClass = clsx(
              "block min-h-[94px] w-full border-b border-r border-[#E3E2EC] p-2 text-left",
              weekend ? "bg-card" : !inMonth && "bg-card/40",
              !inMonth && "text-[#8A8996]",
            );
            const content = (
              <>
                <span className={clsx("grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold", isToday ? "bg-ink text-panel" : inMonth ? "text-[#55545F]" : "text-[#8A8996]")}>{format(day, "d")}</span>
                <span className="mt-1.5 block space-y-1">
                  {items.slice(0, MAX_PER_DAY).map(item => <AbsenceChip key={item.id} absence={item} userId={userId} />)}
                  {items.length > MAX_PER_DAY && <span className="block text-[11px] font-bold text-[#8A8996]">+{items.length - MAX_PER_DAY} más</span>}
                </span>
              </>
            );
            if (items.length === 0) return <div key={day.toISOString()} className={cellClass}>{content}</div>;
            return (
              <button
                key={day.toISOString()}
                onClick={() => setOpenDay(day)}
                aria-label={`${format(day, "d 'de' MMMM", { locale: es })}, ${items.length} ${items.length === 1 ? "ausencia" : "ausencias"}`}
                className={clsx(cellClass, "transition-colors hover:bg-brand-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500")}
              >
                {content}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-4 p-4 sm:hidden">
        {agenda.map(({ day, items }) => (
          <section key={day.toISOString()} aria-label={format(day, "d 'de' MMMM", { locale: es })}>
            <h4 className="mb-2 text-xs font-bold text-ink">{format(day, "EEE d MMM", { locale: es })}</h4>
            {renderRows(items)}
          </section>
        ))}
      </div>

      {openDay && dayItems.length > 0 && (
        <Modal
          onClose={() => setOpenDay(null)}
          title={format(openDay, "d 'de' MMMM 'de' yyyy", { locale: es })}
          icon={<span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><CalendarDays size={18} /></span>}
        >
          <div className="mt-3">{renderRows(dayItems, () => setOpenDay(null))}</div>
        </Modal>
      )}
    </div>
  );
}

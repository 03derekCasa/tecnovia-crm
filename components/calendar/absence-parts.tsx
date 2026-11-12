import { format } from "date-fns";
import { CalendarOff, Clock, House, Stethoscope, Umbrella, UserRound, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { ABSENCE_TYPE_LABELS, personLabel } from "@/lib/hr/absence-labels";
import { workingDays } from "@/lib/hr/absence-review";
import { StatusBadge } from "@/components/ui/badge";
import { CoverageOfferButton } from "./coverage-offer-button";

export type CalendarAbsence = {
  id: string;
  start_date: string;
  end_date: string;
  type: string;
  status: string;
  employee_id: string;
  employee?: { first_name?: string | null; last_name?: string | null } | null;
};

const OTHER_STYLE = { icon: CalendarOff, color: "text-ink/60" };

// Type is told apart by icon and colour; status is shown separately (never by colour alone).
export const TYPE_STYLES: Record<string, { icon: LucideIcon; color: string }> = {
  VACATION: { icon: Umbrella, color: "text-brand-600" },
  PERSONAL: { icon: UserRound, color: "text-brand-800" },
  MEDICAL: { icon: Stethoscope, color: "text-clay-600" },
  REMOTE: { icon: House, color: "text-success-700" },
  OTHER: OTHER_STYLE,
  ABSENT: OTHER_STYLE,
};

export function TypeIcon({ type, size = 11 }: { type: string; size?: number }) {
  const { icon: Icon, color } = TYPE_STYLES[type] ?? OTHER_STYLE;
  return <Icon size={size} className={clsx("shrink-0", color)} aria-hidden="true" />;
}

export function AbsenceChip({ absence, userId }: { absence: CalendarAbsence; userId: string }) {
  const pending = absence.status === "PENDING";
  return (
    <span className={clsx("flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold", pending ? "bg-attention-50 text-attention-700" : "bg-panel text-[#55545F] ring-1 ring-[#E3E2EC]")}>
      <TypeIcon type={absence.type} />
      <span className="truncate">{personLabel(absence.employee, absence.employee_id === userId)}</span>
      {pending && <Clock size={11} className="ml-auto shrink-0" aria-label="Pendiente" />}
    </span>
  );
}

export function AbsenceRow({ absence, userId, canOffer, isAdmin, onReview }: {
  absence: CalendarAbsence;
  userId: string;
  canOffer: boolean;
  isAdmin: boolean;
  onReview?: () => void;
}) {
  const days = workingDays(absence.start_date, absence.end_date);
  const fmt = (iso: string) => format(new Date(iso + "T00:00:00"), "dd/MM/yyyy");
  return (
    <li className="rounded-xl border border-[#D2D1DD] p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-ink"><TypeIcon type={absence.type} size={13} /><span className="truncate">{personLabel(absence.employee, absence.employee_id === userId)}</span></p>
          <p className="mt-1 text-[11px] text-[#55545F]">{ABSENCE_TYPE_LABELS[absence.type] ?? absence.type} · {fmt(absence.start_date)} → {fmt(absence.end_date)} · {days} {days === 1 ? "día laborable" : "días laborables"}</p>
        </div>
        <StatusBadge status={absence.status} />
      </div>
      {(canOffer || (isAdmin && absence.status === "PENDING")) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {canOffer && <CoverageOfferButton absenceId={absence.id} />}
          {isAdmin && absence.status === "PENDING" && (
            <a href={`#absence-${absence.id}`} onClick={onReview} className="rounded-lg bg-brand-50 px-2.5 py-1.5 text-[11px] font-bold text-brand-700 transition hover:bg-brand-100">Revisar</a>
          )}
        </div>
      )}
    </li>
  );
}

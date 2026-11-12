import { format } from "date-fns";

type Dated = { start_date: string; end_date: string; status: string };

const HIDDEN_STATUSES = ["REJECTED", "CANCELLED"];

export function visibleAbsences<T extends { status: string }>(absences: T[]): T[] {
  return absences.filter(a => !HIDDEN_STATUSES.includes(a.status));
}

// ISO dates compare lexicographically, so no Date parsing (and no timezone drift).
export function absencesOn<T extends Dated>(day: Date, absences: T[]): T[] {
  const iso = format(day, "yyyy-MM-dd");
  return absences.filter(a => a.start_date <= iso && iso <= a.end_date);
}

export function nextAbsenceAfter<T extends Dated>(monthEnd: Date, absences: T[]): T | null {
  const iso = format(monthEnd, "yyyy-MM-dd");
  const upcoming = visibleAbsences(absences).filter(a => a.start_date > iso);
  return upcoming.reduce<T | null>((first, a) => (first && first.start_date <= a.start_date ? first : a), null);
}

export function canOfferCoverage(
  absence: { id: string; employee_id: string; status: string; end_date: string },
  ctx: { userId: string; isAdmin: boolean; today: string; offeredAbsenceIds: Set<string> },
): boolean {
  return (
    !ctx.isAdmin &&
    absence.employee_id !== ctx.userId &&
    ["PENDING", "APPROVED"].includes(absence.status) &&
    absence.end_date >= ctx.today &&
    !ctx.offeredAbsenceIds.has(absence.id)
  );
}

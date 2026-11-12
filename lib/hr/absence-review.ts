// Pure helpers for the admin absence approval inbox. Dates are ISO yyyy-MM-dd
// strings; they are parsed as UTC to avoid timezone drift.

type AbsenceRange = { id: string; employee_id: string; start_date: string; end_date: string; status: string };
type CoverageLike = { absence_id: string; status: string };

const DAY_MS = 86_400_000;
const toUtc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function workingDays(start: string, end: string): number {
  const from = toUtc(start);
  const to = toUtc(end);
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return 0;
  let count = 0;
  for (let t = from; t <= to; t += DAY_MS) {
    const weekday = new Date(t).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}

export function overlappingAbsences<T extends AbsenceRange>(target: AbsenceRange, absences: T[]): T[] {
  return absences.filter(
    (a) =>
      a.id !== target.id &&
      a.employee_id !== target.employee_id &&
      (a.status === "APPROVED" || a.status === "PENDING") &&
      a.start_date <= target.end_date &&
      a.end_date >= target.start_date
  );
}

export function coverageSummary(absenceId: string, coverages: CoverageLike[]): { offers: number; accepted: boolean } {
  const relevant = coverages.filter((c) => c.absence_id === absenceId && (c.status === "PENDING" || c.status === "ACCEPTED"));
  return { offers: relevant.length, accepted: relevant.some((c) => c.status === "ACCEPTED") };
}

export function isPastStart(start: string, today: string): boolean {
  return start < today;
}

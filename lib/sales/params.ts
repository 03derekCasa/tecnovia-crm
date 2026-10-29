const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** URL search param (string, repeated array or missing) -> its first value, or undefined. */
export function singleParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A real calendar date as YYYY-MM-DD (rejects 2026-02-30, which Postgres would refuse). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) return false;
  // Date-only ISO strings parse as UTC midnight, so an overflowing day rolls over and no longer matches.
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** URL search param -> its first value when it is a real YYYY-MM-DD date, otherwise undefined. */
export function dateParam(value: string | string[] | undefined): string | undefined {
  const date = singleParam(value);
  return isIsoDate(date) ? date : undefined;
}

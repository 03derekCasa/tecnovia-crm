// Shared Spanish labels for absence types. ABSENT is the generic type shown
// to colleagues in place of the real (private) absence type.
export const ABSENCE_TYPE_LABELS: Record<string, string> = {
  VACATION: "Vacaciones",
  PERSONAL: "Asunto personal",
  MEDICAL: "Médica",
  REMOTE: "Teletrabajo",
  OTHER: "Otra",
  ABSENT: "Ausente",
};

type NamedPerson = { first_name?: string | null; last_name?: string | null } | null | undefined;

// Display name for a person on the calendar: own rows read "Tú", otherwise the
// full name, otherwise a neutral label (never the email).
export function personLabel(person: NamedPerson, own = false): string {
  if (own) return "Tú";
  return [person?.first_name, person?.last_name].filter(Boolean).join(" ") || "Compañero";
}

// Pure validation for absence requests. Dates are ISO yyyy-MM-dd strings.

export const ABSENCE_REASON_MAX = 500;
export const END_BEFORE_START_MESSAGE = "La fecha de fin no puede ser anterior a la de inicio.";

const REQUESTABLE_TYPES = ["VACATION", "PERSONAL", "MEDICAL", "REMOTE", "OTHER"];

/** Returns a Spanish error message, or null when the input is valid. */
export function validateAbsenceInput(input: { type: string; startDate: string; endDate: string; reason?: string }): string | null {
  if (!input.startDate || !input.endDate) return "Indica las fechas.";
  if (input.endDate < input.startDate) return END_BEFORE_START_MESSAGE;
  if ((input.reason ?? "").length > ABSENCE_REASON_MAX) return `El motivo no puede superar ${ABSENCE_REASON_MAX} caracteres.`;
  if (!REQUESTABLE_TYPES.includes(input.type)) return "Tipo de ausencia no válido.";
  return null;
}

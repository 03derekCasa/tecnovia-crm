import { z } from "zod";
import { isIsoDate } from "@/lib/sales/params";
import { madridToday } from "@/lib/sales/status";

// Same limits and messages as approve_ai_action / dismiss_ai_action (migration 0014), which check them again.

const TITLE = "El título debe tener entre 1 y 140 caracteres";
const DUE_DATE_REQUIRED = "La fecha de la tarea es obligatoria";

export const followUpTaskInputSchema = z.object({
  title: z.string().trim().min(1, TITLE).max(140, TITLE),
  notes: z.string().trim().max(1000, "Las notas no pueden superar 1000 caracteres").optional().default(""),
  due_date: z
    .string(DUE_DATE_REQUIRED)
    .min(1, DUE_DATE_REQUIRED)
    .refine(isIsoDate, "Fecha no válida")
    // ISO dates compare as strings; "today" is the Madrid business date, like sales_today() in SQL.
    .refine((d) => d >= madridToday(), "La fecha de la tarea no puede ser anterior a hoy"),
});

const NOTE = "La nota debe tener entre 1 y 1000 caracteres";
export const opportunityNoteInputSchema = z.object({
  note_text: z.string().trim().min(1, NOTE).max(1000, NOTE),
});

const SUBJECT = "El asunto debe tener entre 1 y 200 caracteres";
const BODY = "El cuerpo debe tener entre 1 y 5000 caracteres";
export const customerEmailInputSchema = z.object({
  subject: z.string().trim().min(1, SUBJECT).max(200, SUBJECT),
  body: z.string().trim().min(1, BODY).max(5000, BODY),
});

export const DISMISS_REASON_MAX = 400;
export const dismissInputSchema = z.object({
  reason: z.string().trim().max(DISMISS_REASON_MAX, `El motivo no puede superar ${DISMISS_REASON_MAX} caracteres`).optional().default(""),
});

export type FollowUpTaskInput = z.input<typeof followUpTaskInputSchema>;
export type OpportunityNoteInput = z.input<typeof opportunityNoteInputSchema>;
export type CustomerEmailInput = z.input<typeof customerEmailInputSchema>;

import { z } from "zod";
import { isIsoDate } from "@/lib/sales/params";
import { madridToday } from "@/lib/sales/status";

// Same limits and messages as approve_ai_action / dismiss_ai_action (migration 0014), which check them again.
// The model schemas (proposedActionSchema, emailDraftSchema) reuse them, so a proposal always fits its form.

export const TASK_TITLE_MAX = 140;
export const TASK_NOTES_MAX = 1000;
export const NOTE_TEXT_MAX = 1000;
export const EMAIL_SUBJECT_MAX = 200;
export const EMAIL_BODY_MAX = 5000;
export const DISMISS_REASON_MAX = 400;

const TITLE = `El título debe tener entre 1 y ${TASK_TITLE_MAX} caracteres`;
const DUE_DATE_REQUIRED = "La fecha de la tarea es obligatoria";

export const followUpTaskInputSchema = z.object({
  title: z.string().trim().min(1, TITLE).max(TASK_TITLE_MAX, TITLE),
  notes: z.string().trim().max(TASK_NOTES_MAX, `Las notas no pueden superar ${TASK_NOTES_MAX} caracteres`).optional().default(""),
  due_date: z
    .string(DUE_DATE_REQUIRED)
    .min(1, DUE_DATE_REQUIRED)
    .refine(isIsoDate, "Fecha no válida")
    // ISO dates compare as strings; "today" is the Madrid business date, like sales_today() in SQL.
    .refine((d) => d >= madridToday(), "La fecha de la tarea no puede ser anterior a hoy"),
});

const NOTE = `La nota debe tener entre 1 y ${NOTE_TEXT_MAX} caracteres`;
export const opportunityNoteInputSchema = z.object({
  note_text: z.string().trim().min(1, NOTE).max(NOTE_TEXT_MAX, NOTE),
});

const SUBJECT = `El asunto debe tener entre 1 y ${EMAIL_SUBJECT_MAX} caracteres`;
const BODY = `El cuerpo debe tener entre 1 y ${EMAIL_BODY_MAX} caracteres`;
export const customerEmailInputSchema = z.object({
  subject: z.string().trim().min(1, SUBJECT).max(EMAIL_SUBJECT_MAX, SUBJECT),
  body: z.string().trim().min(1, BODY).max(EMAIL_BODY_MAX, BODY),
});

export const dismissInputSchema = z.object({
  reason: z.string().trim().max(DISMISS_REASON_MAX, `El motivo no puede superar ${DISMISS_REASON_MAX} caracteres`).optional().default(""),
});

export type FollowUpTaskInput = z.input<typeof followUpTaskInputSchema>;
export type OpportunityNoteInput = z.input<typeof opportunityNoteInputSchema>;
export type CustomerEmailInput = z.input<typeof customerEmailInputSchema>;

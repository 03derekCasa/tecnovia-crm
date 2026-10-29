import type { ACTION_TYPES, EntityType, PRIORITY_LEVELS } from "@/lib/ai/schemas";
import { addDaysToDate, formatDocumentDate, madridToday } from "@/lib/sales/status";

/** Stored urls are only linked when they are in-app paths ("/x", not "//host" or "javascript:"). */
export const isInternalPath = (url: string | null): url is string => !!url && url.startsWith("/") && !url.startsWith("//");

type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

export const PRIORITY_DISPLAY: Record<PriorityLevel, { label: "Crítica" | "Alta" | "Media" | "Baja"; tone: "clay" | "attention" | "neutral" }> = {
  CRITICAL: { label: "Crítica", tone: "clay" },
  HIGH: { label: "Alta", tone: "clay" },
  MEDIUM: { label: "Media", tone: "attention" },
  LOW: { label: "Baja", tone: "neutral" },
};

export const ENTITY_LINK_LABEL: Record<EntityType, string> = {
  invoice: "Ver factura",
  quote: "Ver presupuesto",
  order: "Ver pedido",
  opportunity: "Ver oportunidad",
  product: "Ver producto",
  customer: "Ver cliente",
};

export const changesLabel = (n: number) => `${n} ${n === 1 ? "cambio" : "cambios"} desde el último briefing`;

export const proposedActionsLabel = (n: number) => `${n} ${n === 1 ? "acción propuesta" : "acciones propuestas"}`;

export const ACTION_TYPE_LABEL: Record<(typeof ACTION_TYPES)[number], string> = {
  FOLLOWUP_TASK: "Tarea de seguimiento",
  OPPORTUNITY_NOTE: "Nota en la oportunidad",
  CUSTOMER_EMAIL: "Correo al cliente",
};

const DECISION_LABEL: Record<string, string> = { EXECUTED: "Ejecutada", DISMISSED: "Descartada", SUPERSEDED: "Sustituida" };

/** "Ejecutada · Ana López · 29/10/2026 09:05"; superseded actions have no decider or date. */
export function decisionLabel(proposal: { status: string; decided_at: string | null }, decidedBy: string | null): string {
  const when = proposal.decided_at && `${formatDocumentDate(madridToday(new Date(proposal.decided_at)))} ${madridTime(proposal.decided_at)}`;
  return [DECISION_LABEL[proposal.status] ?? proposal.status, decidedBy, when].filter(Boolean).join(" · ");
}

/** A mailto link; the recipient is optional. Line breaks become CRLF, as RFC 6068 asks for the body. */
export function buildMailto(to: string | null, subject: string, body: string): string {
  const address = to ? encodeURIComponent(to).replaceAll("%40", "@") : "";
  const crlf = body.replace(/\r?\n/g, "\r\n");
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(crlf)}`;
}

const timeFormat = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });

/** HH:MM in Europe/Madrid. */
export const madridTime = (iso: string) => timeFormat.format(new Date(iso));

export function dayLabel(date: string, today: string): string {
  if (date === today) return "Hoy";
  if (date === addDaysToDate(today, -1)) return "Ayer";
  return formatDocumentDate(date);
}

export function lastGeneratedLabel(generatedAt: string, today: string): string {
  const day = madridToday(new Date(generatedAt));
  const when = day === today ? "hoy" : day === addDaysToDate(today, -1) ? "ayer" : `el ${formatDocumentDate(day)}`;
  return `Último briefing generado ${when} a las ${madridTime(generatedAt)}.`;
}

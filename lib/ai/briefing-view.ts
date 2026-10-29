import type { EntityType, PRIORITY_LEVELS } from "@/lib/ai/schemas";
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

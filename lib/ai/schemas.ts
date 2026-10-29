import { z, type ZodError } from "zod";

export const PRIORITY_LEVELS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
export const PRIORITY_TYPES = [
  "OVERDUE_INVOICE",
  "QUOTE_EXPIRING",
  "QUOTE_EXPIRED",
  "ORDER_TO_INVOICE",
  "OPPORTUNITY_FOLLOW_UP",
  "LOW_STOCK",
  "CUSTOMER",
  "OTHER",
] as const;
export const RISK_LEVELS = ["HIGH", "MEDIUM", "LOW"] as const;

const ref = z.string().nullable().default(null);

const priority = z.object({
  priority: z.enum(PRIORITY_LEVELS),
  type: z.enum(PRIORITY_TYPES),
  title: z.string().min(1).max(140),
  description: z.string().min(1).max(400),
  suggested_action: z.string().min(1).max(400),
  ref,
});

/** An item that may link to a CRM record: opportunities and changes. */
const linkedItem = z.object({
  title: z.string().min(1).max(140),
  description: z.string().min(1).max(400),
  ref,
});

const win = z.object({
  title: z.string().min(1).max(140),
  description: z.string().min(1).max(400),
});

const risk = z.object({
  title: z.string().min(1).max(140),
  description: z.string().min(1).max(400),
  severity: z.enum(RISK_LEVELS),
});

export const modelBriefingSchema = z.object({
  headline: z.string().min(1).max(120),
  summary: z.string().min(1).max(600),
  priorities: z.array(priority).max(8).default([]),
  opportunities: z.array(linkedItem).max(5).default([]),
  wins: z.array(win).max(5).default([]),
  risks: z.array(risk).max(5).default([]),
  changes: z.array(linkedItem).max(5).default([]),
});

export type ModelBriefing = z.infer<typeof modelBriefingSchema>;
export type DailyPriority = z.infer<typeof priority>;
export type DailyOpportunity = z.infer<typeof linkedItem>;
export type DailyChange = z.infer<typeof linkedItem>;
export type DailyWin = z.infer<typeof win>;
export type DailyRisk = z.infer<typeof risk>;

export type EntityType = "invoice" | "quote" | "order" | "opportunity" | "product" | "customer";
export type RefTarget = { entity_type: EntityType; entity_id: string; url: string };

type Resolved<T extends { ref: string | null }> = Omit<T, "ref"> & {
  entity_type: EntityType | null;
  entity_id: string | null;
  url: string | null;
};
export type ResolvedPriority = Resolved<DailyPriority>;
export type ResolvedOpportunity = Resolved<DailyOpportunity>;
export type ResolvedChange = Resolved<DailyChange>;

export type BriefingContent = {
  headline: string;
  summary: string;
  priorities: ResolvedPriority[];
  opportunities: ResolvedOpportunity[];
  wins: DailyWin[];
  risks: DailyRisk[];
  changes: ResolvedChange[];
};

export type BriefingMetrics = {
  sales_today: string;
  sales_today_count: number;
  sales_month: string;
  pending_quotes: number;
  pending_quotes_value: string;
  pending_invoice_amount: string;
  orders_to_invoice: number;
  unpaid_amount: string;
  overdue_amount: string;
  overdue_count: number;
  average_ticket: string;
  conversion_rate: number;
};

export function parseModelJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidates = [fenced?.[1] ?? trimmed];
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(trimmed.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next candidate
    }
  }
  throw new Error("INVALID_JSON");
}

function resolveRef<T extends { ref: string | null }>(
  { ref, ...item }: T,
  refs: ReadonlyMap<string, RefTarget>,
): Resolved<T> {
  const target = ref ? refs.get(ref) : undefined;
  return {
    ...item,
    entity_type: target?.entity_type ?? null,
    entity_id: target?.entity_id ?? null,
    url: target?.url ?? null,
  } as unknown as Resolved<T>;
}

export function resolveRefs(b: ModelBriefing, refs: ReadonlyMap<string, RefTarget>): BriefingContent {
  return {
    headline: b.headline,
    summary: b.summary,
    priorities: b.priorities.map((p) => resolveRef(p, refs)),
    opportunities: b.opportunities.map((o) => resolveRef(o, refs)),
    wins: b.wins,
    risks: b.risks,
    changes: b.changes.map((c) => resolveRef(c, refs)),
  };
}

export function formatZodIssues(error: ZodError): string {
  return error.issues
    .slice(0, 20)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}

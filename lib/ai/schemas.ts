import { z, type ZodError } from "zod";
import { NOTE_TEXT_MAX, TASK_TITLE_MAX } from "@/lib/validations/ai-actions";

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
export const ACTION_TYPES = ["FOLLOWUP_TASK", "OPPORTUNITY_NOTE", "CUSTOMER_EMAIL"] as const;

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

/** Days until a proposed follow-up task is due when the model gives none. */
export const DEFAULT_DUE_IN_DAYS = 3;

export const proposedActionSchema = z.object({
  type: z.enum(ACTION_TYPES),
  // The title prefills the task title, so it shares its limit.
  title: z.string().min(1).max(TASK_TITLE_MAX),
  reason: z.string().min(1).max(400),
  ref: z.string().min(1),
  due_in_days: z.number().int().min(0).max(30).default(DEFAULT_DUE_IN_DAYS),
  note_text: z.string().min(1).max(NOTE_TEXT_MAX).optional(),
  email_goal: z.string().min(1).max(400).optional(),
});

export const modelBriefingSchema = z.object({
  headline: z.string().min(1).max(120),
  summary: z.string().min(1).max(600),
  priorities: z.array(priority).max(8).default([]),
  opportunities: z.array(linkedItem).max(5).default([]),
  wins: z.array(win).max(5).default([]),
  risks: z.array(risk).max(5).default([]),
  changes: z.array(linkedItem).max(5).default([]),
  proposed_actions: z.array(proposedActionSchema).max(5).default([]),
});

export type ModelBriefing = z.infer<typeof modelBriefingSchema>;
export type DailyPriority = z.infer<typeof priority>;
/** An opportunity or a change. */
export type DailyLinkedItem = z.infer<typeof linkedItem>;
export type ProposedAction = z.infer<typeof proposedActionSchema>;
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
export type ResolvedOpportunity = Resolved<DailyLinkedItem>;
export type ResolvedChange = Resolved<DailyLinkedItem>;

export type BriefingContent = {
  headline: string;
  summary: string;
  priorities: ResolvedPriority[];
  opportunities: ResolvedOpportunity[];
  wins: DailyWin[];
  risks: DailyRisk[];
  changes: ResolvedChange[];
};

/** An action the model proposes; it only changes the CRM once an admin approves it. */
export type ResolvedAction = {
  type: ProposedAction["type"];
  title: string;
  reason: string;
  payload: { due_in_days: number } | { note_text: string } | { email_goal: string };
  entity_type: EntityType;
  entity_id: string;
  url: string;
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

const NOTE_PREFIXES = ["opportunity:", "opportunity-request:"];
const EMAIL_PREFIXES = ["invoice:", "quote:", "order:", "customer:"];

function actionPayload(a: ProposedAction): ResolvedAction["payload"] | null {
  switch (a.type) {
    case "FOLLOWUP_TASK":
      return { due_in_days: a.due_in_days };
    case "OPPORTUNITY_NOTE":
      return a.note_text && NOTE_PREFIXES.some((p) => a.ref.startsWith(p)) ? { note_text: a.note_text } : null;
    case "CUSTOMER_EMAIL":
      return a.email_goal && EMAIL_PREFIXES.some((p) => a.ref.startsWith(p)) ? { email_goal: a.email_goal } : null;
  }
}

/** Drops the actions whose ref is unknown or does not fit their type. */
export function resolveActions(actions: ProposedAction[], refs: ReadonlyMap<string, RefTarget>): ResolvedAction[] {
  return actions.flatMap((a) => {
    const target = refs.get(a.ref);
    const payload = target && actionPayload(a);
    return target && payload ? [{ type: a.type, title: a.title, reason: a.reason, payload, ...target }] : [];
  });
}

export function formatZodIssues(error: ZodError): string {
  return error.issues
    .slice(0, 20)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}

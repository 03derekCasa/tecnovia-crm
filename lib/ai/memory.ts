import Decimal from "decimal.js";
import { z } from "zod";
import type { DailySalesContext } from "@/lib/ai/context";
import type { BriefingMetrics } from "@/lib/ai/schemas";

/** Max entries of `resolved` and `recurring`, so the memory stays small. */
const MEMORY_LIST_CAP = 10;

/** A stored global briefing as read back from the database; the jsonb columns are not trusted. */
export type PreviousBriefing = {
  briefing_date: string;
  headline: string;
  priorities: unknown;
  metrics: unknown;
  raw_context: unknown;
};

export type ResolvedStatus = "aceptado" | "cobrado" | "ya no está pendiente";

export type BriefingMemory = {
  previous: { date: string; headline: string; priority_titles: string[] };
  metric_changes: { metric: keyof BriefingMetrics; previous: string | number; current: string | number }[];
  resolved: { ref: string; label: string; now: ResolvedStatus }[];
  recurring: { ref: string; label: string; days: number }[];
};

type TodayContext = Pick<DailySalesContext, "attention" | "accepted_quotes" | "recent_payments">;

// Only the stored attention list must have the expected shape; priorities and metrics fall back to empty.
const previousSchema = z.object({
  briefing_date: z.string(),
  headline: z.string(),
  priorities: z.array(z.object({ title: z.string() })).catch([]),
  metrics: z.record(z.string(), z.unknown()).catch({}),
  raw_context: z.object({ attention: z.array(z.object({ ref: z.string().nullable(), label: z.string() })) }),
});

type ParsedPrevious = z.infer<typeof previousSchema>;

const refsOf = (items: { ref: string | null }[]) => new Set(items.flatMap((i) => (i.ref ? [i.ref] : [])));

function sameValue(previous: unknown, current: string | number): boolean | null {
  if (typeof previous !== "string" && typeof previous !== "number") return null;
  try {
    return new Decimal(previous).eq(current);
  } catch {
    return null;
  }
}

function metricChanges(metrics: BriefingMetrics, previous: ParsedPrevious["metrics"]): BriefingMemory["metric_changes"] {
  return (Object.keys(metrics) as (keyof BriefingMetrics)[]).flatMap((metric) => {
    const before = previous[metric];
    return sameValue(before, metrics[metric]) === false
      ? [{ metric, previous: before as string | number, current: metrics[metric] }]
      : [];
  });
}

/** Compares today's context with the previous briefings (newest first). Pure: every comparison is computed here. */
export function buildBriefingMemory(
  today: { context: TodayContext; metrics: BriefingMetrics },
  history: PreviousBriefing[],
): BriefingMemory | null {
  const valid = history.flatMap((h) => {
    const parsed = previousSchema.safeParse(h);
    return parsed.success ? [parsed.data] : [];
  });
  const last = valid[0];
  if (!last) return null;

  const { context } = today;
  const todayRefs = refsOf(context.attention);
  const accepted = refsOf(context.accepted_quotes.items);
  const paid = refsOf(context.recent_payments.items);

  const seen = new Set<string>();
  const resolved: BriefingMemory["resolved"] = [];
  for (const { ref, label } of last.raw_context.attention) {
    if (!ref || todayRefs.has(ref) || seen.has(ref)) continue;
    seen.add(ref);
    const now: ResolvedStatus = accepted.has(ref) ? "aceptado" : paid.has(ref) ? "cobrado" : "ya no está pendiente";
    resolved.push({ ref, label, now });
    if (resolved.length === MEMORY_LIST_CAP) break;
  }

  const previousRefs = valid.map((h) => refsOf(h.raw_context.attention));
  const recurring = context.attention
    .flatMap(({ ref, label }) => {
      if (!ref) return [];
      const streak = previousRefs.findIndex((refs) => !refs.has(ref));
      const days = 1 + (streak === -1 ? previousRefs.length : streak);
      return days >= 2 ? [{ ref, label, days }] : [];
    })
    .sort((a, b) => b.days - a.days)
    .slice(0, MEMORY_LIST_CAP);

  return {
    previous: { date: last.briefing_date, headline: last.headline, priority_titles: last.priorities.map((p) => p.title) },
    metric_changes: metricChanges(today.metrics, last.metrics),
    resolved,
    recurring,
  };
}

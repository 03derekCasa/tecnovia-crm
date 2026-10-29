import { describe, expect, it } from "vitest";
import { buildDailySalesContext, type ContextSources } from "@/lib/ai/context";
import { buildBriefingMemory, type PreviousBriefing } from "@/lib/ai/memory";
import type { AttentionItem } from "@/lib/sales/attention";
import { normalizeSalesReport } from "@/lib/sales/report";

const sources = (attention: string[] = []): ContextSources => ({
  today: "2026-10-29",
  report: normalizeSalesReport({ kpis: { overdue_value: "1200", overdue_count: 2, open_quotes_count: 3 } }),
  attention: attention.map(
    (href): AttentionItem => ({ kind: "OVERDUE_INVOICE", label: `L ${href}`, detail: "D", href, severity: "neutral" }),
  ),
  salesToday: { count: 0, total: "0.00" },
  recentPayments: { count: 0, total: "0.00", items: [] },
  acceptedQuotes: { count: 0, total: "0.00", items: [] },
  staleOpportunitiesCount: 0,
  staleOpportunities: [],
  lowStock: [],
  history: [],
});

const today = (s: ContextSources) => {
  const { context, metrics } = buildDailySalesContext(s);
  return { context, metrics };
};

const previous = (date: string, refs: string[], metrics: Record<string, unknown> = {}, truncated = false): PreviousBriefing => ({
  briefing_date: date,
  headline: `Briefing ${date}`,
  priorities: [{ title: "Cobrar F-1" }, { title: "Revisar P-2" }],
  metrics,
  raw_context: {
    attention: refs.map((ref) => ({ ref, label: `Prev ${ref}`, kind: "OVERDUE_INVOICE" })),
    attention_truncated: truncated,
  },
});

const truncatedToday = (s: ContextSources) => {
  const t = today(s);
  return { ...t, context: { ...t.context, attention_truncated: true } };
};

describe("buildBriefingMemory", () => {
  it("no history gives null", () => {
    expect(buildBriefingMemory(today(sources()), [])).toBeNull();
  });

  it("previous briefing comes from the newest history item", () => {
    const memory = buildBriefingMemory(today(sources()), [previous("2026-10-28", []), previous("2026-10-27", [])]);
    expect(memory?.previous).toEqual({
      date: "2026-10-28",
      headline: "Briefing 2026-10-28",
      priority_titles: ["Cobrar F-1", "Revisar P-2"],
    });
  });

  it("metric changes cover up, down and unchanged values with decimal comparison", () => {
    const memory = buildBriefingMemory(today(sources()), [
      previous("2026-10-28", [], { overdue_amount: "800.00", overdue_count: 3, pending_quotes: 3, sales_month: "0.0" }),
    ]);
    expect(memory?.metric_changes).toEqual([
      { metric: "overdue_amount", previous: "800.00", current: "1200.00" },
      { metric: "overdue_count", previous: 3, current: 2 },
    ]);
  });

  it("missing or invalid previous metrics are skipped", () => {
    const memory = buildBriefingMemory(today(sources()), [previous("2026-10-28", [], { overdue_amount: "abc", other: 1 })]);
    expect(memory?.metric_changes).toEqual([]);
  });

  it("resolved items say accepted, paid or no longer pending", () => {
    const s = sources(["/sales/invoices/i9"]);
    s.acceptedQuotes = {
      count: 1,
      total: "5.00",
      items: [{ id: "q1", number: "P-1", customer_name: null, total: "5.00", accepted_at: "2026-10-29T08:00:00Z" }],
    };
    s.recentPayments = {
      count: 1,
      total: "7.00",
      items: [{ invoice_id: "i1", invoice_number: "F-1", customer_name: null, amount: "7.00", payment_date: "2026-10-29" }],
    };
    const memory = buildBriefingMemory(today(s), [previous("2026-10-28", ["quote:q1", "invoice:i1", "order:o1", "invoice:i9"])]);
    expect(memory?.resolved).toEqual([
      { ref: "quote:q1", label: "Prev quote:q1", now: "aceptado" },
      { ref: "invoice:i1", label: "Prev invoice:i1", now: "cobrado" },
      { ref: "order:o1", label: "Prev order:o1", now: "ya no está pendiente" },
    ]);
  });

  it("recurring counts consecutive briefings and stops at the first gap", () => {
    const memory = buildBriefingMemory(today(sources(["/sales/invoices/a", "/sales/invoices/b", "/sales/invoices/c"])), [
      previous("2026-10-28", ["invoice:a", "invoice:b"]),
      previous("2026-10-27", ["invoice:b"]),
      previous("2026-10-26", ["invoice:a", "invoice:b"]),
    ]);
    expect(memory?.recurring).toEqual([
      { ref: "invoice:b", label: "L /sales/invoices/b", days: 4, at_least: false },
      { ref: "invoice:a", label: "L /sales/invoices/a", days: 2, at_least: false },
    ]);
  });

  it("a cut list today only reports accepted or paid items as resolved", () => {
    const s = sources();
    s.acceptedQuotes = {
      count: 1,
      total: "5.00",
      items: [{ id: "q1", number: "P-1", customer_name: null, total: "5.00", accepted_at: "2026-10-29T08:00:00Z" }],
    };
    const memory = buildBriefingMemory(truncatedToday(s), [previous("2026-10-28", ["quote:q1", "order:o1"])]);
    expect(memory?.resolved).toEqual([{ ref: "quote:q1", label: "Prev quote:q1", now: "aceptado" }]);
  });

  it("a cut previous list without the ref stops the count as a minimum", () => {
    const memory = buildBriefingMemory(today(sources(["/sales/invoices/a", "/sales/invoices/b"])), [
      previous("2026-10-28", ["invoice:a", "invoice:b"]),
      previous("2026-10-27", ["invoice:b"], {}, true),
      previous("2026-10-26", ["invoice:a"]),
    ]);
    expect(memory?.recurring).toEqual([
      { ref: "invoice:b", label: "L /sales/invoices/b", days: 3, at_least: false },
      { ref: "invoice:a", label: "L /sales/invoices/a", days: 2, at_least: true },
    ]);
  });

  it("a malformed newest row is skipped for the comparison but ends the streaks", () => {
    const broken = { briefing_date: "2026-10-28", headline: "Roto", priorities: null, metrics: null, raw_context: null };
    const memory = buildBriefingMemory(today(sources(["/sales/invoices/a"])), [
      broken as PreviousBriefing,
      previous("2026-10-27", ["invoice:a"], { overdue_count: 5 }),
    ]);
    expect(memory?.previous.date).toBe("2026-10-27");
    expect(memory?.metric_changes).toEqual([{ metric: "overdue_count", previous: 5, current: 2 }]);
    expect(memory?.recurring).toEqual([]);
  });

  it("malformed history items are ignored", () => {
    const bad = [
      { briefing_date: "2026-10-28", headline: "Roto", priorities: null, metrics: null, raw_context: { a: 1 } },
      { briefing_date: "2026-10-27", headline: "Roto", priorities: null, metrics: null, raw_context: null },
    ] as PreviousBriefing[];
    expect(buildBriefingMemory(today(sources()), bad)).toBeNull();
    const memory = buildBriefingMemory(today(sources()), [...bad, { ...previous("2026-10-26", []), priorities: "x" }]);
    expect(memory?.previous).toEqual({ date: "2026-10-26", headline: "Briefing 2026-10-26", priority_titles: [] });
  });

  it("resolved and recurring lists are capped at 10", () => {
    const refs = Array.from({ length: 15 }, (_, i) => `invoice:r${i}`);
    const hrefs = Array.from({ length: 15 }, (_, i) => `/sales/invoices/t${i}`);
    const todayRefs = hrefs.map((h) => `invoice:${h.split("/").pop()}`);
    const memory = buildBriefingMemory(today(sources(hrefs)), [previous("2026-10-28", [...refs, ...todayRefs])]);
    expect(memory?.resolved).toHaveLength(10);
    expect(memory?.recurring).toHaveLength(10);
  });
});

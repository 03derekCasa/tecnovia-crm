import { describe, expect, it } from "vitest";
import { buildDailySalesContext, refTargetFromKey, type ContextSources } from "@/lib/ai/context";
import { normalizeSalesReport } from "@/lib/sales/report";
import type { AttentionItem } from "@/lib/sales/attention";

const empty = (): ContextSources => ({
  today: "2026-10-29",
  report: normalizeSalesReport(null),
  attention: [],
  salesToday: { count: 0, total: "0.00" },
  recentPayments: { count: 0, total: "0.00", items: [] },
  acceptedQuotes: { count: 0, total: "0.00", items: [] },
  staleOpportunitiesCount: 0,
  staleOpportunities: [],
  lowStock: [],
  history: [],
});

const item = (href: string, kind: AttentionItem["kind"] = "OVERDUE_INVOICE"): AttentionItem => ({
  kind,
  label: "Label",
  detail: "Detail",
  amount: "10.00",
  href,
  severity: "neutral",
});

const keysDeep = (value: unknown): string[] =>
  value && typeof value === "object"
    ? Object.entries(value).flatMap(([k, v]) => [k, ...keysDeep(v)])
    : [];

describe("buildDailySalesContext", () => {
  it("empty CRM gives zero metrics and empty lists", () => {
    const { context, refs, metrics } = buildDailySalesContext(empty());
    expect(metrics.sales_today).toBe("0.00");
    expect(metrics.sales_month).toBe("0.00");
    expect(metrics.pending_quotes).toBe(0);
    expect(metrics.conversion_rate).toBe(0);
    expect(context.metrics).toEqual(metrics);
    expect(context.periods).toEqual({
      sales_today: "hoy",
      sales_month: "mes en curso",
      recent_payments: "últimos 7 días",
      accepted_quotes: "últimos 7 días",
      stale_opportunities: "sin cambios desde hace 7 días o más",
      average_ticket: "últimos 12 meses",
      conversion_rate: "últimos 12 meses",
    });
    expect(context.attention).toEqual([]);
    expect(context.recent_payments.items).toEqual([]);
    expect(context.accepted_quotes).toEqual({ count: 0, total: "0.00", items: [] });
    expect(context.stale_opportunities).toEqual([]);
    expect(context.low_stock).toEqual([]);
    expect(context.top_customers).toEqual([]);
    expect(context.memory).toBeNull();
    expect(context.attention_truncated).toBe(false);
    expect(refs.size).toBe(0);
  });

  it("metrics come from report kpis and sales today", () => {
    const s = empty();
    s.report = normalizeSalesReport({
      kpis: {
        invoiced_this_month: "1500.5",
        open_quotes_count: 3,
        open_quotes_value: "900",
        orders_to_invoice_count: 2,
        orders_to_invoice_value: "400",
        receivable_count: 4,
        receivable_value: "700",
        overdue_count: 1,
        overdue_value: "120",
        average_ticket: "250",
        conversion_rate: 40,
      },
    });
    s.salesToday = { count: 2, total: "321.00" };
    expect(buildDailySalesContext(s).metrics).toEqual({
      sales_today: "321.00",
      sales_today_count: 2,
      sales_month: "1500.50",
      pending_quotes: 3,
      pending_quotes_value: "900.00",
      pending_invoice_amount: "400.00",
      orders_to_invoice: 2,
      unpaid_amount: "700.00",
      overdue_amount: "120.00",
      overdue_count: 1,
      average_ticket: "250.00",
      conversion_rate: 40,
    });
  });

  it("attention items get refs from their href", () => {
    const s = empty();
    s.attention = [
      item("/sales/invoices/i1"),
      item("/sales/quotes/q1", "QUOTE_EXPIRED"),
      item("/sales/orders/o1", "ORDER_TO_INVOICE"),
      item("/sales/customers/company/c1", "CUSTOMER_PENDING"),
      item("/requests/r1", "OPPORTUNITY_WITHOUT_QUOTE"),
      item("/opportunities", "OPPORTUNITY_WITHOUT_QUOTE"),
    ];
    const { context, refs } = buildDailySalesContext(s);
    expect(context.attention.map((a) => a.ref)).toEqual([
      "invoice:i1",
      "quote:q1",
      "order:o1",
      "customer:company:c1",
      "opportunity-request:r1",
      null,
    ]);
    expect(refs.get("invoice:i1")).toEqual({ entity_type: "invoice", entity_id: "i1", url: "/sales/invoices/i1" });
    expect(refs.get("customer:company:c1")).toEqual({
      entity_type: "customer",
      entity_id: "c1",
      url: "/sales/customers/company/c1",
    });
    expect(refs.get("opportunity-request:r1")).toEqual({
      entity_type: "opportunity",
      entity_id: "r1",
      url: "/requests/r1",
    });
    expect(refs.size).toBe(5);
  });

  it("lists are capped and counts keep the full size", () => {
    const s = empty();
    s.attention = Array.from({ length: 30 }, (_, i) => item(`/sales/invoices/i${i}`));
    s.acceptedQuotes = {
      count: 37,
      total: "37.00",
      items: Array.from({ length: 12 }, (_, i) => ({
        id: `q${i}`,
        number: `P-${i}`,
        customer_name: null,
        total: "1.00",
        accepted_at: "2026-10-28T10:00:00Z",
      })),
    };
    s.staleOpportunitiesCount = 23;
    s.lowStock = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      name: `Product ${i}`,
      sku: null,
      stock_quantity: "0",
      minimum_stock: "5",
    }));
    s.recentPayments = {
      count: 12,
      total: "12.00",
      items: Array.from({ length: 12 }, (_, i) => ({
        invoice_id: `i${i}`,
        invoice_number: `F-${i}`,
        customer_name: null,
        amount: "1.00",
        payment_date: "2026-10-28",
      })),
    };
    const { context } = buildDailySalesContext(s);
    expect(context.attention).toHaveLength(25);
    expect(context.attention_truncated).toBe(true);
    expect(context.accepted_quotes).toMatchObject({ count: 37, total: "37.00" });
    expect(context.accepted_quotes.items).toHaveLength(10);
    expect(context.low_stock).toHaveLength(10);
    expect(context.recent_payments.items).toHaveLength(10);
    expect(context.counts).toEqual({
      attention: 30,
      recent_payments: 12,
      accepted_quotes: 37,
      stale_opportunities: 23,
      low_stock: 12,
    });
    expect(context.low_stock[0]?.ref).toBe("product:p0");
  });

  it("context has no email or phone keys", () => {
    const s = empty();
    s.attention = [item("/sales/invoices/i1")];
    s.report = normalizeSalesReport({
      by_customer: [{ contact_id: "c", company_id: null, name: "Ana", invoiced: "10" }],
    });
    s.staleOpportunities = [
      { id: "o1", title: "Deal", stage: "NEW", value: "5.00", request_id: "r1", days_idle: 9 },
    ];
    const keys = keysDeep(buildDailySalesContext(s).context).map((k) => k.toLowerCase());
    for (const banned of ["email", "phone", "address", "tax_id", "nif"]) {
      expect(keys.some((k) => k.includes(banned))).toBe(false);
    }
    expect(keys).toContain("top_customers");
  });

  it("stale opportunity ref points to its request", () => {
    const s = empty();
    s.staleOpportunities = [
      { id: "o1", title: "With request", stage: "NEW", value: "5.00", request_id: "r1", days_idle: 9 },
      { id: "o2", title: "No request", stage: "NEW", value: "6.00", request_id: null, days_idle: 8 },
    ];
    const { context, refs } = buildDailySalesContext(s);
    expect(context.stale_opportunities.map((o) => o.ref)).toEqual(["opportunity:o1", "opportunity:o2"]);
    expect(refs.get("opportunity:o1")).toEqual({ entity_type: "opportunity", entity_id: "o1", url: "/requests/r1" });
    expect(refs.get("opportunity:o2")).toEqual({ entity_type: "opportunity", entity_id: "o2", url: "/opportunities" });
  });

  it("memory links resolved items through the ref map", () => {
    const s = empty();
    s.history = [
      {
        briefing_date: "2026-10-28",
        headline: "Ayer",
        priorities: [],
        metrics: {},
        raw_context: { attention: [{ ref: "quote:q1", label: "P-1" }, { ref: "unknown:x", label: "X" }] },
      },
    ];
    const { context, refs } = buildDailySalesContext(s);
    expect(context.memory?.resolved.map((r) => r.ref)).toEqual(["quote:q1", "unknown:x"]);
    expect(refs.get("quote:q1")).toEqual({ entity_type: "quote", entity_id: "q1", url: "/sales/quotes/q1" });
    expect(refs.has("unknown:x")).toBe(false);
  });
});

describe("refTargetFromKey", () => {
  it("rebuilds the same targets as the context registrations", () => {
    expect(refTargetFromKey("invoice:i1")).toEqual({ entity_type: "invoice", entity_id: "i1", url: "/sales/invoices/i1" });
    expect(refTargetFromKey("quote:q1")).toEqual({ entity_type: "quote", entity_id: "q1", url: "/sales/quotes/q1" });
    expect(refTargetFromKey("order:o1")).toEqual({ entity_type: "order", entity_id: "o1", url: "/sales/orders/o1" });
    expect(refTargetFromKey("product:p1")).toEqual({ entity_type: "product", entity_id: "p1", url: "/sales/products/p1" });
    expect(refTargetFromKey("customer:contact:c1")).toEqual({
      entity_type: "customer",
      entity_id: "c1",
      url: "/sales/customers/contact/c1",
    });
    expect(refTargetFromKey("customer:company:c2")).toEqual({
      entity_type: "customer",
      entity_id: "c2",
      url: "/sales/customers/company/c2",
    });
    expect(refTargetFromKey("opportunity-request:r1")).toEqual({
      entity_type: "opportunity",
      entity_id: "r1",
      url: "/requests/r1",
    });
    expect(refTargetFromKey("opportunity:o1")).toEqual({ entity_type: "opportunity", entity_id: "o1", url: "/opportunities" });
  });

  it("rejects unknown or malformed keys", () => {
    for (const key of ["unknown:x", "invoice:", "invoice:a/b", "customer:x:c1", "customer:c1", "invoice"]) {
      expect(refTargetFromKey(key)).toBeNull();
    }
  });
});

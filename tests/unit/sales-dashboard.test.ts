import { describe, expect, it } from "vitest";
import { buildAttentionItems, type AttentionSources } from "@/lib/sales/attention";
import { isReportEmpty, normalizeSalesReport } from "@/lib/sales/report";

const today = "2026-10-28";
const soon = "2026-11-04";

const none: AttentionSources = { invoices: [], quotes: [], orders: [], opportunities: [], tasks: [] };

describe("normalizeSalesReport", () => {
  it("accepts numbers and strings and keeps money exact", () => {
    const r = normalizeSalesReport({
      kpis: { invoiced_this_month: 0.1 + 0.2, receivable_value: "10.5", open_quotes_count: "3", conversion_rate: "33.33" },
      monthly: [{ month: "2026-10", invoiced: "1200" }],
      by_customer: [{ contact_id: null, company_id: "c1", name: "Acme", invoiced: 99.9 }],
      top_products: [{ product_id: null, description: "Servicio", quantity: "2.5", revenue: "50" }],
      collected_vs_pending: { collected: 5, pending: "7.25" },
    });
    expect(r.kpis.invoiced_this_month).toBe("0.30");
    expect(r.kpis.receivable_value).toBe("10.50");
    expect(r.kpis.open_quotes_count).toBe(3);
    expect(r.kpis.conversion_rate).toBe(33.33);
    expect(r.monthly).toEqual([{ month: "2026-10", invoiced: "1200.00" }]);
    expect(r.by_customer[0]?.invoiced).toBe("99.90");
    expect(r.top_products[0]).toMatchObject({ quantity: "2.5", revenue: "50.00" });
    expect(r.collected_vs_pending).toEqual({ collected: "5.00", pending: "7.25" });
  });

  it("returns zeroed, empty data for a missing payload", () => {
    const r = normalizeSalesReport(null);
    expect(r.kpis.pipeline_value).toBe("0.00");
    expect(r.monthly).toEqual([]);
    expect(isReportEmpty(r, false)).toBe(true);
    expect(isReportEmpty(r, true)).toBe(false);
  });

  it("is not empty once there is activity", () => {
    expect(isReportEmpty(normalizeSalesReport({ kpis: { open_quotes_count: 1 } }), false)).toBe(false);
  });
});

describe("buildAttentionItems", () => {
  it("orders groups by urgency and links each record", () => {
    const items = buildAttentionItems(
      {
        opportunities: [{ id: "o1", title: "Web nueva", request_id: "r1", value: 500 }],
        tasks: [{ id: "t1", title: "Llamar a Acme", due_date: today, url: "/sales/quotes/q1" }],
        orders: [{ id: "so1", number: "SO-2026-0001", customer_name: "Acme", sales_order_lines: [{ quantity: 2, quantity_invoiced: 1 }] }],
        quotes: [
          { id: "q2", number: "Q-2026-0002", customer_name: "Beta", valid_until: "2026-10-20", total: 10 },
          { id: "q1", number: "Q-2026-0001", customer_name: "Acme", valid_until: "2026-11-04", total: 20 },
        ],
        invoices: [
          { id: "i2", number: "INV-2026-0002", customer_name: "Beta", status: "PARTIALLY_PAID", due_date: "2026-11-10", amount_due: "40" },
          { id: "i1", number: "INV-2026-0001", customer_name: "Acme", status: "ISSUED", due_date: "2026-10-27", amount_due: 30 },
        ],
      },
      today,
      soon,
    );
    expect(items.map((i) => i.kind)).toEqual([
      "OVERDUE_INVOICE",
      "TASK_DUE",
      "PARTIAL_INVOICE",
      "QUOTE_EXPIRING",
      "QUOTE_EXPIRED",
      "ORDER_TO_INVOICE",
      "OPPORTUNITY_WITHOUT_QUOTE",
    ]);
    expect(items.map((i) => i.href)).toEqual([
      "/sales/invoices/i1",
      "/sales/quotes/q1",
      "/sales/invoices/i2",
      "/sales/quotes/q1",
      "/sales/quotes/q2",
      "/sales/orders/so1",
      "/requests/r1",
    ]);
    expect(items[0]).toMatchObject({ severity: "clay", amount: "30.00" });
  });

  it("lists due follow-up tasks, overdue ones first in clay, and links their record or the pending page", () => {
    const items = buildAttentionItems(
      {
        ...none,
        tasks: [
          { id: "t1", title: "Llamar a Acme", due_date: "2026-10-20", url: "/sales/invoices/i1" },
          { id: "t2", title: "Revisar pedido", due_date: today, url: null },
          { id: "t3", title: "Enlace externo", due_date: today, url: "//evil.example" },
        ],
      },
      today,
      soon,
    );
    expect(items).toEqual([
      { kind: "TASK_DUE", label: "Tarea: Llamar a Acme", detail: "Venció el 20/10/2026", href: "/sales/invoices/i1", severity: "clay" },
      { kind: "TASK_DUE", label: "Tarea: Revisar pedido", detail: "Vence hoy", href: "/sales/pending", severity: "attention" },
      { kind: "TASK_DUE", label: "Tarea: Enlace externo", detail: "Vence hoy", href: "/sales/pending", severity: "attention" },
    ]);
  });

  it("lists an overdue partially paid invoice once, as overdue", () => {
    const items = buildAttentionItems(
      { ...none, invoices: [{ id: "i1", number: "INV-1", customer_name: null, status: "PARTIALLY_PAID", due_date: "2026-10-01", amount_due: 5 }] },
      today,
      soon,
    );
    expect(items.map((i) => i.kind)).toEqual(["OVERDUE_INVOICE"]);
  });

  it("skips fully invoiced orders and uses /opportunities without a request", () => {
    const items = buildAttentionItems(
      {
        ...none,
        orders: [{ id: "so1", number: "SO-1", customer_name: "Acme", sales_order_lines: [{ quantity: "1.5", quantity_invoiced: "1.500" }] }],
        opportunities: [{ id: "o1", title: "Lead", request_id: null, value: 0 }],
      },
      today,
      soon,
    );
    expect(items.map((i) => i.kind)).toEqual(["OPPORTUNITY_WITHOUT_QUOTE"]);
    expect(items[0]?.href).toBe("/opportunities");
  });

  it("counts a quote valid until today as expiring, not expired", () => {
    const items = buildAttentionItems(
      { ...none, quotes: [{ id: "q1", number: "Q-1", customer_name: "Acme", valid_until: today, total: 1 }] },
      today,
      soon,
    );
    expect(items.map((i) => i.kind)).toEqual(["QUOTE_EXPIRING"]);
  });

  describe("customers with pending documents", () => {
    const quote = (id: string, keys: object, valid_until = "2026-12-01") => ({ id, number: id, customer_name: "Acme", valid_until, total: 1, ...keys });
    const order = (id: string, keys: object) => ({ id, number: id, customer_name: "Acme", sales_order_lines: [{ quantity: 1, quantity_invoiced: 0 }], ...keys });
    const invoice = (id: string, keys: object) => ({ id, number: id, customer_name: "Acme", status: "ISSUED", due_date: "2026-12-01", amount_due: 1, ...keys });

    it("needs at least two documents and links the contact record", () => {
      const one = buildAttentionItems({ ...none, quotes: [quote("q1", { contact_id: "c1" })] }, today, soon);
      expect(one.filter((i) => i.kind === "CUSTOMER_PENDING")).toEqual([]);
      const two = buildAttentionItems(
        { ...none, quotes: [quote("q1", { contact_id: "c1" })], orders: [order("so1", { contact_id: "c1" })] },
        today,
        soon,
      );
      expect(two.at(-1)).toMatchObject({ kind: "CUSTOMER_PENDING", detail: "2 documentos pendientes", href: "/sales/customers/contact/c1", severity: "neutral" });
    });

    it("keys companies separately from contacts and sorts after opportunities", () => {
      const items = buildAttentionItems(
        {
          ...none,
          quotes: [quote("q1", { company_id: "k1" })],
          orders: [order("so1", { company_id: "k1" })],
          invoices: [invoice("i1", { contact_id: "k1" })],
          opportunities: [{ id: "o1", title: "Lead", request_id: null, value: 0 }],
        },
        today,
        soon,
      );
      const customers = items.filter((i) => i.kind === "CUSTOMER_PENDING");
      expect(customers).toHaveLength(1);
      expect(customers[0]?.href).toBe("/sales/customers/company/k1");
      expect(items.at(-1)?.kind).toBe("CUSTOMER_PENDING");
      expect(items.at(-2)?.kind).toBe("OPPORTUNITY_WITHOUT_QUOTE");
    });

    it("counts a document with both a contact and a company for each of them", () => {
      const items = buildAttentionItems(
        {
          ...none,
          quotes: [quote("q1", { contact_id: "c1", company_id: "k1" })],
          orders: [order("so1", { company_id: "k1" }), order("so2", { contact_id: "c1", company_id: "k1" })],
        },
        today,
        soon,
      );
      const customers = items.filter((i) => i.kind === "CUSTOMER_PENDING");
      // The company sorts first: it holds all three documents, its contact the two it is on.
      expect(customers.map((c) => [c.href, c.detail])).toEqual([
        ["/sales/customers/company/k1", "3 documentos pendientes"],
        ["/sales/customers/contact/c1", "2 documentos pendientes"],
      ]);
    });

    it("ignores expired quotes and customers without a record", () => {
      const items = buildAttentionItems(
        { ...none, quotes: [quote("q1", { contact_id: "c1" }, "2026-10-01"), quote("q2", {})], orders: [order("so1", { contact_id: "c1" }), order("so2", {})] },
        today,
        soon,
      );
      expect(items.filter((i) => i.kind === "CUSTOMER_PENDING")).toEqual([]);
    });

    it("counts invoices only when they are provided (invoice permission)", () => {
      const withoutInvoices = buildAttentionItems({ ...none, orders: [order("so1", { contact_id: "c1" })] }, today, soon);
      expect(withoutInvoices.filter((i) => i.kind === "CUSTOMER_PENDING")).toEqual([]);
      const withInvoices = buildAttentionItems(
        { ...none, orders: [order("so1", { contact_id: "c1" })], invoices: [invoice("i1", { contact_id: "c1" })] },
        today,
        soon,
      );
      expect(withInvoices.filter((i) => i.kind === "CUSTOMER_PENDING")).toHaveLength(1);
    });
  });
});

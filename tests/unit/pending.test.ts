import { describe, expect, it } from "vitest";
import { hasQuantityToInvoice } from "@/lib/sales/attention";
import {
  GROUP_STATUSES,
  MAX_PENDING_ITEMS,
  PENDING_STATUS_OPTIONS,
  filterByAmount,
  invoiceItem,
  madridDayStartUtc,
  opportunityItem,
  orderItem,
  parsePendingFilters,
  quoteItem,
  remainingValue,
  summarizeItems,
  taskItem,
  type PendingItem,
} from "@/lib/sales/pending";

const UUID = "0b9f6d1e-3c1a-4a52-9d52-6a2f5c0b7e11";

describe("parsePendingFilters", () => {
  it("keeps valid values and normalises amounts", () => {
    expect(
      parsePendingFilters({
        salespersonId: UUID,
        customer: "  Acme ",
        from: "2026-10-01",
        to: "2026-10-28",
        status: "SENT",
        minAmount: "1.250,50",
        maxAmount: "3000",
      }),
    ).toEqual({
      salespersonId: UUID,
      customer: "Acme",
      from: "2026-10-01",
      to: "2026-10-28",
      status: "SENT",
      minAmount: "1250.5",
      maxAmount: "3000",
    });
  });

  it("drops malformed, repeated-invalid and out-of-range values", () => {
    expect(
      parsePendingFilters({
        salespersonId: "not-a-uuid",
        customer: "   ",
        from: "2026-02-30",
        to: ["nope", "2026-10-01"],
        status: "CANCELLED",
        minAmount: "abc",
        maxAmount: "-5",
      }),
    ).toEqual({
      salespersonId: undefined,
      customer: undefined,
      from: undefined,
      to: undefined,
      status: undefined,
      minAmount: undefined,
      maxAmount: undefined,
    });
  });

  it("takes the first value of a repeated param", () => {
    expect(parsePendingFilters({ status: ["READY", "SENT"] }).status).toBe("READY");
  });
});

describe("status options", () => {
  it("only offers statuses some group can hold, without duplicates", () => {
    const values = PENDING_STATUS_OPTIONS.map((o) => o.value);
    expect(new Set(values).size).toBe(values.length);
    expect(values).not.toContain("CANCELLED");
    expect(values).toEqual(expect.arrayContaining(["DRAFT", "SENT", "READY", "ISSUED", "PARTIALLY_PAID"]));
    expect(GROUP_STATUSES.opportunitiesWithoutQuote).toEqual([]);
    expect(GROUP_STATUSES.followUpTasks).toEqual([]);
  });
});

describe("summarizeItems", () => {
  const item = (n: number, amount: string): PendingItem => ({
    id: String(n), title: `X-${n}`, customer: null, detail: "", amount, href: "/", hint: "", status: null,
  });

  it("counts and sums every item but keeps only the first 20", () => {
    const all = Array.from({ length: 25 }, (_, i) => item(i, "0.10"));
    const g = summarizeItems(all);
    expect(g.count).toBe(25);
    expect(g.total).toBe("2.50");
    expect(g.items).toHaveLength(MAX_PENDING_ITEMS);
    expect(g.items[0]?.id).toBe("0");
  });

  it("is empty and zero for no items", () => {
    expect(summarizeItems([])).toEqual({ count: 0, total: "0.00", items: [] });
  });
});

describe("item mappers", () => {
  const doc = { id: "1", number: "Q-2026-0001", customer_name: "Acme", status: "DRAFT" };

  it("hints a draft quote to send and a sent one to follow up", () => {
    const draft = quoteItem({ ...doc, valid_until: "2026-11-01", total: 10 });
    expect(draft).toMatchObject({ hint: "Enviar al cliente", href: "/sales/quotes/1", amount: "10.00" });
    expect(quoteItem({ ...doc, status: "SENT", valid_until: "2026-11-01", total: 10 }).hint).toBe("Hacer seguimiento");
  });

  it("links orders and uses the given hint and amount", () => {
    const o = orderItem({ ...doc, status: "READY", order_date: "2026-10-01", total: 100 }, "Preparar pedido", "40.5");
    expect(o).toMatchObject({ href: "/sales/orders/1", hint: "Preparar pedido", amount: "40.50", status: "READY" });
  });

  it("flags overdue invoices", () => {
    const inv = { ...doc, status: "ISSUED", due_date: "2026-10-01", amount_due: "55.5" };
    expect(invoiceItem(inv, true)).toMatchObject({ hint: "Reclamar cobro", status: "OVERDUE", amount: "55.50" });
    expect(invoiceItem(inv, false)).toMatchObject({ hint: "Registrar cobro", status: "ISSUED" });
  });

  it("sends opportunities to a new quote", () => {
    expect(opportunityItem({ id: UUID, title: "Deal", value: 5 })).toMatchObject({
      href: `/sales/quotes/new?opportunityId=${UUID}`,
      hint: "Crear presupuesto",
    });
  });
});

describe("taskItem", () => {
  const task = { id: "t1", title: "Llamar a Acme", due_date: "2026-10-30", url: "/sales/invoices/i1", entity_type: "invoice" };

  it("shows the due date and links the record of the task", () => {
    expect(taskItem(task, "2026-10-29")).toEqual({
      id: "t1",
      title: "Llamar a Acme",
      customer: null,
      detail: "Vence el 30/10/2026",
      amount: "0.00",
      href: "/sales/invoices/i1",
      hint: "Ver factura",
      status: null,
    });
  });

  it("flags an overdue task", () => {
    expect(taskItem(task, "2026-11-02").detail).toBe("Venció el 30/10/2026");
  });

  it("has no record link without an in-app url", () => {
    for (const url of [null, "https://evil.example"]) {
      expect(taskItem({ ...task, url, entity_type: null }, "2026-10-29")).toMatchObject({ href: "/sales/pending", hint: "" });
    }
  });
});

describe("invoicing predicates shared with the dashboard", () => {
  it("detects remaining quantity", () => {
    expect(hasQuantityToInvoice([{ quantity: 2, quantity_invoiced: 2 }])).toBe(false);
    expect(hasQuantityToInvoice([{ quantity: 2, quantity_invoiced: 2 }, { quantity: "1.5", quantity_invoiced: "0.5" }])).toBe(true);
  });

  it("values the remaining quantity pro rata", () => {
    expect(
      remainingValue([
        { quantity: 3, quantity_invoiced: 1, line_total: 90 },
        { quantity: 1, quantity_invoiced: 1, line_total: 10 },
        { quantity: 3, quantity_invoiced: 0, line_total: "10.00" },
      ]),
    ).toBe("70.00");
  });
});

describe("filterByAmount", () => {
  const at = (amount: string): PendingItem => ({ id: amount, title: "", customer: null, detail: "", amount, href: "/", hint: "", status: null });
  const items = [at("10.00"), at("40.50"), at("100.00")];

  it("filters on the displayed (unbilled) amount, bounds inclusive", () => {
    expect(filterByAmount(items, "40.5", "100").map((i) => i.amount)).toEqual(["40.50", "100.00"]);
    expect(filterByAmount(items, undefined, "40.49").map((i) => i.amount)).toEqual(["10.00"]);
    expect(filterByAmount(items)).toHaveLength(3);
  });
});

describe("madridDayStartUtc", () => {
  it("maps a Madrid day start to UTC in winter and summer", () => {
    expect(madridDayStartUtc("2026-01-15")).toBe("2026-01-14T23:00:00.000Z");
    expect(madridDayStartUtc("2026-07-15")).toBe("2026-07-14T22:00:00.000Z");
  });

  it("handles the DST changes and the day after", () => {
    // Clocks go forward on 2026-03-29 and back on 2026-10-25.
    expect(madridDayStartUtc("2026-03-29")).toBe("2026-03-28T23:00:00.000Z");
    expect(madridDayStartUtc("2026-03-29", 1)).toBe("2026-03-29T22:00:00.000Z");
    expect(madridDayStartUtc("2026-10-25")).toBe("2026-10-24T22:00:00.000Z");
    expect(madridDayStartUtc("2026-10-25", 1)).toBe("2026-10-25T23:00:00.000Z");
  });
});

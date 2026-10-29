import { describe, expect, it } from "vitest";
import {
  INVOICEABLE_ORDER_STATUSES,
  RECEIVABLE_INVOICE_STATUSES,
  addDaysToDate,
  effectiveInvoiceStatus,
  effectiveQuoteStatus,
  formatDocumentDate,
  isLowStock,
  isReceivableInvoice,
  madridToday,
  nextOrderStatuses,
  openQuotesFilter,
} from "@/lib/sales/status";
import { actionFailure, dbErrorMessage, validationFailure } from "@/lib/sales/errors";
import { productSchema, quoteSchema } from "@/lib/validations/sales";

describe("shared status sets", () => {
  it("lists the order statuses that can still be invoiced", () => {
    expect(INVOICEABLE_ORDER_STATUSES).toEqual(["CONFIRMED", "PROCESSING", "READY", "DELIVERED", "PARTIALLY_INVOICED"]);
  });

  it("treats issued and partially paid invoices as receivable", () => {
    expect(RECEIVABLE_INVOICE_STATUSES).toEqual(["ISSUED", "PARTIALLY_PAID"]);
    expect(isReceivableInvoice("ISSUED")).toBe(true);
    expect(isReceivableInvoice("PARTIALLY_PAID")).toBe(true);
    expect(isReceivableInvoice("PAID")).toBe(false);
    expect(isReceivableInvoice("CANCELLED")).toBe(false);
  });

  it("builds the open quotes filter: drafts and sent quotes still valid on the given day", () => {
    expect(openQuotesFilter("2026-10-29")).toBe("status.eq.DRAFT,and(status.eq.SENT,valid_until.gte.2026-10-29)");
  });
});

describe("effectiveQuoteStatus", () => {
  it("expires SENT quotes past their validity", () => {
    expect(effectiveQuoteStatus({ status: "SENT", valid_until: "2026-01-01" }, "2026-02-01")).toBe("EXPIRED");
    expect(effectiveQuoteStatus({ status: "SENT", valid_until: "2026-02-01" }, "2026-02-01")).toBe("SENT");
  });

  it("leaves other statuses alone", () => {
    expect(effectiveQuoteStatus({ status: "DRAFT", valid_until: "2026-01-01" }, "2026-02-01")).toBe("DRAFT");
  });
});

describe("document dates", () => {
  it("adds calendar days across month and year ends", () => {
    expect(addDaysToDate("2026-10-28", 30)).toBe("2026-11-27");
    expect(addDaysToDate("2026-12-20", 15)).toBe("2027-01-04");
  });

  it("formats ISO dates as dd/MM/yyyy", () => {
    expect(formatDocumentDate("2026-03-05")).toBe("05/03/2026");
  });
});

describe("effectiveInvoiceStatus", () => {
  it("marks unpaid invoices past due as OVERDUE", () => {
    expect(effectiveInvoiceStatus({ status: "ISSUED", due_date: "2026-01-01" }, "2026-02-01")).toBe("OVERDUE");
    expect(effectiveInvoiceStatus({ status: "PARTIALLY_PAID", due_date: "2026-01-01" }, "2026-02-01")).toBe("OVERDUE");
    expect(effectiveInvoiceStatus({ status: "ISSUED", due_date: "2026-02-01" }, "2026-02-01")).toBe("ISSUED");
  });

  it("never marks PAID or CANCELLED as overdue", () => {
    expect(effectiveInvoiceStatus({ status: "PAID", due_date: "2026-01-01" }, "2026-02-01")).toBe("PAID");
    expect(effectiveInvoiceStatus({ status: "CANCELLED", due_date: "2026-01-01" }, "2026-02-01")).toBe("CANCELLED");
  });
});

describe("madridToday", () => {
  it("returns a YYYY-MM-DD date", () => {
    expect(madridToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("uses the Madrid date across the UTC midnight boundary", () => {
    expect(madridToday(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
    expect(madridToday(new Date("2026-07-31T21:59:00Z"))).toBe("2026-07-31");
    expect(madridToday(new Date("2026-07-31T22:00:00Z"))).toBe("2026-08-01");
  });
});

describe("nextOrderStatuses", () => {
  it("moves forward only, skipping allowed, never offering CANCELLED", () => {
    expect(nextOrderStatuses("CONFIRMED")).toEqual(["PROCESSING", "READY", "DELIVERED"]);
    expect(nextOrderStatuses("PROCESSING")).toEqual(["READY", "DELIVERED"]);
    expect(nextOrderStatuses("READY")).toEqual(["DELIVERED"]);
    expect(nextOrderStatuses("DELIVERED")).toEqual([]);
  });

  it("only allows delivery once invoicing started", () => {
    expect(nextOrderStatuses("PARTIALLY_INVOICED", null)).toEqual(["DELIVERED"]);
    expect(nextOrderStatuses("INVOICED", null)).toEqual(["DELIVERED"]);
    expect(nextOrderStatuses("INVOICED", "2026-03-01T10:00:00Z")).toEqual([]);
  });

  it("has no transitions from cancelled or draft orders", () => {
    expect(nextOrderStatuses("CANCELLED")).toEqual([]);
    expect(nextOrderStatuses("DRAFT")).toEqual([]);
  });

  it("never offers CONFIRMED or CANCELLED", () => {
    const all = ["DRAFT", "CONFIRMED", "PROCESSING", "READY", "DELIVERED", "PARTIALLY_INVOICED", "INVOICED", "CANCELLED"] as const;
    for (const s of all) {
      expect(nextOrderStatuses(s)).not.toContain("CONFIRMED");
      expect(nextOrderStatuses(s)).not.toContain("CANCELLED");
    }
  });
});

describe("isLowStock", () => {
  it("flags tracked products at or below the minimum", () => {
    expect(isLowStock({ track_stock: true, stock_quantity: 2, minimum_stock: 5 })).toBe(true);
    expect(isLowStock({ track_stock: true, stock_quantity: 5, minimum_stock: 5 })).toBe(true);
    expect(isLowStock({ track_stock: true, stock_quantity: 6, minimum_stock: 5 })).toBe(false);
  });

  it("ignores products without stock control", () => {
    expect(isLowStock({ track_stock: false, stock_quantity: 0, minimum_stock: 5 })).toBe(false);
  });
});

describe("action failures", () => {
  it("keeps the first validation message per field", () => {
    const parsed = productSchema.safeParse({ name: "", salePrice: "abc", taxRate: "21" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(validationFailure(parsed.error)).toEqual({
      ok: false,
      message: "Revisa los campos marcados.",
      fieldErrors: { name: "Obligatorio", salePrice: "Número no válido" },
    });
  });

  it("keys nested errors by their dotted path", () => {
    const parsed = quoteSchema.safeParse({
      contactId: "",
      companyId: "",
      lines: [{ description: "Router", quantity: "0", unitPrice: "10", discountPercent: "0", taxRate: "21" }],
    });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(validationFailure(parsed.error)).toMatchObject({
      fieldErrors: { "lines.0.quantity": "Debe ser mayor que 0" },
    });
  });

  it("uses the error message or the fallback", () => {
    expect(actionFailure(new Error("boom"))).toEqual({ ok: false, message: "boom" });
    expect(actionFailure("x")).toEqual({ ok: false, message: "No se pudo completar la acción." });
  });
});

describe("dbErrorMessage", () => {
  it("passes RPC messages through and maps known codes", () => {
    expect(dbErrorMessage({ code: "P0001", message: "Pedido no encontrado" })).toBe("Pedido no encontrado");
    expect(dbErrorMessage({ code: "23505", message: "dup" })).toContain("Ya existe");
    expect(dbErrorMessage({ code: "42501", message: "denied" })).toBe("No tienes permiso para realizar esta acción.");
    expect(dbErrorMessage({ message: "boom" })).toBe("Error de base de datos: boom");
  });
});

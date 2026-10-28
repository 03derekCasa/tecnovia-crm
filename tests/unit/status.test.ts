import { describe, expect, it } from "vitest";
import { effectiveInvoiceStatus, effectiveQuoteStatus, madridToday, nextOrderStatuses } from "@/lib/sales/status";
import { dbErrorMessage } from "@/lib/sales/errors";

describe("effectiveQuoteStatus", () => {
  it("expires SENT quotes past their validity", () => {
    expect(effectiveQuoteStatus({ status: "SENT", valid_until: "2026-01-01" }, "2026-02-01")).toBe("EXPIRED");
    expect(effectiveQuoteStatus({ status: "SENT", valid_until: "2026-02-01" }, "2026-02-01")).toBe("SENT");
  });

  it("leaves other statuses alone", () => {
    expect(effectiveQuoteStatus({ status: "DRAFT", valid_until: "2026-01-01" }, "2026-02-01")).toBe("DRAFT");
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

  it("has no transitions from cancelled orders", () => {
    expect(nextOrderStatuses("CANCELLED")).toEqual([]);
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

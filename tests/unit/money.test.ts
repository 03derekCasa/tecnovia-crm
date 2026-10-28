import { describe, expect, it } from "vitest";
import { computeLine, computeTotals, formatMoney, formatQuantity, invoicedPercentByQuantity, invoicedTotal, parseDecimal, remainingQuantity } from "@/lib/sales/money";

describe("parseDecimal", () => {
  it("accepts Spanish and plain formats", () => {
    expect(parseDecimal("1,5")).toBe("1.5");
    expect(parseDecimal("1.250,50")).toBe("1250.5");
    expect(parseDecimal("1250.50")).toBe("1250.5");
  });

  it("treats dot-grouped digits as Spanish thousands", () => {
    expect(parseDecimal("1.250")).toBe("1250");
    expect(parseDecimal("12.500")).toBe("12500");
    expect(parseDecimal("1.250.000")).toBe("1250000");
  });

  it("treats other single dots as the decimal mark", () => {
    expect(parseDecimal("1.25")).toBe("1.25");
    expect(parseDecimal("0.125")).toBe("0.125");
    expect(parseDecimal("1250.50")).toBe("1250.5");
  });

  it("rejects non numeric input", () => {
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("1,2,3")).toBeNull();
  });
});

describe("computeLine", () => {
  it("rounds per line like the SQL trigger", () => {
    expect(computeLine({ quantity: "1.5", unitPrice: "10", discountPercent: "10", taxRate: "21" })).toEqual({
      discount: "1.50",
      subtotal: "13.50",
      tax: "2.84",
      total: "16.34",
    });
  });

  it("does not suffer from float errors", () => {
    expect(computeLine({ quantity: 3, unitPrice: "0.10", discountPercent: 0, taxRate: 0 }).subtotal).toBe("0.30");
  });
});

describe("computeTotals", () => {
  it("groups by tax rate and adds up", () => {
    const lines = [21, 10, 4, 0].map((taxRate) => ({
      quantity: 1,
      unitPrice: "100.10",
      discountPercent: 0,
      taxRate,
    }));
    const totals = computeTotals(lines);
    expect(totals.taxBreakdown).toEqual([
      { rate: "21.00", base: "100.10", tax: "21.02" },
      { rate: "10.00", base: "100.10", tax: "10.01" },
      { rate: "4.00", base: "100.10", tax: "4.00" },
      { rate: "0.00", base: "100.10", tax: "0.00" },
    ]);
    expect(totals).toMatchObject({ subtotal: "400.40", discountTotal: "0.00", taxTotal: "35.03", total: "435.43" });
  });
});

describe("formatters", () => {
  it("formats money and quantities in es-ES", () => {
    expect(formatMoney(1450)).toBe(new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(1450));
    expect(formatMoney(null)).toContain("0,00");
    expect(formatQuantity("1.5")).toBe("1,5");
  });
});

describe("order invoicing helpers", () => {
  it("subtracts invoiced quantities without float errors", () => {
    expect(remainingQuantity(0.3, 0.1)).toBe(0.2);
    expect(remainingQuantity(2, 2)).toBe(0);
  });

  it("sums the totals of the non-cancelled invoices exactly", () => {
    const invoices = [
      { status: "PAID" as const, total: 100.1 },
      { status: "CANCELLED" as const, total: 999 },
      { status: "ISSUED" as const, total: 0.2 },
    ];
    expect(invoicedTotal(invoices)).toBe("100.30");
    expect(invoicedTotal([])).toBe("0.00");
  });

  it("measures invoicing progress by quantity when amounts are not readable", () => {
    expect(invoicedPercentByQuantity([{ quantity: 3, quantity_invoiced: 1 }, { quantity: 1, quantity_invoiced: 1 }])).toBe(50);
    expect(invoicedPercentByQuantity([{ quantity: 0.3, quantity_invoiced: 0.1 }])).toBe(33);
    expect(invoicedPercentByQuantity([{ quantity: 2, quantity_invoiced: 2 }])).toBe(100);
    expect(invoicedPercentByQuantity([])).toBe(0);
  });
});

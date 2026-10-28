import { describe, expect, it } from "vitest";
import { computeLine, computeTotals, formatMoney, formatQuantity, invoicedAmount, parseDecimal, remainingQuantity } from "@/lib/sales/money";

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

  it("values the invoiced part of each line rounded to cents", () => {
    const lines = [
      { quantity: 3, quantity_invoiced: 1, line_total: 100 },
      { quantity: 2, quantity_invoiced: 2, line_total: 50.5 },
      { quantity: 1, quantity_invoiced: 0, line_total: 10 },
    ];
    expect(invoicedAmount(lines)).toBe("83.83");
  });
});

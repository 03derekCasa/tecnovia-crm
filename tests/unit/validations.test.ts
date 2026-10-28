import { describe, expect, it } from "vitest";
import {
  companySettingsSchema,
  paymentSchema,
  productSchema,
  quoteSchema,
} from "@/lib/validations/sales";

const uuid = "0b0e7a3c-5c1f-4a53-9a6e-8c1f3d2b4a10";
const line = { description: "Servicio", quantity: "1,5", unitPrice: "10", discountPercent: "0", taxRate: "21" };

describe("paymentSchema", () => {
  const base = { invoiceId: uuid, method: "CASH" as const };

  it.each(["0", "-5", "10,555", "abc"])("rejects amount %s", (amount) => {
    expect(paymentSchema.safeParse({ ...base, amount }).success).toBe(false);
  });

  it("rejects a non-uuid requestId", () => {
    expect(paymentSchema.safeParse({ ...base, amount: "10", requestId: "nope" }).success).toBe(false);
  });

  it("accepts Spanish format and normalises it", () => {
    const parsed = paymentSchema.safeParse({ ...base, amount: "10,55", requestId: uuid });
    expect(parsed.success && parsed.data.amount).toBe("10.55");
  });
});

describe("quoteSchema", () => {
  it("requires a contact or a company", () => {
    const result = quoteSchema.safeParse({ lines: [line] });
    expect(result.success).toBe(false);
    expect(quoteSchema.safeParse({ companyId: uuid, lines: [line] }).success).toBe(true);
  });

  it("allows a draft without lines and rejects a non-uuid requestId", () => {
    expect(quoteSchema.safeParse({ contactId: uuid, lines: [] }).success).toBe(true);
    expect(quoteSchema.safeParse({ contactId: uuid, requestId: "nope", lines: [] }).success).toBe(false);
  });

  it("limits quantity to 3 decimals", () => {
    expect(quoteSchema.safeParse({ contactId: uuid, lines: [{ ...line, quantity: "1,2345" }] }).success).toBe(false);
  });

  it("accepts an optional requestId", () => {
    const parsed = quoteSchema.safeParse({ contactId: uuid, requestId: uuid, lines: [line] });
    expect(parsed.success && parsed.data.lines[0]!.quantity).toBe("1.5");
  });
});

describe("productSchema", () => {
  it("treats an empty cost as null", () => {
    const parsed = productSchema.safeParse({ name: "Cable", salePrice: "9,99", costPrice: "", taxRate: "21" });
    expect(parsed.success && parsed.data.costPrice).toBeNull();
  });
});

describe("companySettingsSchema", () => {
  const base = {
    tradeName: "Tecnovia",
    quoteValidityDays: "30",
    invoiceDueDays: "30",
    defaultTaxRate: "21",
    quotePrefix: "Q",
    orderPrefix: "SO",
    invoicePrefix: "INV",
  };

  it("validates prefixes and ranges", () => {
    expect(companySettingsSchema.safeParse(base).success).toBe(true);
    expect(companySettingsSchema.safeParse({ ...base, quotePrefix: "q-1" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...base, invoiceDueDays: "366" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...base, defaultTaxRate: "101" }).success).toBe(false);
  });

  it("rejects lowercase prefixes and accepts a single letter", () => {
    expect(companySettingsSchema.safeParse({ ...base, quotePrefix: "q-" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...base, quotePrefix: "Q" }).success).toBe(true);
  });

  it.each(["-1", "0"])("rejects quote validity %s days", (days) => {
    expect(companySettingsSchema.safeParse({ ...base, quoteValidityDays: days }).success).toBe(false);
  });

  it("requires a trade name", () => {
    expect(companySettingsSchema.safeParse({ ...base, tradeName: " " }).success).toBe(false);
  });
});

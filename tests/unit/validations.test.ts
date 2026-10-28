import { describe, expect, it } from "vitest";
import { LOGO_SIZE_MESSAGE, LOGO_TYPE_MESSAGE, MAX_LOGO_BYTES, validateLogoFile } from "@/lib/sales/logo";
import {
  companySettingsSchema,
  invoiceFromOrderSchema,
  paymentSchema,
  productSchema,
  quoteSchema,
  reasonSchema,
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

describe("invoiceFromOrderSchema", () => {
  const lineId = "7d1c0f3a-2b4e-4c6d-8e9f-0a1b2c3d4e5f";
  const base = { orderId: uuid, requestId: uuid, issueDate: "2026-10-28", dueDate: "2026-11-27" };

  it("drops zero quantities and normalises the rest", () => {
    const parsed = invoiceFromOrderSchema.safeParse({
      ...base,
      lines: [{ orderLineId: lineId, quantity: "0" }, { orderLineId: uuid, quantity: "1,5" }],
    });
    expect(parsed.success && parsed.data.lines).toEqual([{ orderLineId: uuid, quantity: "1.5" }]);
  });

  it("rejects an invoice where every quantity is zero, on the lines field", () => {
    const parsed = invoiceFromOrderSchema.safeParse({ ...base, lines: [{ orderLineId: lineId, quantity: "0,000" }] });
    expect(parsed.success).toBe(false);
    expect(!parsed.success && parsed.error.issues[0]!.path).toEqual(["lines"]);
  });

  it.each(["-1", "1,2345", "abc"])("rejects quantity %s on its own line", (quantity) => {
    const parsed = invoiceFromOrderSchema.safeParse({
      ...base,
      lines: [{ orderLineId: lineId, quantity: "1" }, { orderLineId: uuid, quantity }],
    });
    expect(!parsed.success && parsed.error.issues[0]!.path).toEqual(["lines", 1, "quantity"]);
  });

  it("requires both dates and a due date not before the issue date", () => {
    const lines = [{ orderLineId: lineId, quantity: "1" }];
    expect(invoiceFromOrderSchema.safeParse({ ...base, lines, issueDate: "" }).success).toBe(false);
    const early = invoiceFromOrderSchema.safeParse({ ...base, lines, dueDate: "2026-10-27" });
    expect(!early.success && early.error.issues[0]!.path).toEqual(["dueDate"]);
    expect(invoiceFromOrderSchema.safeParse({ ...base, lines, dueDate: base.issueDate }).success).toBe(true);
  });

  it("rejects a non-uuid requestId", () => {
    expect(invoiceFromOrderSchema.safeParse({ ...base, requestId: "nope", lines: [{ orderLineId: lineId, quantity: "1" }] }).success).toBe(false);
  });
});

describe("reasonSchema", () => {
  it("requires a trimmed, non-empty reason", () => {
    expect(reasonSchema.safeParse("   ").success).toBe(false);
    expect(reasonSchema.safeParse("x".repeat(501)).success).toBe(false);
    const parsed = reasonSchema.safeParse("  Duplicada ");
    expect(parsed.success && parsed.data).toBe("Duplicada");
  });
});

describe("validateLogoFile", () => {
  it("accepts PNG and JPG up to 1 MB only", () => {
    expect(validateLogoFile({ type: "image/png", size: MAX_LOGO_BYTES })).toBeNull();
    expect(validateLogoFile({ type: "image/jpeg", size: 1000 })).toBeNull();
    // The PDFs cannot embed WebP.
    expect(validateLogoFile({ type: "image/webp", size: 1000 })).toBe(LOGO_TYPE_MESSAGE);
    expect(LOGO_TYPE_MESSAGE).toBe("El logo debe ser una imagen PNG o JPG.");
    expect(validateLogoFile({ type: "image/png", size: MAX_LOGO_BYTES + 1 })).toBe(LOGO_SIZE_MESSAGE);
  });
});

import { describe, expect, it } from "vitest";
import { customerId, toQuoteFormInput, type QuoteFormState } from "@/components/sales/quote-form-input";

const OPPORTUNITY = "22222222-2222-4222-8222-222222222222";
const QUOTE = "33333333-3333-4333-8333-333333333333";

const base: QuoteFormState = {
  requestId: "44444444-4444-4444-8444-444444444444",
  customer: { value: "contact:55555555-5555-4555-8555-555555555555", label: "Ana López", kind: "contact" },
  company: { value: "66666666-6666-4666-8666-666666666666", label: "Acme" },
  opportunityId: "",
  isAdmin: false,
  fields: { salespersonId: "77777777-7777-4777-8777-777777777777", quoteDate: "2026-10-28", validUntil: "2026-11-27", notes: "", terms: "" },
  lines: [
    { key: "a", productId: "", productLabel: "", description: "Instalación", quantity: "2", unitPrice: "40,5", discountPercent: " ", taxRate: "21" },
  ],
};

describe("toQuoteFormInput", () => {
  it("keeps an opportunity link the user cannot read when editing", () => {
    const input = toQuoteFormInput({ ...base, quoteId: QUOTE, opportunityId: OPPORTUNITY });
    expect(input.opportunityId).toBe(OPPORTUNITY);
    expect(input.id).toBe(QUOTE);
    // Edits never carry the creation idempotency key.
    expect(input.requestId).toBeUndefined();
  });

  it("sends the idempotency key for new quotes and splits the customer value", () => {
    const input = toQuoteFormInput(base);
    expect(input).toMatchObject({ id: "", requestId: base.requestId, contactId: "55555555-5555-4555-8555-555555555555", companyId: "66666666-6666-4666-8666-666666666666" });
    expect(input.lines).toEqual([
      { productId: "", description: "Instalación", quantity: "2", unitPrice: "40,5", discountPercent: "0", taxRate: "21" },
    ]);
  });

  it("only lets admins choose the salesperson", () => {
    expect(toQuoteFormInput(base).salespersonId).toBe("");
    expect(toQuoteFormInput({ ...base, isAdmin: true }).salespersonId).toBe(base.fields.salespersonId);
  });

  it("parses company customers", () => {
    expect(customerId("company:abc", "company")).toBe("abc");
    expect(customerId("company:abc", "contact")).toBe("");
    expect(customerId(undefined, "contact")).toBe("");
  });
});

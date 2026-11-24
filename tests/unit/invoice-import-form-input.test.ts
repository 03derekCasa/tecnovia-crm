import { describe, expect, it } from "vitest";
import { toImportFormInput, toImportFormValues } from "@/components/sales/invoice-import-form-input";
import type { InvoiceExtraction } from "@/lib/ai/invoice-extraction";
import type { InvoiceImportReview } from "@/lib/services/sales/invoice-imports";

const IMPORT = "0b0e7a3c-5c1f-4a53-9a6e-8c1f3d2b4a10";
const USER = "77777777-7777-4777-8777-777777777777";
const COMPANY = "66666666-6666-4666-8666-666666666666";
const TODAY = "2026-11-23";

const extraction = (overrides: Partial<InvoiceExtraction> = {}): InvoiceExtraction => ({
  number: "F-2026-17",
  issueDate: "2026-11-02",
  dueDate: null,
  currency: "EUR",
  customer: { name: "Acme SL", taxId: "B-12.345.678", address: "Calle 1", email: "a@acme.test", phone: "600" },
  lines: [
    { description: "Instalación", quantity: 2, unitPrice: 40.5, discountPercent: null, taxRate: 21 },
    { description: "Descuento", quantity: 1, unitPrice: -10, discountPercent: 0, taxRate: 21 },
  ],
  printedTotals: { subtotal: null, taxTotal: null, total: null },
  withholding: { rate: null, amount: null },
  notes: null,
  ...overrides,
});

const review = (ex: InvoiceExtraction, companies: InvoiceImportReview["customerMatches"]["companies"] = []): InvoiceImportReview => ({
  import: { id: IMPORT } as InvoiceImportReview["import"],
  extraction: ex,
  pdfUrl: "",
  companyCurrency: "EUR",
  defaultDueDays: 30,
  defaultTaxRate: 21,
  customerMatches: { companies, contacts: [] },
});

describe("toImportFormValues", () => {
  it("preselects the single tax-id company match", () => {
    const values = toImportFormValues(review(extraction(), [{ id: COMPANY, name: "Acme", tax_id: "B12345678" }]), USER, TODAY);
    expect(values.customer).toEqual({ value: `company:${COMPANY}`, label: "Acme", kind: "company", meta: "B12345678" });
    // The PDF's own customer data stays as the invoice snapshot.
    expect(values.customerName).toBe("Acme SL");

    // Two tax-id matches, or a name-only candidate, leave the choice to the user.
    const twice = [
      { id: COMPANY, name: "Acme", tax_id: "B12345678" },
      { id: USER, name: "Acme 2", tax_id: "b12345678" },
    ];
    expect(toImportFormValues(review(extraction(), twice), USER, TODAY).customer).toBeNull();
    expect(toImportFormValues(review(extraction(), [{ id: COMPANY, name: "Acme", tax_id: null }]), USER, TODAY).customer).toBeNull();
  });

  it("due date defaults to issue date plus company due days", () => {
    expect(toImportFormValues(review(extraction()), USER, TODAY).dueDate).toBe("2026-12-02");
    expect(toImportFormValues(review(extraction({ dueDate: "2026-11-30" })), USER, TODAY).dueDate).toBe("2026-11-30");
  });

  it("issue date defaults to today", () => {
    const values = toImportFormValues(review(extraction({ issueDate: null })), USER, TODAY);
    expect(values.issueDate).toBe(TODAY);
    expect(values.dueDate).toBe("2026-12-23");
    // A payment, when ticked, defaults to the issue date.
    expect(values.paymentDate).toBe(TODAY);
  });

  it("keeps extracted lines in order", () => {
    const values = toImportFormValues(review(extraction()), USER, TODAY);
    expect(values.lines.map(({ description, quantity, unitPrice, discountPercent, taxRate }) => ({ description, quantity, unitPrice, discountPercent, taxRate }))).toEqual([
      { description: "Instalación", quantity: "2", unitPrice: "40,5", discountPercent: "", taxRate: "21" },
      // Negative amounts are kept: the schema flags them on submit.
      { description: "Descuento", quantity: "1", unitPrice: "-10", discountPercent: "0", taxRate: "21" },
    ]);
    expect(new Set(values.lines.map((l) => l.key)).size).toBe(2);
  });
});

describe("toImportFormInput", () => {
  it("splits the customer and only lets admins choose the salesperson", () => {
    const values = toImportFormValues(review(extraction(), [{ id: COMPANY, name: "Acme", tax_id: "B12345678" }]), USER, TODAY);
    const input = toImportFormInput(values, false);
    expect(input).toMatchObject({ importId: IMPORT, number: "F-2026-17", companyId: COMPANY, contactId: "", salespersonId: "" });
    expect(input.lines).toEqual([
      { description: "Instalación", quantity: "2", unitPrice: "40,5", discountPercent: "0", taxRate: "21" },
      { description: "Descuento", quantity: "1", unitPrice: "-10", discountPercent: "0", taxRate: "21" },
    ]);
    expect(toImportFormInput(values, true).salespersonId).toBe(USER);
  });

  it("drops the payment fields unless the invoice is already paid", () => {
    const values = toImportFormValues(review(extraction()), USER, TODAY);
    expect(toImportFormInput(values, false)).toMatchObject({ alreadyPaid: false, paymentDate: "", paymentMethod: "" });
    expect(toImportFormInput({ ...values, alreadyPaid: true }, false)).toMatchObject({ alreadyPaid: true, paymentDate: "2026-11-02", paymentMethod: "TRANSFER" });
  });
});

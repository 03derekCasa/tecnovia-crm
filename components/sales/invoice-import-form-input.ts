import { toEditorLine, toQuoteLines, type EditorLine } from "@/components/sales/line-editor-state";
import { customerId } from "@/components/sales/quote-form-input";
import { normaliseTaxId } from "@/lib/sales/invoice-import";
import { addDaysToDate } from "@/lib/sales/status";
import type { PaymentMethod } from "@/lib/sales/types";
import type { InvoiceImportReview } from "@/lib/services/sales/invoice-imports";
import type { SearchResult } from "@/lib/services/sales/search";
import type { InvoiceImportFormInput } from "@/lib/validations/sales";

/** Initial state of the import review form; lines are editor lines so the line editor can edit them. */
export type ImportFormValues = {
  importId: string;
  number: string;
  issueDate: string;
  dueDate: string;
  /** CRM customer to link ("contact:<id>" / "company:<id>"); null keeps only the PDF's data. */
  customer: SearchResult | null;
  salespersonId: string;
  customerName: string;
  customerTaxId: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress: string;
  notes: string;
  lines: EditorLine[];
  alreadyPaid: boolean;
  paymentDate: string;
  paymentMethod: PaymentMethod;
};

/**
 * Prefills the review form from the stored extraction. The customer is preselected only when exactly one company has
 * the extracted tax id; the PDF's customer data is kept as the invoice snapshot either way.
 */
export function toImportFormValues(review: InvoiceImportReview, userId: string, today: string): ImportFormValues {
  const { extraction } = review;
  const taxId = normaliseTaxId(extraction.customer.taxId);
  const byTaxId = taxId ? review.customerMatches.companies.filter((c) => normaliseTaxId(c.tax_id) === taxId) : [];
  const match = byTaxId.length === 1 ? byTaxId[0]! : null;
  const issueDate = extraction.issueDate ?? today;

  return {
    importId: review.import.id,
    number: extraction.number ?? "",
    issueDate,
    dueDate: extraction.dueDate ?? addDaysToDate(issueDate, review.defaultDueDays),
    customer: match && { value: `company:${match.id}`, label: match.name, kind: "company", meta: match.tax_id ?? undefined },
    salespersonId: userId,
    customerName: extraction.customer.name ?? "",
    customerTaxId: extraction.customer.taxId ?? "",
    customerEmail: extraction.customer.email ?? "",
    customerPhone: extraction.customer.phone ?? "",
    customerAddress: extraction.customer.address ?? "",
    notes: extraction.notes ?? "",
    // Negative amounts are kept as read: the schema flags them so the user fixes them.
    lines: extraction.lines.map((l, index) =>
      toEditorLine({
        id: `line-${index}`,
        product_id: null,
        description: l.description ?? "",
        quantity: l.quantity,
        unit_price: l.unitPrice,
        discount_percent: l.discountPercent,
        tax_rate: l.taxRate,
      }),
    ),
    alreadyPaid: false,
    paymentDate: issueDate,
    paymentMethod: "TRANSFER",
  };
}

/** Form state -> confirm action payload (the server parses and validates it). */
export function toImportFormInput(values: ImportFormValues, isAdmin: boolean): InvoiceImportFormInput {
  return {
    importId: values.importId,
    number: values.number,
    issueDate: values.issueDate,
    dueDate: values.dueDate,
    contactId: customerId(values.customer?.value, "contact"),
    companyId: customerId(values.customer?.value, "company"),
    // Non-admins send nothing: the database assigns the importing user.
    salespersonId: isAdmin ? values.salespersonId : "",
    customerName: values.customerName,
    customerTaxId: values.customerTaxId,
    customerEmail: values.customerEmail,
    customerPhone: values.customerPhone,
    customerAddress: values.customerAddress,
    notes: values.notes,
    // Imported lines are never linked to catalog products.
    lines: toQuoteLines(values.lines).map(({ productId: _productId, ...line }) => line),
    alreadyPaid: values.alreadyPaid,
    paymentDate: values.alreadyPaid ? values.paymentDate : "",
    paymentMethod: values.alreadyPaid ? values.paymentMethod : "",
  };
}

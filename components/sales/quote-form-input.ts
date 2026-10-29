import { toQuoteLines, type EditorLine } from "@/components/sales/line-editor-state";
import type { SearchResult } from "@/lib/services/sales/search";
import type { QuoteFormInput } from "@/lib/validations/sales";

/** "contact:<id>" / "company:<id>" customer search values -> the id for that kind, or "". */
export function customerId(value: string | undefined, kind: "contact" | "company"): string {
  return value?.startsWith(`${kind}:`) ? value.slice(kind.length + 1) : "";
}

export type QuoteFormState = {
  quoteId?: string;
  requestId: string;
  customer: SearchResult | null;
  company: SearchResult | null;
  /**
   * Raw opportunity link of the quote (or the preload). Sent even when the user cannot read the
   * opportunity: save_quote lets a seller keep the existing link, and dropping it would unlink it.
   */
  opportunityId: string;
  isAdmin: boolean;
  fields: { salespersonId: string; quoteDate: string; validUntil: string; notes: string; terms: string };
  lines: EditorLine[];
};

export function toQuoteFormInput(s: QuoteFormState): QuoteFormInput {
  return {
    id: s.quoteId ?? "",
    // Idempotency key only for creation; edits are identified by id.
    requestId: s.quoteId ? undefined : s.requestId,
    contactId: customerId(s.customer?.value, "contact"),
    companyId: s.company?.value ?? "",
    opportunityId: s.opportunityId,
    // Non-admins send nothing: the database keeps the current salesperson (or themselves).
    salespersonId: s.isAdmin ? s.fields.salespersonId : "",
    quoteDate: s.fields.quoteDate,
    validUntil: s.fields.validUntil,
    notes: s.fields.notes,
    terms: s.fields.terms,
    lines: toQuoteLines(s.lines),
  };
}

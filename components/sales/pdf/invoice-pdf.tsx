import { renderSalesPdf, type PdfLogo } from "@/components/sales/pdf/pdf-parts";
import { INVOICE_STATUS_LABELS, effectiveInvoiceStatus, formatDocumentDate } from "@/lib/sales/status";
import type { CompanySettings } from "@/lib/sales/types";
import type { InvoiceDetail } from "@/lib/services/sales/invoices";

export function renderInvoicePdf({ invoice, settings, logo }: { invoice: InvoiceDetail; settings: CompanySettings; logo: PdfLogo }): Promise<Buffer> {
  const cancelled = invoice.status === "CANCELLED";
  return renderSalesPdf({
    title: "Factura",
    number: invoice.number,
    dates: [
      { label: "Fecha de emisión", value: formatDocumentDate(invoice.issue_date) },
      { label: "Vencimiento", value: formatDocumentDate(invoice.due_date) },
    ],
    customer: invoice,
    salesperson: invoice.salesperson?.name ?? null,
    lines: invoice.lines,
    currency: invoice.currency,
    // Same rule as the invoice record: a cancelled invoice has nothing pending.
    payment: {
      paid: invoice.amount_paid,
      due: cancelled ? 0 : invoice.amount_due,
      status: INVOICE_STATUS_LABELS[effectiveInvoiceStatus(invoice)],
    },
    notes: invoice.notes,
    terms: null,
    settings,
    logo,
  });
}

import { renderSalesPdf, type PdfLogo } from "@/components/sales/pdf/pdf-parts";
import { formatDocumentDate } from "@/lib/sales/status";
import type { CompanySettings } from "@/lib/sales/types";
import type { QuoteDetail } from "@/lib/services/sales/quotes";

export function renderQuotePdf({ quote, settings, logo }: { quote: QuoteDetail; settings: CompanySettings; logo: PdfLogo }): Promise<Buffer> {
  return renderSalesPdf({
    title: "Presupuesto",
    number: quote.number,
    dates: [
      { label: "Fecha", value: formatDocumentDate(quote.quote_date) },
      { label: "Válido hasta", value: formatDocumentDate(quote.valid_until) },
    ],
    customer: quote,
    salesperson: quote.salesperson?.name ?? null,
    lines: quote.lines,
    currency: quote.currency,
    notes: quote.notes,
    terms: quote.terms,
    settings,
    logo,
  });
}

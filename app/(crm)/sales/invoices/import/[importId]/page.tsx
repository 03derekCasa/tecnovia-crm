import { notFound, redirect } from "next/navigation";
import { AlertTriangle, Download } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { InvoiceImportForm } from "@/components/sales/invoice-import-form";
import { toImportFormValues } from "@/components/sales/invoice-import-form-input";
import { readAiConfig } from "@/lib/ai/config";
import { reviewIssues } from "@/lib/ai/invoice-extraction";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { toInputDecimal } from "@/lib/sales/money";
import { madridToday } from "@/lib/sales/status";
import { extractionFailureMessage, getInvoiceImport } from "@/lib/services/sales/invoice-imports";
import { getCompanySettings } from "@/lib/services/sales/settings";

// Only reads the stored extraction: the model runs from the list page's action, so no maxDuration here.

export default async function InvoiceImportPage(props: { params: Promise<{ importId: string }> }) {
  const { importId } = await props.params;
  const { profile, permissions } = await requireSalesPermission("canManageInvoices");
  // The import actions refuse while the AI is off, so the review would be a dead end.
  if (!readAiConfig().ok) redirect("/sales/invoices");
  const [review, settings] = await Promise.all([getInvoiceImport(importId), getCompanySettings()]);
  if (!review) notFound();
  if (review.import.status === "CONFIRMED" && review.import.invoice_id) redirect(`/sales/invoices/${review.import.invoice_id}`);
  if (review.import.status !== "PENDING") redirect("/sales/invoices");

  const { extraction } = review;
  const { blocking } = reviewIssues(extraction, review.companyCurrency);
  const me = { value: profile.id, label: [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.email };

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Facturas", href: "/sales/invoices" }, { label: "Revisar factura importada" }]} />
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-ink">Revisar factura importada</h2>
        <p className="mt-1 text-xs text-secondary">{review.import.original_name}</p>
      </header>

      {blocking.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-clay-100 bg-clay-50 px-4 py-3 text-xs font-semibold text-clay-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <ul className="space-y-1">{blocking.map((message) => <li key={message}>{message}</li>)}</ul>
        </div>
      )}
      {review.import.error && (
        <p role="status" className="crm-status-amber flex items-start gap-2 rounded-2xl px-4 py-3 text-xs font-semibold">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {extractionFailureMessage(review.import.error)}
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <InvoiceImportForm
          initial={toImportFormValues(review, profile.id, madridToday())}
          isAdmin={permissions.isAdmin}
          salesperson={me}
          currency={review.companyCurrency}
          defaultTaxRate={toInputDecimal(settings.default_tax_rate)}
          printedTotals={extraction.printedTotals}
          customerMatches={review.customerMatches}
          guessed={{ issueDate: extraction.issueDate === null, dueDate: extraction.dueDate === null }}
          blocked={blocking.length > 0}
        />
        <section className="crm-card space-y-3 rounded-2xl p-5 lg:sticky lg:top-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="crm-form-title">PDF original</h3>
            {review.pdfUrl && (
              <a
                href={review.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-white px-3 text-xs font-semibold text-secondary transition-all hover:bg-card hover:text-ink"
              >
                <Download size={14} aria-hidden="true" /> Descargar
              </a>
            )}
          </div>
          {review.pdfUrl ? (
            <iframe src={review.pdfUrl} title="PDF original de la factura" className="h-[75vh] w-full rounded-xl border border-line-soft bg-card" />
          ) : (
            <p className="crm-help">No se pudo cargar el PDF. Recarga la página para intentarlo de nuevo.</p>
          )}
        </section>
      </div>
    </div>
  );
}

import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { DocumentChain, type DocumentChainItem } from "@/components/sales/document-chain";
import { LineEditor } from "@/components/sales/line-editor";
import { toEditorLine } from "@/components/sales/line-editor-state";
import { QuoteActions } from "@/components/sales/quote-actions";
import { QuoteForm, type QuoteFormInitial } from "@/components/sales/quote-form";
import { StatusBadge } from "@/components/ui/badge";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { singleParam } from "@/lib/sales/params";
import { formatMoney, toInputDecimal } from "@/lib/sales/money";
import { QUOTE_STATUS_LABELS, effectiveQuoteStatus, formatDocumentDate } from "@/lib/sales/status";
import { getQuote, type QuoteDetail } from "@/lib/services/sales/quotes";
import { getCompanySettings } from "@/lib/services/sales/settings";

function formInitial(quote: QuoteDetail): QuoteFormInitial {
  const { contact, company } = quote;
  return {
    customer: contact
      ? { value: `contact:${contact.id}`, label: contact.name, meta: contact.email ?? undefined, kind: "contact" }
      : company
        ? { value: `company:${company.id}`, label: company.name, kind: "company" }
        : null,
    company: company ? { value: company.id, label: company.name } : null,
    salesperson: quote.salesperson ? { value: quote.salesperson.id, label: quote.salesperson.name } : null,
    opportunity: quote.opportunity,
    quoteDate: quote.quote_date,
    validUntil: quote.valid_until,
    notes: quote.notes ?? "",
    terms: quote.terms ?? "",
    lines: quote.lines.map(toEditorLine),
  };
}

export default async function QuotePage({ params, searchParams }: { params: { id: string }; searchParams: { edit?: string | string[] } }) {
  const { permissions } = await requireSalesPermission();
  const [quote, settings] = await Promise.all([getQuote(params.id), getCompanySettings()]);
  if (!quote) notFound();

  const status = effectiveQuoteStatus(quote);
  const editing = quote.status === "DRAFT" && singleParam(searchParams.edit) === "1";
  const { opportunity, order } = quote;

  // Request and opportunity levels only appear when the user can read the opportunity (admins).
  const chain: DocumentChainItem[] = [
    ...(opportunity
      ? [
          {
            label: "Solicitud",
            number: opportunity.request_id ? opportunity.request_subject ?? "Solicitud" : undefined,
            href: opportunity.request_id ? `/requests/${opportunity.request_id}` : undefined,
          },
          { label: "Oportunidad", number: opportunity.title, href: "/opportunities" },
        ]
      : []),
    { label: "Presupuesto", number: quote.number, status, statusLabel: QUOTE_STATUS_LABELS[status] },
    { label: "Pedido", number: order?.number, href: order ? `/sales/orders/${order.id}` : undefined },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Breadcrumbs items={[{ label: "Presupuestos", href: "/sales/quotes" }, { label: quote.number }]} />
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Presupuesto</p>
          <h2 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-[-.04em] text-[#111116]">
            {quote.number} <StatusBadge status={status} label={QUOTE_STATUS_LABELS[status]} />
          </h2>
          <p className="mt-1 text-xs text-[#55545F]">
            {quote.customer_name || "—"} · {formatDocumentDate(quote.quote_date)} · Válido hasta {formatDocumentDate(quote.valid_until)}
            {quote.salesperson && <> · {quote.salesperson.name}</>}
          </p>
        </div>
        <p className="text-2xl font-bold tabular-nums tracking-[-.03em] text-[#111116]">{formatMoney(quote.total, quote.currency)}</p>
      </header>

      <DocumentChain items={chain} />

      {editing ? (
        <QuoteForm
          quoteId={quote.id}
          initial={formInitial(quote)}
          isAdmin={permissions.isAdmin}
          salespersonName={quote.salesperson?.name ?? "—"}
          currency={quote.currency}
          defaultTaxRate={toInputDecimal(settings.default_tax_rate)}
          cancelHref={`/sales/quotes/${quote.id}`}
        />
      ) : (
        <>
          <QuoteActions quoteId={quote.id} status={status} order={order} />
          <section className="crm-card rounded-2xl p-5 sm:p-7">
            <h3 className="crm-form-title">Líneas</h3>
            <div className="mt-4">
              <LineEditor lines={quote.lines.map(toEditorLine)} currency={quote.currency} readOnly />
            </div>
          </section>
          {(quote.notes || quote.terms || quote.cancel_reason) && (
            <section className="crm-card grid grid-cols-1 gap-5 rounded-2xl p-5 sm:p-7 md:grid-cols-2">
              {quote.notes && (
                <div>
                  <h3 className="crm-form-title">Notas</h3>
                  <p className="mt-2 whitespace-pre-line text-xs text-[#55545F]">{quote.notes}</p>
                </div>
              )}
              {quote.terms && (
                <div>
                  <h3 className="crm-form-title">Condiciones</h3>
                  <p className="mt-2 whitespace-pre-line text-xs text-[#55545F]">{quote.terms}</p>
                </div>
              )}
              {quote.cancel_reason && (
                <div>
                  <h3 className="crm-form-title">Motivo de cancelación</h3>
                  <p className="mt-2 whitespace-pre-line text-xs text-[#55545F]">{quote.cancel_reason}</p>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

import { notFound } from "next/navigation";
import { Banknote, CheckCircle2, Clock3, Receipt } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { DocumentChain } from "@/components/sales/document-chain";
import { DocumentTotals } from "@/components/sales/document-totals";
import { InvoiceActions, VoidPaymentButton } from "@/components/sales/invoice-actions";
import { PaymentForm } from "@/components/sales/payment-form";
import { StatusBadge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/card";
import { opportunityLevels, orderLevel, quoteLevel, type ChainLevel } from "@/lib/sales/chain";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { computeTotals, formatMoney, formatQuantity } from "@/lib/sales/money";
import { INVOICE_STATUS_LABELS, PAYMENT_METHOD_LABELS, effectiveInvoiceStatus, formatDocumentDate, madridToday } from "@/lib/sales/status";
import { getImportPdfUrl } from "@/lib/services/sales/invoice-imports";
import { getInvoice } from "@/lib/services/sales/invoices";

export default async function InvoicePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { permissions } = await requireSalesPermission("canManageInvoices");
  const invoice = await getInvoice(params.id);
  if (!invoice) notFound();

  const today = madridToday();
  const status = effectiveInvoiceStatus(invoice, today);
  const statusLabel = INVOICE_STATUS_LABELS[status];
  const cancelled = invoice.status === "CANCELLED";
  const { currency } = invoice;
  const hasActivePayments = invoice.payments.some((p) => !p.voided_at);
  const totals = computeTotals(
    invoice.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unit_price, discountPercent: l.discount_percent, taxRate: l.tax_rate })),
  );

  // Imported invoices come from a PDF, not from an order: no chain, and their original file instead.
  const imported = invoice.source === "IMPORT";
  const chain: ChainLevel[] | null = imported
    ? null
    : [
        ...opportunityLevels(invoice.order?.opportunity_id ?? null, invoice.opportunity),
        quoteLevel(invoice.quote),
        orderLevel(invoice.order),
        { label: "Factura", state: "linked", documents: [{ number: invoice.number, status, statusLabel }] },
      ];
  const originalPdfUrl = imported && invoice.import_id ? await getImportPdfUrl(invoice.import_id) : null;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Breadcrumbs items={[{ label: "Facturas", href: "/sales/invoices" }, { label: invoice.number }]} />
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Factura</p>
          <h2 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-[-.04em] text-ink">
            {invoice.number} <StatusBadge status={status} label={statusLabel} />
            {imported && <StatusBadge status="IMPORTED" />}
          </h2>
          <p className="mt-1 text-xs text-secondary">
            {invoice.customer_name || "—"}
            {invoice.customer_tax_id && <> · {invoice.customer_tax_id}</>}
            {" · "}Emitida el {formatDocumentDate(invoice.issue_date)} · Vence el {formatDocumentDate(invoice.due_date)}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Total" value={formatMoney(invoice.total, currency)} icon={<Receipt size={16} />} />
        <StatCard label="Pagado" value={formatMoney(invoice.amount_paid, currency)} icon={<CheckCircle2 size={16} />} accent="green" />
        <StatCard
          label="Pendiente"
          value={formatMoney(cancelled ? 0 : invoice.amount_due, currency)}
          hint={cancelled ? "Factura cancelada" : status === "OVERDUE" ? `Vencida el ${formatDocumentDate(invoice.due_date)}` : undefined}
          icon={<Clock3 size={16} />}
          accent={!cancelled && invoice.amount_due > 0 ? "amber" : "neutral"}
        />
      </div>

      {chain && <DocumentChain items={chain} />}

      <InvoiceActions
        invoiceId={invoice.id}
        number={invoice.number}
        isAdmin={permissions.isAdmin}
        cancelled={cancelled}
        hasActivePayments={hasActivePayments}
        imported={imported}
        originalPdfUrl={originalPdfUrl}
      />

      <section className="crm-card rounded-2xl p-5 sm:p-7">
        <h3 className="crm-form-title">Pagos</h3>
        {invoice.payments.length === 0 ? (
          <p className="mt-2 text-xs text-muted">Todavía no hay pagos registrados.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <thead className="bg-card text-[9px] font-bold uppercase tracking-[.1em] text-muted">
                <tr>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-3 py-3">Método</th>
                  <th className="px-3 py-3">Referencia</th>
                  <th className="px-3 py-3 text-right">Importe</th>
                  <th className="px-4 py-3"><span className="sr-only">Estado y acciones</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {invoice.payments.map((payment) => {
                  const voided = Boolean(payment.voided_at);
                  const amount = formatMoney(payment.amount, currency);
                  return (
                    <tr key={payment.id} className="align-top">
                      <td className={`px-4 py-3 text-xs tabular-nums ${voided ? "text-muted line-through" : "text-secondary"}`}>{formatDocumentDate(payment.payment_date)}</td>
                      <td className={`px-3 py-3 text-xs ${voided ? "text-muted line-through" : "text-secondary"}`}>{PAYMENT_METHOD_LABELS[payment.payment_method]}</td>
                      <td className={`px-3 py-3 text-xs ${voided ? "text-muted line-through" : "text-secondary"}`}>
                        {payment.reference || "—"}
                        {payment.notes && <span className="mt-0.5 block whitespace-pre-line text-[10px] text-muted">{payment.notes}</span>}
                      </td>
                      <td className={`px-3 py-3 text-right text-xs font-bold tabular-nums ${voided ? "text-muted line-through" : "text-ink"}`}>{amount}</td>
                      <td className="px-4 py-3 text-right">
                        {voided ? (
                          <div className="flex flex-col items-end gap-1">
                            <StatusBadge status="CANCELLED" label="Anulado" />
                            {payment.void_reason && <span className="text-[10px] text-secondary">{payment.void_reason}</span>}
                          </div>
                        ) : (
                          permissions.isAdmin && <VoidPaymentButton invoiceId={invoice.id} paymentId={payment.id} label={amount} />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {(invoice.status === "PAID" || cancelled) && (
          <p role="status" className="mt-5 flex items-center gap-2 rounded-xl bg-card px-3 py-2 text-xs font-semibold text-secondary">
            <Banknote size={14} aria-hidden="true" />
            {cancelled ? "La factura está cancelada: no admite pagos." : "La factura está pagada por completo: no queda importe pendiente."}
          </p>
        )}
      </section>

      {invoice.status !== "PAID" && !cancelled && (
        // A new key after each payment or void remounts the form: fresh requestId and pending amount.
        <PaymentForm key={`${invoice.payments.length}-${invoice.amount_due}`} invoiceId={invoice.id} amountDue={invoice.amount_due} currency={currency} today={today} />
      )}

      <section className="crm-card rounded-2xl p-5 sm:p-7">
        <h3 className="crm-form-title">Líneas</h3>
        <div className="mt-4 space-y-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <thead className="bg-card text-[9px] font-bold uppercase tracking-[.1em] text-muted">
                <tr>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-3 py-3 text-right">Cantidad</th>
                  <th className="px-3 py-3 text-right">Precio</th>
                  <th className="px-3 py-3 text-right">Dto.</th>
                  <th className="px-3 py-3 text-right">IVA</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {invoice.lines.map((line) => (
                  <tr key={line.id}>
                    <td className="px-4 py-3 text-xs text-ink">{line.description}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.quantity)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatMoney(line.unit_price, currency)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.discount_percent)} %</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.tax_rate)} %</td>
                    <td className="px-4 py-3 text-right text-xs font-bold tabular-nums text-ink">{formatMoney(line.line_total, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DocumentTotals totals={totals} currency={currency} />
        </div>
      </section>

      {(invoice.notes || invoice.cancel_reason) && (
        <section className="crm-card grid grid-cols-1 gap-5 rounded-2xl p-5 sm:p-7 md:grid-cols-2">
          {invoice.notes && (
            <div>
              <h3 className="crm-form-title">Notas</h3>
              <p className="mt-2 whitespace-pre-line text-xs text-secondary">{invoice.notes}</p>
            </div>
          )}
          {invoice.cancel_reason && (
            <div>
              <h3 className="crm-form-title">Motivo de cancelación</h3>
              <p className="mt-2 whitespace-pre-line text-xs text-secondary">{invoice.cancel_reason}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

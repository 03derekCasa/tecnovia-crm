import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { DocumentChain } from "@/components/sales/document-chain";
import { DocumentTotals } from "@/components/sales/document-totals";
import { OrderActions } from "@/components/sales/order-actions";
import { StatusBadge } from "@/components/ui/badge";
import { invoicesLevel, opportunityLevels, quoteLevel, type ChainLevel } from "@/lib/sales/chain";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { singleParam } from "@/lib/sales/params";
import { computeTotals, formatMoney, formatQuantity, invoicedPercentByValue } from "@/lib/sales/money";
import { ORDER_STATUS_LABELS, formatDocumentDate, madridToday } from "@/lib/sales/status";
import { getOrder } from "@/lib/services/sales/orders";

export default async function OrderPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string | string[] }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const { permissions } = await requireSalesPermission();
  const order = await getOrder(params.id);
  if (!order) notFound();

  const { status, quote } = order;
  const statusLabel = ORDER_STATUS_LABELS[status];
  const hasRemaining = order.lines.some((l) => l.remaining > 0);
  const total = Number(order.total);
  // Invoice amounts are only readable by invoice managers; everyone else sees the invoiced share of the order value.
  const progress =
    total <= 0
      ? hasRemaining ? 0 : 100
      : order.invoiced_amount === null
        ? invoicedPercentByValue(order.lines, total)
        : Math.min(100, Math.round((Number(order.invoiced_amount) / total) * 100));
  const totals = computeTotals(
    order.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unit_price, discountPercent: l.discount_percent, taxRate: l.tax_rate })),
  );
  // Set by /sales/orders/[id]/invoice when there was nothing left to invoice.
  const fullyInvoicedNotice = singleParam(searchParams.notice) === "invoiced" && !hasRemaining;

  const chain: ChainLevel[] = [
    ...opportunityLevels(order.opportunity_id, order.opportunity),
    quoteLevel(quote),
    { label: "Pedido", state: "linked", documents: [{ number: order.number, status, statusLabel }] },
    invoicesLevel(order.invoices),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Breadcrumbs items={[{ label: "Pedidos", href: "/sales/orders" }, { label: order.number }]} />
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Pedido</p>
          <h2 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-[-.04em] text-ink">
            {order.number} <StatusBadge status={status} label={statusLabel} />
          </h2>
          <p className="mt-1 text-xs text-secondary">
            {order.customer_name || "—"} · {formatDocumentDate(order.order_date)}
            {order.salesperson && <> · {order.salesperson.name}</>}
            {" · "}
            {order.delivered_at ? `Entregado el ${formatDocumentDate(madridToday(new Date(order.delivered_at)))}` : "Pendiente de entrega"}
          </p>
        </div>
        <p className="text-2xl font-bold tabular-nums tracking-[-.03em] text-ink">{formatMoney(order.total, order.currency)}</p>
      </header>

      {fullyInvoicedNotice && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-success-50 px-3 py-2 text-xs font-semibold text-success-700">
          <CheckCircle2 size={14} /> El pedido ya está totalmente facturado.
        </div>
      )}

      <DocumentChain items={chain} />

      <OrderActions
        orderId={order.id}
        status={status}
        deliveredAt={order.delivered_at}
        canManageInvoices={permissions.canManageInvoices}
        hasRemaining={hasRemaining}
        invoices={order.invoices}
      />

      <section className="crm-card rounded-2xl p-5 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="crm-form-title">Facturación</h3>
          <p className="text-xs tabular-nums text-secondary">
            {order.invoiced_amount === null ? (
              <><span className="font-bold text-ink">{progress} %</span> del pedido facturado</>
            ) : (
              <><span className="font-bold text-ink">{formatMoney(order.invoiced_amount, order.currency)}</span> facturado de {formatMoney(order.total, order.currency)}</>
            )}
          </p>
        </div>
        <div
          role="progressbar"
          aria-label={order.invoiced_amount === null ? "Parte facturada del pedido" : "Importe facturado"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          className="mt-3 h-2 overflow-hidden rounded-full bg-card"
        >
          <div className="h-full rounded-full bg-success-600" style={{ width: `${progress}%` }} />
        </div>
      </section>

      <section className="crm-card rounded-2xl p-5 sm:p-7">
        <h3 className="crm-form-title">Líneas</h3>
        <div className="mt-4 space-y-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-card text-[9px] font-bold uppercase tracking-[.1em] text-muted">
                <tr>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-3 py-3 text-right">Cantidad</th>
                  <th className="px-3 py-3 text-right">Facturado</th>
                  <th className="px-3 py-3 text-right">Pendiente</th>
                  <th className="px-3 py-3 text-right">Precio</th>
                  <th className="px-3 py-3 text-right">Dto.</th>
                  <th className="px-3 py-3 text-right">IVA</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {order.lines.map((line) => (
                  <tr key={line.id}>
                    <td className="px-4 py-3 text-xs text-ink">{line.description}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.quantity)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.quantity_invoiced)}</td>
                    <td className={`px-3 py-3 text-right text-xs tabular-nums ${line.remaining > 0 ? "font-bold text-ink" : "text-muted"}`}>{formatQuantity(line.remaining)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatMoney(line.unit_price, order.currency)}</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.discount_percent)} %</td>
                    <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(line.tax_rate)} %</td>
                    <td className="px-4 py-3 text-right text-xs font-bold tabular-nums text-ink">{formatMoney(line.line_total, order.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DocumentTotals totals={totals} currency={order.currency} />
        </div>
      </section>

      {(order.notes || order.cancel_reason) && (
        <section className="crm-card grid grid-cols-1 gap-5 rounded-2xl p-5 sm:p-7 md:grid-cols-2">
          {order.notes && (
            <div>
              <h3 className="crm-form-title">Notas</h3>
              <p className="mt-2 whitespace-pre-line text-xs text-secondary">{order.notes}</p>
            </div>
          )}
          {order.cancel_reason && (
            <div>
              <h3 className="crm-form-title">Motivo de cancelación</h3>
              <p className="mt-2 whitespace-pre-line text-xs text-secondary">{order.cancel_reason}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

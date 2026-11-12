import Link from "next/link";
import { Banknote } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/badge";
import { dateParam, singleParam } from "@/lib/sales/params";
import { formatMoney } from "@/lib/sales/money";
import { PAYMENT_METHOD_LABELS, formatDocumentDate } from "@/lib/sales/status";
import { listPayments } from "@/lib/services/sales/payments";
import type { PaymentMethod } from "@/lib/sales/types";
import { EntryTabs } from "@/components/navigation/section-tabs";

type Param = string | string[] | undefined;

const METHODS = Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[];

export default async function PaymentsPage(
  props: { searchParams: Promise<{ from?: Param; to?: Param; method?: Param }> }
) {
  const searchParams = await props.searchParams;
  const from = dateParam(searchParams.from);
  const to = dateParam(searchParams.to);
  const method = METHODS.find((m) => m === singleParam(searchParams.method));
  const payments = await listPayments({ from, to, method });
  const filtering = Boolean(from || to || method);
  const field = "rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-1.5 text-xs text-[#55545F]";

  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Pagos</h2>
        <p className="mt-1 text-xs text-[#55545F]">Cobros registrados en las facturas. Los anulados se conservan tachados.</p>
      </header>
      <EntryTabs entry="invoicing" />

      <form className="crm-toolbar flex flex-wrap items-center gap-2" role="search" aria-label="Filtrar pagos">
        <label htmlFor="payment-from" className="ml-1 text-[10px] font-bold text-[#55545F]">Desde</label>
        <input id="payment-from" name="from" type="date" defaultValue={from} className={field} />
        <label htmlFor="payment-to" className="text-[10px] font-bold text-[#55545F]">hasta</label>
        <input id="payment-to" name="to" type="date" defaultValue={to} className={field} />
        <label htmlFor="payment-method-filter" className="sr-only">Método</label>
        <select id="payment-method-filter" name="method" defaultValue={method ?? ""} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-2 text-xs text-[#55545F]">
          <option value="">Todos los métodos</option>
          {METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
        </select>
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Filtrar</button>
        {filtering && <Link href="/sales/payments" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {payments.length === 0 ? (
        <EmptyState
          icon={<Banknote size={20} />}
          title={filtering ? "No hay coincidencias" : "Todavía no hay pagos"}
          description={filtering ? "Prueba con otras fechas u otro método." : "Los pagos se registran desde la ficha de cada factura."}
          action={
            filtering ? undefined : (
              <Link href="/sales/invoices?status=RECEIVABLE" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]">Ver facturas pendientes de cobro</Link>
            )
          }
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{payments.length} resultado{payments.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr>
                  <th className="px-5 py-3">Fecha</th>
                  <th className="px-4 py-3">Factura</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Método</th>
                  <th className="px-5 py-3 text-right">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {payments.map((payment) => {
                  const voided = Boolean(payment.voided_at);
                  const muted = voided ? "text-[#8A8996] line-through" : "text-[#55545F]";
                  return (
                    <tr key={payment.id} className="crm-table-row">
                      <td className={`px-5 py-3.5 text-xs tabular-nums ${muted}`}>{formatDocumentDate(payment.payment_date)}</td>
                      <td className="px-4 py-3.5 text-xs font-bold text-[#111116]"><Link href={`/sales/invoices/${payment.invoice.id}`} className="hover:underline">{payment.invoice.number}</Link></td>
                      <td className={`px-4 py-3.5 text-xs ${muted}`}>{payment.invoice.customer_name || "—"}</td>
                      <td className={`px-4 py-3.5 text-xs ${muted}`}>{PAYMENT_METHOD_LABELS[payment.payment_method]}</td>
                      <td className="px-5 py-3.5 text-right">
                        <span className="inline-flex items-center gap-2">
                          {voided && <StatusBadge status="CANCELLED" label="Anulado" />}
                          <span className={`text-xs font-bold tabular-nums ${voided ? "text-[#8A8996] line-through" : "text-[#111116]"}`}>{formatMoney(payment.amount, payment.invoice.currency)}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

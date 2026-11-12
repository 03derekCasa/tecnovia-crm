import Link from "next/link";
import { Receipt, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/badge";
import { dateParam, singleParam } from "@/lib/sales/params";
import { formatMoney } from "@/lib/sales/money";
import { INVOICE_STATUS_LABELS, effectiveInvoiceStatus, formatDocumentDate, madridToday } from "@/lib/sales/status";
import { listInvoices, type InvoiceListFilters } from "@/lib/services/sales/invoices";
import type { InvoiceStatus } from "@/lib/sales/types";
import { EntryTabs } from "@/components/navigation/section-tabs";

type Param = string | string[] | undefined;
type StatusFilter = NonNullable<InvoiceListFilters["status"]>;

// Invoices are issued directly, so DRAFT is never offered as a filter.
const STATUS_FILTERS: StatusFilter[] = [
  "RECEIVABLE",
  ...(Object.keys(INVOICE_STATUS_LABELS) as InvoiceStatus[]).filter((s) => s !== "DRAFT"),
];
const filterLabel = (s: StatusFilter) => (s === "RECEIVABLE" ? "Pendientes de cobro" : INVOICE_STATUS_LABELS[s]);

export default async function InvoicesPage(
  props: { searchParams: Promise<{ q?: Param; status?: Param; from?: Param; to?: Param }> }
) {
  const searchParams = await props.searchParams;
  const q = singleParam(searchParams.q)?.trim() || undefined;
  const status = STATUS_FILTERS.find((s) => s === singleParam(searchParams.status));
  const from = dateParam(searchParams.from);
  const to = dateParam(searchParams.to);
  const invoices = await listInvoices({ q, status, from, to });
  const filtering = Boolean(q || status || from || to);
  const today = madridToday();

  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Facturas</h2>
        <p className="mt-1 text-xs text-[#55545F]">Facturas emitidas desde los pedidos, con sus cobros y lo pendiente.</p>
      </header>
      <EntryTabs entry="invoicing" />

      <form className="crm-toolbar flex flex-wrap items-center gap-2" role="search">
        <label htmlFor="invoice-search" className="sr-only">Buscar facturas</label>
        <Search size={16} className="ml-1 text-[#8A8996]" />
        <input id="invoice-search" name="q" defaultValue={q} placeholder="Número o cliente" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]" />
        <label htmlFor="invoice-status" className="sr-only">Estado</label>
        <select id="invoice-status" name="status" defaultValue={status ?? ""} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-2 text-xs text-[#55545F]">
          <option value="">Todas</option>
          {STATUS_FILTERS.map((s) => <option key={s} value={s}>{filterLabel(s)}</option>)}
        </select>
        <label htmlFor="invoice-from" className="text-[10px] font-bold text-[#55545F]">Emitidas desde</label>
        <input id="invoice-from" name="from" type="date" defaultValue={from} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-1.5 text-xs text-[#55545F]" />
        <label htmlFor="invoice-to" className="text-[10px] font-bold text-[#55545F]">hasta</label>
        <input id="invoice-to" name="to" type="date" defaultValue={to} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-1.5 text-xs text-[#55545F]" />
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Filtrar</button>
        {filtering && <Link href="/sales/invoices" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {invoices.length === 0 ? (
        <EmptyState
          icon={<Receipt size={20} />}
          title={filtering ? "No hay coincidencias" : "Todavía no hay facturas"}
          description={filtering ? "Prueba con otra búsqueda, otro estado u otras fechas." : "Las facturas se emiten desde un pedido confirmado."}
          action={
            filtering ? undefined : (
              <Link href="/sales/orders?status=TO_INVOICE" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]">Ver pedidos por facturar</Link>
            )
          }
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{invoices.length} resultado{invoices.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr>
                  <th className="px-5 py-3">Número</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Emisión</th>
                  <th className="px-4 py-3">Vencimiento</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Pendiente</th>
                  <th className="px-5 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {invoices.map((invoice) => {
                  const effective = effectiveInvoiceStatus(invoice, today);
                  // A cancelled invoice is not owed, whatever its stored balance.
                  const pending = invoice.status === "CANCELLED" ? 0 : invoice.amount_due;
                  return (
                    <tr key={invoice.id} className="crm-table-row">
                      <td className="px-5 py-3.5 text-xs font-bold text-[#111116]"><Link href={`/sales/invoices/${invoice.id}`} className="hover:underline">{invoice.number}</Link></td>
                      <td className="px-4 py-3.5 text-xs text-[#111116]">{invoice.customer_name || "—"}</td>
                      <td className="px-4 py-3.5 text-xs tabular-nums text-[#55545F]">{formatDocumentDate(invoice.issue_date)}</td>
                      <td className={`px-4 py-3.5 text-xs tabular-nums ${effective === "OVERDUE" ? "font-bold text-clay-700" : "text-[#55545F]"}`}>{formatDocumentDate(invoice.due_date)}</td>
                      <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#55545F]">{formatMoney(invoice.total, invoice.currency)}</td>
                      <td className={`px-4 py-3.5 text-right text-xs tabular-nums ${pending > 0 ? "font-bold text-[#111116]" : "text-[#8A8996]"}`}>{formatMoney(pending, invoice.currency)}</td>
                      <td className="px-5 py-3.5"><StatusBadge status={effective} label={INVOICE_STATUS_LABELS[effective]} /></td>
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

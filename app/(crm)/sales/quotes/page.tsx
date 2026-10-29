import Link from "next/link";
import { FileText, Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/badge";
import { singleParam } from "@/lib/sales/params";
import { formatMoney } from "@/lib/sales/money";
import { QUOTE_STATUS_LABELS, effectiveQuoteStatus, formatDocumentDate, madridToday } from "@/lib/sales/status";
import { listQuotes, type QuoteListFilters } from "@/lib/services/sales/quotes";
import type { QuoteStatus } from "@/lib/sales/types";

type Param = string | string[] | undefined;
type StatusFilter = NonNullable<QuoteListFilters["status"]>;

const STATUS_FILTERS: StatusFilter[] = ["OPEN", ...(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[])];
const filterLabel = (s: StatusFilter) => (s === "OPEN" ? "Abiertos" : QUOTE_STATUS_LABELS[s]);

export default async function QuotesPage(props: { searchParams: Promise<{ q?: Param; status?: Param }> }) {
  const searchParams = await props.searchParams;
  const q = singleParam(searchParams.q)?.trim() || undefined;
  const status = STATUS_FILTERS.find((s) => s === singleParam(searchParams.status));
  const quotes = await listQuotes({ q, status });
  const today = madridToday();
  const filtering = Boolean(q || status);
  const newButton = (
    <Link href="/sales/quotes/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]"><Plus size={15} /> Nuevo presupuesto</Link>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Ventas</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Presupuestos</h2>
          <p className="mt-1 text-xs text-[#55545F]">Ofertas a clientes, de borrador a venta confirmada.</p>
        </div>
        {newButton}
      </header>

      <form className="crm-toolbar flex flex-wrap items-center gap-2" role="search">
        <label htmlFor="quote-search" className="sr-only">Buscar presupuestos</label>
        <Search size={16} className="ml-1 text-[#8A8996]" />
        <input id="quote-search" name="q" defaultValue={q} placeholder="Número o cliente" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]" />
        <label htmlFor="quote-status" className="sr-only">Estado</label>
        <select id="quote-status" name="status" defaultValue={status ?? ""} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-2 text-xs text-[#55545F]">
          <option value="">Todos</option>
          {STATUS_FILTERS.map((s) => <option key={s} value={s}>{filterLabel(s)}</option>)}
        </select>
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Filtrar</button>
        {filtering && <Link href="/sales/quotes" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {quotes.length === 0 ? (
        <EmptyState
          icon={<FileText size={20} />}
          title={filtering ? "No hay coincidencias" : "Todavía no hay presupuestos"}
          description={filtering ? "Prueba con otra búsqueda o cambia el estado." : "Crea un presupuesto para ofrecer productos a un cliente y convertirlo en venta."}
          action={newButton}
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{quotes.length} resultado{quotes.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr>
                  <th className="px-5 py-3">Número</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Válido hasta</th>
                  <th className="px-4 py-3">Vendedor</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-5 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {quotes.map((quote) => {
                  const effective = effectiveQuoteStatus(quote, today);
                  return (
                    <tr key={quote.id} className="crm-table-row">
                      <td className="px-5 py-3.5 text-xs font-bold text-[#111116]"><Link href={`/sales/quotes/${quote.id}`} className="hover:underline">{quote.number}</Link></td>
                      <td className="px-4 py-3.5 text-xs text-[#111116]">{quote.customer_name || "—"}</td>
                      <td className="px-4 py-3.5 text-xs tabular-nums text-[#55545F]">{formatDocumentDate(quote.quote_date)}</td>
                      <td className="px-4 py-3.5 text-xs tabular-nums text-[#55545F]">{formatDocumentDate(quote.valid_until)}</td>
                      <td className="px-4 py-3.5 text-xs text-[#55545F]">{quote.salesperson_name || "—"}</td>
                      <td className="px-4 py-3.5 text-right text-xs font-bold tabular-nums text-[#111116]">{formatMoney(quote.total, quote.currency)}</td>
                      <td className="px-5 py-3.5"><StatusBadge status={effective} label={QUOTE_STATUS_LABELS[effective]} /></td>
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

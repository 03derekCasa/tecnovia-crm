import Link from "next/link";
import { Search, ShoppingCart } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/badge";
import { singleParam } from "@/lib/sales/params";
import { formatMoney } from "@/lib/sales/money";
import { ORDER_STATUS_LABELS, formatDocumentDate, madridToday } from "@/lib/sales/status";
import { listOrders, type OrderListFilters } from "@/lib/services/sales/orders";
import type { SalesOrderStatus } from "@/lib/sales/types";

type Param = string | string[] | undefined;
type StatusFilter = NonNullable<OrderListFilters["status"]>;

// Orders are created CONFIRMED, so DRAFT is never offered as a filter.
const STATUS_FILTERS: StatusFilter[] = [
  "TO_INVOICE",
  "TO_DELIVER",
  ...(Object.keys(ORDER_STATUS_LABELS) as SalesOrderStatus[]).filter((s) => s !== "DRAFT"),
];
const filterLabel = (s: StatusFilter) => (s === "TO_INVOICE" ? "Por facturar" : s === "TO_DELIVER" ? "Por entregar" : ORDER_STATUS_LABELS[s]);

export default async function OrdersPage(props: { searchParams: Promise<{ q?: Param; status?: Param }> }) {
  const searchParams = await props.searchParams;
  const q = singleParam(searchParams.q)?.trim() || undefined;
  const status = STATUS_FILTERS.find((s) => s === singleParam(searchParams.status));
  const orders = await listOrders({ q, status });
  const filtering = Boolean(q || status);

  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Pedidos</h2>
        <p className="mt-1 text-xs text-[#55545F]">Ventas confirmadas, de la preparación a la entrega y la factura.</p>
      </header>

      <form className="crm-toolbar flex flex-wrap items-center gap-2" role="search">
        <label htmlFor="order-search" className="sr-only">Buscar pedidos</label>
        <Search size={16} className="ml-1 text-[#8A8996]" />
        <input id="order-search" name="q" defaultValue={q} placeholder="Número o cliente" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]" />
        <label htmlFor="order-status" className="sr-only">Estado</label>
        <select id="order-status" name="status" defaultValue={status ?? ""} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-2 text-xs text-[#55545F]">
          <option value="">Todos</option>
          {STATUS_FILTERS.map((s) => <option key={s} value={s}>{filterLabel(s)}</option>)}
        </select>
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Filtrar</button>
        {filtering && <Link href="/sales/orders" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {orders.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart size={20} />}
          title={filtering ? "No hay coincidencias" : "Todavía no hay pedidos"}
          description={filtering ? "Prueba con otra búsqueda o cambia el estado." : "Los pedidos se crean al confirmar la venta de un presupuesto aceptado."}
          action={
            filtering ? undefined : (
              <Link href="/sales/quotes" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]">Ver presupuestos</Link>
            )
          }
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{orders.length} resultado{orders.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr>
                  <th className="px-5 py-3">Número</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Entrega</th>
                  <th className="px-4 py-3">Vendedor</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-5 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {orders.map((order) => (
                  <tr key={order.id} className="crm-table-row">
                    <td className="px-5 py-3.5 text-xs font-bold text-[#111116]"><Link href={`/sales/orders/${order.id}`} className="hover:underline">{order.number}</Link></td>
                    <td className="px-4 py-3.5 text-xs text-[#111116]">{order.customer_name || "—"}</td>
                    <td className="px-4 py-3.5 text-xs tabular-nums text-[#55545F]">{formatDocumentDate(order.order_date)}</td>
                    <td className="px-4 py-3.5 text-xs tabular-nums text-[#55545F]">{order.delivered_at ? formatDocumentDate(madridToday(new Date(order.delivered_at))) : "Pendiente"}</td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{order.salesperson_name || "—"}</td>
                    <td className="px-4 py-3.5 text-right text-xs font-bold tabular-nums text-[#111116]">{formatMoney(order.total, order.currency)}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={order.status} label={ORDER_STATUS_LABELS[order.status]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

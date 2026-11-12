import Link from "next/link";
import { Building2, Search, UserRound, Users } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { singleParam } from "@/lib/sales/params";
import { formatMoney } from "@/lib/sales/money";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { listCustomers } from "@/lib/services/sales/customers";
import { EntryTabs } from "@/components/navigation/section-tabs";

type Param = string | string[] | undefined;

export default async function CustomersPage(props: { searchParams: Promise<{ q?: Param }> }) {
  const searchParams = await props.searchParams;
  const q = singleParam(searchParams.q)?.trim() || undefined;
  const { permissions } = await requireSalesPermission();
  const customers = await listCustomers(q);
  const { canManageInvoices } = permissions;

  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Clientes</h2>
        <p className="mt-1 text-xs text-[#55545F]">Contactos y empresas con su actividad comercial. Los que ya han comprado aparecen primero.</p>
      </header>
      <EntryTabs entry="catalog" />

      <form className="crm-toolbar flex flex-wrap items-center gap-2" role="search">
        <label htmlFor="customer-search" className="sr-only">Buscar clientes</label>
        <Search size={16} className="ml-1 text-[#8A8996]" />
        <input id="customer-search" name="q" defaultValue={q} placeholder="Nombre, email o NIF" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]" />
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Buscar</button>
        {q && <Link href="/sales/customers" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {customers.length === 0 ? (
        <EmptyState
          icon={<Users size={20} />}
          title={q ? "No hay coincidencias" : "Todavía no hay clientes"}
          description={q ? "Prueba con otro nombre, email o NIF." : "Los contactos y empresas aparecerán aquí."}
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{customers.length} resultado{customers.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr>
                  <th className="px-5 py-3">Cliente</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3">Detalle</th>
                  <th className="px-4 py-3 text-right">{canManageInvoices ? "Total vendido" : "Total pedido"}</th>
                  {canManageInvoices && <th className="px-5 py-3 text-right">Pendiente de cobro</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {customers.map((c) => (
                  <tr key={`${c.kind}:${c.id}`} className="crm-table-row">
                    <td className="px-5 py-3.5 text-xs font-bold text-[#111116]"><Link href={`/sales/customers/${c.kind}/${c.id}`} className="hover:underline">{c.name}</Link></td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">
                      <span className="inline-flex items-center gap-1.5">{c.kind === "company" ? <Building2 size={13} /> : <UserRound size={13} />}{c.kind === "company" ? "Empresa" : "Contacto"}</span>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{c.meta || "—"}</td>
                    <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#55545F]">{formatMoney(c.totalSold)}</td>
                    {canManageInvoices && (
                      <td className={`px-5 py-3.5 text-right text-xs tabular-nums ${Number(c.pending) > 0 ? "font-bold text-[#111116]" : "text-[#8A8996]"}`}>{formatMoney(c.pending)}</td>
                    )}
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

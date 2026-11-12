import Link from "next/link";
import { Package, Plus, Search } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/badge";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { isUuid, singleParam } from "@/lib/sales/params";
import { formatMoney, formatQuantity } from "@/lib/sales/money";
import { isLowStock } from "@/lib/sales/status";
import { listCategories, listProducts, type ProductFilters } from "@/lib/services/sales/products";
import { EntryTabs } from "@/components/navigation/section-tabs";

const STATUSES = ["active", "inactive", "all"] as const;
const STATUS_OPTIONS: Record<(typeof STATUSES)[number], string> = { active: "Activos", inactive: "Inactivos", all: "Todos" };

type Param = string | string[] | undefined;

export default async function ProductsPage(
  props: { searchParams: Promise<{ q?: Param; category?: Param; status?: Param }> }
) {
  const searchParams = await props.searchParams;
  const { permissions } = await requireSalesPermission();
  const q = singleParam(searchParams.q)?.trim() || undefined;
  const category = singleParam(searchParams.category);
  const categoryId = isUuid(category) ? category : undefined;
  const status = STATUSES.find((s) => s === singleParam(searchParams.status)) ?? "active";
  const filters: ProductFilters = { q, categoryId, status };
  const [products, categories] = await Promise.all([listProducts(filters), listCategories()]);
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const filtering = Boolean(q || categoryId || status !== "active");
  const showCost = permissions.canViewCosts || permissions.canManageProducts;
  const newButton = permissions.canManageProducts && (
    <Link href="/sales/products/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]"><Plus size={15} /> Nuevo producto</Link>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Catálogo</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Productos</h2>
          <p className="mt-1 text-xs text-[#55545F]">Precios, IVA y stock de lo que vendes.</p>
        </div>
        {newButton}
      </header>
      <EntryTabs entry="catalog" />

      <form className="crm-toolbar flex flex-wrap items-center gap-2" role="search">
        <label htmlFor="product-search" className="sr-only">Buscar productos</label>
        <Search size={16} className="ml-1 text-[#8A8996]" />
        <input id="product-search" name="q" defaultValue={q} placeholder="Nombre, SKU o código de barras" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-xs text-[#111116] outline-none placeholder:text-[#8A8996]" />
        <label htmlFor="product-category" className="sr-only">Categoría</label>
        <select id="product-category" name="category" defaultValue={categoryId ?? ""} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-2 text-xs text-[#55545F]">
          <option value="">Todas las categorías</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label htmlFor="product-status" className="sr-only">Estado</label>
        <select id="product-status" name="status" defaultValue={status} className="rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-2 text-xs text-[#55545F]">
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_OPTIONS[s]}</option>)}
        </select>
        <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Filtrar</button>
        {filtering && <Link href="/sales/products" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
      </form>

      {products.length === 0 ? (
        <EmptyState
          icon={<Package size={20} />}
          title={filtering ? "No hay coincidencias" : "Todavía no hay productos"}
          description={filtering ? "Prueba con otra búsqueda o cambia los filtros." : "Los productos que crees aparecerán aquí."}
          action={newButton || undefined}
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-[#E3E2EC] px-5 py-3.5">
            <p className="text-[10px] font-bold text-[#55545F]">{products.length} resultado{products.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left">
              <thead className="bg-[#F4F4F8] text-[9px] font-bold uppercase tracking-[.1em] text-[#8A8996]">
                <tr>
                  <th className="px-5 py-3">Nombre</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Categoría</th>
                  <th className="px-4 py-3 text-right">Precio</th>
                  <th className="px-4 py-3 text-right">IVA</th>
                  <th className="px-4 py-3 text-right">Stock</th>
                  {showCost && <th className="px-4 py-3 text-right">Coste</th>}
                  <th className="px-5 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E2EC]">
                {products.map((p) => (
                  <tr key={p.id} className="crm-table-row">
                    <td className="px-5 py-3.5 text-xs font-bold text-[#111116]">
                      {permissions.canManageProducts ? <Link href={`/sales/products/${p.id}`} className="hover:underline">{p.name}</Link> : p.name}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{p.sku || "—"}</td>
                    <td className="px-4 py-3.5 text-xs text-[#55545F]">{(p.category_id && categoryNames.get(p.category_id)) || "—"}</td>
                    <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#111116]">{formatMoney(p.sale_price)}</td>
                    <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#55545F]">{formatQuantity(p.tax_rate)} %</td>
                    <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#55545F]">
                      {p.track_stock ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-2">
                          {formatQuantity(p.stock_quantity)}
                          {isLowStock(p) && <StatusBadge status="LOW_STOCK" label="Stock bajo" />}
                        </span>
                      ) : "—"}
                    </td>
                    {showCost && <td className="px-4 py-3.5 text-right text-xs tabular-nums text-[#55545F]">{p.cost_price == null ? "—" : formatMoney(p.cost_price)}</td>}
                    <td className="px-5 py-3.5"><StatusBadge status={p.active ? "ACTIVE" : "INACTIVE"} label={p.active ? "Activo" : "Inactivo"} /></td>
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

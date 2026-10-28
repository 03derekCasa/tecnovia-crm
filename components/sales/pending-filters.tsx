import Link from "next/link";
import { RemoteSearchSelect } from "@/components/forms/remote-search-select";
import { toInputDecimal } from "@/lib/sales/money";
import { PENDING_STATUS_OPTIONS, type PendingFilters } from "@/lib/sales/pending";
import type { SearchResult } from "@/lib/services/sales/search";

const inputClass = "rounded-[9px] border border-[#D2D1DD] bg-white px-2 py-1.5 text-xs text-[#55545F]";
const labelClass = "text-[10px] font-bold text-[#55545F]";

/** GET form: every filter lives in the URL so it survives a refresh. Only admins choose the salesperson. */
export function PendingFiltersBar({
  filters,
  salesperson,
  showSalesperson,
}: {
  filters: PendingFilters;
  /** The selected salesperson, resolved to a label so the search shows it again after filtering. */
  salesperson: SearchResult | null;
  showSalesperson: boolean;
}) {
  const filtering = Object.values(filters).some(Boolean);
  return (
    <div className="space-y-1.5">
    <form className="crm-toolbar flex flex-wrap items-end gap-3" role="search" aria-label="Filtrar pendientes">
      {showSalesperson && (
        <div className="min-w-48">
          <RemoteSearchSelect name="salespersonId" label="Vendedor" type="salesperson" defaultValue={salesperson} placeholder="Todos" />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor="pending-customer" className={labelClass}>Cliente</label>
        <input id="pending-customer" name="customer" defaultValue={filters.customer} placeholder="Nombre del cliente" className={`${inputClass} min-w-40`} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="pending-from" className={labelClass}>Desde</label>
        <input id="pending-from" name="from" type="date" defaultValue={filters.from} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="pending-to" className={labelClass}>Hasta</label>
        <input id="pending-to" name="to" type="date" defaultValue={filters.to} className={inputClass} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="pending-status" className={labelClass}>Estado</label>
        <select id="pending-status" name="status" defaultValue={filters.status ?? ""} className={inputClass}>
          <option value="">Todos</option>
          {PENDING_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="pending-min" className={labelClass}>Importe mín.</label>
        <input id="pending-min" name="minAmount" inputMode="decimal" defaultValue={toInputDecimal(filters.minAmount)} className={`${inputClass} w-24`} />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="pending-max" className={labelClass}>Importe máx.</label>
        <input id="pending-max" name="maxAmount" inputMode="decimal" defaultValue={toInputDecimal(filters.maxAmount)} className={`${inputClass} w-24`} />
      </div>
      <button className="rounded-[9px] bg-[#111116] px-3 py-2 text-[10px] font-bold text-white hover:bg-[#2a2a31]">Filtrar</button>
      {filtering && <Link href="/sales/pending" className="rounded-[9px] px-3 py-2 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">Limpiar</Link>}
    </form>
    {filters.status && <p className="crm-help">Los grupos que no admiten ese estado aparecen vacíos.</p>}
    </div>
  );
}

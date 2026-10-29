import Link from "next/link";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CompleteTaskButton } from "@/components/sales/complete-task-button";
import { PendingFiltersBar } from "@/components/sales/pending-filters";
import { formatMoney } from "@/lib/sales/money";
import { PENDING_STATUS_OPTIONS, parsePendingFilters, type PendingGroupKey } from "@/lib/sales/pending";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { INVOICE_STATUS_LABELS } from "@/lib/sales/status";
import { salespeopleNames } from "@/lib/services/sales/related";
import { getPendingWork } from "@/lib/services/sales/pending";

type Param = string | string[] | undefined;

const SECTIONS: { key: PendingGroupKey; title: string; requires?: "canManageInvoices" | "isAdmin" }[] = [
  { key: "quotesPending", title: "Presupuestos pendientes" },
  { key: "ordersPending", title: "Pedidos pendientes" },
  { key: "toDeliver", title: "Pendientes de entregar" },
  { key: "toInvoice", title: "Pendientes de facturar" },
  { key: "invoicesToCollect", title: "Facturas pendientes de cobrar", requires: "canManageInvoices" },
  { key: "invoicesOverdue", title: "Facturas vencidas", requires: "canManageInvoices" },
  { key: "opportunitiesWithoutQuote", title: "Oportunidades sin presupuesto", requires: "isAdmin" },
  { key: "followUpTasks", title: "Tareas de seguimiento", requires: "isAdmin" },
];

/** Tasks have no amount: their rows offer "Hecha" instead. */
const TASKS: PendingGroupKey = "followUpTasks";

const STATUS_LABELS: Record<string, string> = {
  ...Object.fromEntries(PENDING_STATUS_OPTIONS.map((o) => [o.value, o.label])),
  OVERDUE: INVOICE_STATUS_LABELS.OVERDUE,
};

export default async function PendingPage(props: { searchParams: Promise<Record<string, Param>> }) {
  const searchParams = await props.searchParams;
  const { permissions } = await requireSalesPermission();
  const filters = parsePendingFilters(searchParams);
  const [work, names] = await Promise.all([
    getPendingWork(filters),
    filters.salespersonId && permissions.isAdmin ? salespeopleNames([filters.salespersonId]) : Promise.resolve(new Map<string, string>()),
  ]);
  const salespersonLabel = filters.salespersonId ? names.get(filters.salespersonId) : undefined;
  const sections = SECTIONS.filter((s) => !s.requires || permissions[s.requires]);

  return (
    <div className="space-y-5">
      <header>
        <p className="crm-kicker">Ventas</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Pendientes</h2>
        <p className="mt-1 text-xs text-[#55545F]">Qué tienes que hacer hoy: enviar, preparar, entregar, facturar y cobrar.</p>
      </header>

      <PendingFiltersBar
        filters={filters}
        salesperson={filters.salespersonId && salespersonLabel ? { value: filters.salespersonId, label: salespersonLabel } : null}
        showSalesperson={permissions.isAdmin}
      />

      <nav aria-label="Secciones" className="flex flex-wrap gap-2">
        {sections.map((s) => (
          <a key={s.key} href={`#${s.key}`} className="rounded-full border border-[#D2D1DD] bg-white px-3 py-1.5 text-[10px] font-bold text-[#55545F] hover:bg-[#F4F4F8]">
            {s.title} <span className="ml-1 tabular-nums text-[#111116]">{work[s.key].count}</span>
          </a>
        ))}
      </nav>

      {sections.map((s) => {
        const group = work[s.key];
        const hidden = group.count - group.items.length;
        const tasks = s.key === TASKS;
        return (
          <Card key={s.key} className="overflow-hidden">
            <section id={s.key} aria-labelledby={`${s.key}-title`} className="scroll-mt-20">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E3E2EC] px-5 py-3.5">
                <h3 id={`${s.key}-title`} className="text-sm font-bold text-[#111116]">
                  {s.title} <span className="ml-1 text-xs tabular-nums text-[#8A8996]">{group.count}</span>
                </h3>
                {group.count > 0 && !tasks && <p className="text-xs font-bold tabular-nums text-[#111116]">{formatMoney(group.total)}</p>}
              </div>
              {group.count === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-[#8A8996]">Nada pendiente aquí</p>
              ) : (
                <ul className="divide-y divide-[#E3E2EC]">
                  {group.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                      <div className="min-w-0 flex-1">
                        <Link href={item.href} className="text-xs font-bold text-[#111116] hover:underline">{item.title}</Link>
                        <p className="truncate text-[11px] text-[#55545F]">{[item.customer, item.detail].filter(Boolean).join(" · ")}</p>
                      </div>
                      {item.status && <StatusBadge status={item.status} label={STATUS_LABELS[item.status]} />}
                      {tasks ? <CompleteTaskButton taskId={item.id} /> : <p className="w-24 text-right text-xs tabular-nums text-[#111116]">{formatMoney(item.amount)}</p>}
                      {item.hint && <Link href={item.href} className="w-36 text-right text-[11px] font-bold text-brand-700 hover:underline">{item.hint}</Link>}
                    </li>
                  ))}
                </ul>
              )}
              {hidden > 0 && <p className="border-t border-[#E3E2EC] px-5 py-2.5 text-[11px] text-[#8A8996]">y {hidden} más sin mostrar</p>}
            </section>
          </Card>
        );
      })}
    </div>
  );
}

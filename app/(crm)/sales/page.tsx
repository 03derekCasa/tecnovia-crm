import Link from "next/link";
import Decimal from "decimal.js";
import { AlertTriangle, BadgePercent, CheckCircle2, CircleAlert, Clock3, FileText, KanbanSquare, Plus, ReceiptText, ShoppingCart, Wallet } from "lucide-react";
import { BriefingCard } from "@/components/ai/briefing-card";
import { BarChart, RankList } from "@/components/sales/charts";
import { Card, StatCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { AttentionItem } from "@/lib/sales/attention";
import { formatMoney, formatQuantity } from "@/lib/sales/money";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { isReportEmpty } from "@/lib/sales/report";
import { getAttentionItems, getSalesReport } from "@/lib/services/sales/reports";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

const wholeEuros = (n: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
const percent = (n: number) => `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }).format(n)} %`;
const num = (v: string) => new Decimal(v).toNumber();
const hasValue = (v: string) => !new Decimal(v).isZero();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const SEVERITY_STYLES: Record<AttentionItem["severity"], { icon: typeof CircleAlert; color: string }> = {
  clay: { icon: AlertTriangle, color: "text-clay-600" },
  attention: { icon: Clock3, color: "text-attention-600" },
  neutral: { icon: CircleAlert, color: "text-[#8A8996]" },
};

function ReportCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h3 className="text-sm font-bold text-[#111116]">{title}</h3>
      <div className="mt-4">{children}</div>
    </Card>
  );
}

const NoData = ({ children = "Todavía no hay datos suficientes." }: { children?: string }) => <p className="py-6 text-center text-xs text-[#8A8996]">{children}</p>;

export default async function SalesHomePage() {
  const { permissions } = await requireSalesPermission();
  const [report, attention] = await Promise.all([getSalesReport(), getAttentionItems()]);
  const { kpis } = report;
  const { canManageInvoices, isAdmin } = permissions;

  const header = (
    <header>
      <p className="crm-kicker">Ventas</p>
      <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Ventas</h2>
      <p className="mt-1 text-xs text-[#55545F]">Cómo van tus ventas, qué se ha cobrado y qué necesita tu atención hoy.</p>
    </header>
  );

  if (isReportEmpty(report, attention.length > 0)) {
    return (
      <div className="space-y-5">
        {header}
        {isAdmin && <BriefingCard />}
        <EmptyState
          icon={<FileText size={20} />}
          title="Todavía no hay datos de ventas"
          description="Cuando crees presupuestos, pedidos y facturas, aquí verás tus cifras y lo que requiere tu atención."
          action={<Link href="/sales/quotes/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-xs font-bold text-white hover:bg-[#2a2a31]"><Plus size={15} /> Nuevo presupuesto</Link>}
          secondaryAction={<Link href="/sales/products" className="inline-flex min-h-10 items-center justify-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Productos</Link>}
        />
      </div>
    );
  }

  const customerHref = (c: { contact_id: string | null; company_id: string | null }) =>
    c.contact_id ? `/sales/customers/contact/${c.contact_id}` : c.company_id ? `/sales/customers/company/${c.company_id}` : undefined;
  const collected = num(report.collected_vs_pending.collected);
  const pending = num(report.collected_vs_pending.pending);

  return (
    <div className="space-y-6">
      {header}

      <section aria-label="Cifras clave" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {canManageInvoices && <StatCard label="Facturado este mes" value={formatMoney(kpis.invoiced_this_month)} icon={<ReceiptText size={17} />} accent="green" />}
        <StatCard label="Presupuestos abiertos" value={kpis.open_quotes_count} hint={formatMoney(kpis.open_quotes_value)} icon={<FileText size={17} />} accent="blue" />
        <StatCard label="Pedidos por facturar" value={kpis.orders_to_invoice_count} hint={formatMoney(kpis.orders_to_invoice_value)} icon={<ShoppingCart size={17} />} accent="cyan" />
        {canManageInvoices && <StatCard label="Pendiente de cobro" value={formatMoney(kpis.receivable_value)} hint={plural(kpis.receivable_count, "factura", "facturas")} icon={<Wallet size={17} />} accent="amber" />}
        {canManageInvoices && <StatCard label="Facturas vencidas" value={kpis.overdue_count} hint={formatMoney(kpis.overdue_value)} icon={<AlertTriangle size={17} />} accent="amber" />}
        {canManageInvoices && <StatCard label="Ticket medio" value={formatMoney(kpis.average_ticket)} hint="Últimos 12 meses" icon={<ReceiptText size={17} />} accent="neutral" />}
        <StatCard label="Conversión" value={percent(kpis.conversion_rate)} hint="Presupuestos aceptados, últimos 12 meses" icon={<BadgePercent size={17} />} accent="green" />
        {isAdmin && <StatCard label="Pipeline abierto" value={formatMoney(kpis.pipeline_value)} hint="Oportunidades en curso" icon={<KanbanSquare size={17} />} accent="blue" />}
      </section>

      {isAdmin && <BriefingCard />}

      <Card className="p-5">
        <h3 className="text-sm font-bold text-[#111116]">Requiere tu atención</h3>
        {attention.length === 0 ? (
          <p className="mt-4 flex items-center gap-2 text-xs text-[#55545F]"><CheckCircle2 size={15} className="text-success-700" /> Todo al día. No hay nada urgente.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#E3E2EC]">
            {attention.map((item, i) => {
              const { icon: Icon, color } = SEVERITY_STYLES[item.severity];
              return (
                // Several tasks can share a link (their record or /sales/pending), so the position keeps keys unique.
                <li key={`${item.kind}-${item.href}-${i}`}>
                  <Link href={item.href} className="flex items-center gap-3 py-3 hover:opacity-75">
                    <Icon size={16} className={`shrink-0 ${color}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-bold text-[#111116]">{item.label}</span>
                      <span className="block truncate text-[10px] text-[#8A8996]">{item.detail}</span>
                    </span>
                    {item.amount && <span className="shrink-0 text-xs font-bold text-[#55545F]">{formatMoney(item.amount)}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <section aria-label="Informes" className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {canManageInvoices && (
          <>
            <div className="xl:col-span-2">
              <ReportCard title="¿Cuánto facturo cada mes?">
                {report.monthly.some((m) => hasValue(m.invoiced)) ? (
                  <BarChart title="Facturación mensual" data={report.monthly.map((m) => ({ label: monthLabel(m.month), value: num(m.invoiced) }))} valueFormatter={wholeEuros} />
                ) : (
                  <NoData>Todavía no has emitido facturas en los últimos 12 meses.</NoData>
                )}
              </ReportCard>
            </div>
            <ReportCard title="¿Quién vende más?">
              {report.by_salesperson.length > 0 ? (
                <RankList items={report.by_salesperson.map((s) => ({ label: s.name, value: num(s.invoiced) }))} valueFormatter={formatMoney} />
              ) : (
                <NoData />
              )}
            </ReportCard>
            <ReportCard title="¿Quién me compra más?">
              {report.by_customer.length > 0 ? (
                <RankList items={report.by_customer.map((c) => ({ label: c.name, value: num(c.invoiced), href: customerHref(c) }))} valueFormatter={formatMoney} />
              ) : (
                <NoData />
              )}
            </ReportCard>
            <ReportCard title="¿Qué se vende más?">
              {report.top_products.length > 0 ? (
                <RankList
                  items={report.top_products.map((p) => ({
                    label: `${p.description} · ${formatQuantity(p.quantity)} uds`,
                    value: num(p.revenue),
                    href: permissions.canManageProducts && p.product_id ? `/sales/products/${p.product_id}` : undefined,
                  }))}
                  valueFormatter={formatMoney}
                />
              ) : (
                <NoData />
              )}
            </ReportCard>
            <ReportCard title="¿Cuánto he cobrado?">
              {collected > 0 || pending > 0 ? (
                <RankList items={[{ label: "Cobrado", value: collected }, { label: "Pendiente", value: pending }]} valueFormatter={formatMoney} />
              ) : (
                <NoData />
              )}
            </ReportCard>
          </>
        )}
        <ReportCard title="¿Cuántos presupuestos acepto?">
          {kpis.conversion_rate > 0 ? (
            <div>
              <p className="text-2xl font-bold tracking-[-.04em] text-[#111116]">{percent(kpis.conversion_rate)}</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F4F4F8]" aria-hidden="true">
                <div className="h-full rounded-full bg-success-600" style={{ width: `${Math.min(kpis.conversion_rate, 100)}%` }} />
              </div>
              <p className="mt-2 text-[10px] text-[#8A8996]">De los presupuestos enviados en los últimos 12 meses, esta es la parte que el cliente ha aceptado.</p>
            </div>
          ) : (
            <NoData>Todavía no hay presupuestos aceptados en los últimos 12 meses.</NoData>
          )}
        </ReportCard>
      </section>
    </div>
  );
}

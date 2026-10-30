import Link from "next/link";
import { AlertTriangle, BadgePercent, CheckCircle2, FileText, Receipt, ReceiptText, ShoppingCart, Wallet } from "lucide-react";
import { GenerateBriefingButton } from "@/components/ai/generate-briefing-button";
import { ProposedActions } from "@/components/ai/proposed-actions";
import { PriorityLabel, PriorityRow } from "@/components/ai/priority-label";
import { Card, StatCard } from "@/components/ui/card";
import { dayLabel, ENTITY_LINK_LABEL, madridTime } from "@/lib/ai/briefing-view";
import { isInternalPath } from "@/lib/utils/paths";
import type { BriefingContent } from "@/lib/ai/schemas";
import { requireAdmin } from "@/lib/auth";
import { formatMoney } from "@/lib/sales/money";
import { formatDocumentDate, madridToday } from "@/lib/sales/status";
import { listBriefingProposals, type ProposalView } from "@/lib/services/ai/actions";
import { getBriefingByDate, getBriefingOverview, listRecentBriefings } from "@/lib/services/ai/briefings";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const percent = (n: number) => `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 }).format(n)} %`;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h3 className="text-sm font-bold text-[#111116]">{title}</h3>
      <div className="mt-3">{children}</div>
    </Card>
  );
}

const NoData = ({ children = "No hay nada que mostrar en este briefing." }: { children?: string }) => <p className="py-4 text-center text-xs text-[#8A8996]">{children}</p>;

async function loadActions(briefingId: string): Promise<ProposalView[] | null> {
  try {
    return await listBriefingProposals(await createServerSupabaseClient(), briefingId);
  } catch (error) {
    console.error("AI action proposals read failed", error);
    return null;
  }
}

function LinkedItems({ items, empty }: { items: BriefingContent["opportunities"]; empty?: string }) {
  if (items.length === 0) return <NoData>{empty}</NoData>;
  return (
    <ul className="divide-y divide-[#E3E2EC]">
      {items.map((o, i) => (
        <li key={i} className="py-3">
          <p className="text-xs font-bold text-[#111116]">{o.title}</p>
          <p className="text-xs text-[#55545F]">{o.description}</p>
          {isInternalPath(o.url) && o.entity_type && (
            <Link href={o.url} className="mt-1 inline-block text-xs font-bold text-brand-700 hover:underline">
              {ENTITY_LINK_LABEL[o.entity_type]}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

export default async function AiBriefingPage(props: { searchParams: Promise<{ date?: string }> }) {
  const searchParams = await props.searchParams;
  await requireAdmin();
  const today = madridToday();
  const requested = searchParams.date && DATE_PATTERN.test(searchParams.date) ? searchParams.date : null;

  const [overview, history, byDate] = await Promise.all([getBriefingOverview(), listRecentBriefings(), requested ? getBriefingByDate(requested) : null]);
  const briefing = requested ? byDate : overview.latest;
  const m = briefing?.metrics;
  const actions = briefing ? await loadActions(briefing.id) : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="crm-kicker">Ventas</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Briefing IA</h2>
          <p className="mt-1 text-xs text-[#55545F]">
            {briefing ? `Briefing del ${formatDocumentDate(briefing.briefing_date)}.` : "Resumen diario de ventas generado por IA."}
          </p>
          {briefing && (
            <p className="mt-1 text-[10px] text-[#8A8996]">
              Generado a las {madridTime(briefing.generated_at)}
              {briefing.model ? ` · Modelo ${briefing.model}` : ""}
            </p>
          )}
        </div>
        {!overview.unavailable && <GenerateBriefingButton hasToday={overview.isToday} />}
      </header>

      {overview.unavailable && <p className="text-xs text-[#55545F]">El briefing IA no está disponible ahora mismo.</p>}

      {!briefing && !overview.unavailable && (
        <Card className="p-5">
          <NoData>{requested ? "No hay briefing para esa fecha." : "Todavía no hay ningún briefing. Genera el primero para empezar."}</NoData>
        </Card>
      )}

      {briefing && m && (
        <>
          <Section title="Resumen">
            <p className="text-sm font-bold text-[#111116]">{briefing.headline}</p>
            <p className="mt-1 text-xs text-[#55545F]">{briefing.summary}</p>
          </Section>

          <section aria-label="Métricas" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Ventas de hoy" value={formatMoney(m.sales_today)} hint={`${m.sales_today_count} ${m.sales_today_count === 1 ? "factura" : "facturas"}`} icon={<ReceiptText size={17} />} accent="green" />
            <StatCard label="Ventas del mes" value={formatMoney(m.sales_month)} icon={<ReceiptText size={17} />} accent="green" />
            <StatCard label="Presupuestos pendientes" value={m.pending_quotes} hint={formatMoney(m.pending_quotes_value)} icon={<FileText size={17} />} accent="blue" />
            <StatCard label="Pedidos por facturar" value={m.orders_to_invoice} hint={formatMoney(m.pending_invoice_amount)} icon={<ShoppingCart size={17} />} accent="cyan" />
            <StatCard label="Pendiente de cobro" value={formatMoney(m.unpaid_amount)} icon={<Wallet size={17} />} accent="amber" />
            <StatCard label="Facturas vencidas" value={m.overdue_count} hint={formatMoney(m.overdue_amount)} icon={<AlertTriangle size={17} />} accent="amber" />
            <StatCard label="Ticket medio" value={formatMoney(m.average_ticket)} icon={<Receipt size={17} />} accent="neutral" />
            <StatCard label="Conversión" value={percent(m.conversion_rate)} icon={<BadgePercent size={17} />} accent="green" />
          </section>

          <Section title="Prioridades">
            {briefing.priorities.length === 0 ? (
              <NoData />
            ) : (
              <ul className="divide-y divide-[#E3E2EC]">
                {briefing.priorities.map((p, i) => (
                  <PriorityRow key={i} priority={p} />
                ))}
              </ul>
            )}
          </Section>

          <Section title="Acciones propuestas">
            {actions ? <ProposedActions actions={actions} today={today} /> : <NoData>No se pudieron cargar las acciones propuestas.</NoData>}
          </Section>

          <Section title="Cambios desde el último briefing">
            <LinkedItems items={briefing.changes} empty="Sin cambios destacados." />
          </Section>

          <Section title="Riesgos">
            {briefing.risks.length === 0 ? (
              <NoData />
            ) : (
              <ul className="divide-y divide-[#E3E2EC]">
                {briefing.risks.map((r, i) => (
                  <li key={i} className="py-3">
                    <PriorityLabel level={r.severity} />
                    <p className="mt-1 text-xs font-bold text-[#111116]">{r.title}</p>
                    <p className="text-xs text-[#55545F]">{r.description}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Oportunidades">
            <LinkedItems items={briefing.opportunities} />
          </Section>

          <Section title="Resultados positivos">
            {briefing.wins.length === 0 ? (
              <NoData />
            ) : (
              <ul className="divide-y divide-[#E3E2EC]">
                {briefing.wins.map((w, i) => (
                  <li key={i} className="flex items-start gap-3 py-3">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success-700" aria-hidden="true" />
                    <span>
                      <span className="block text-xs font-bold text-[#111116]">{w.title}</span>
                      <span className="block text-xs text-[#55545F]">{w.description}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}

      <Section title="Histórico">
        {history.length === 0 ? (
          <NoData>Todavía no hay briefings de los últimos 7 días.</NoData>
        ) : (
          <ul className="divide-y divide-[#E3E2EC]">
            {history.map((h) => (
              <li key={h.briefing_date}>
                <Link
                  href={`/sales/ai-briefing?date=${h.briefing_date}`}
                  aria-current={h.briefing_date === briefing?.briefing_date ? "page" : undefined}
                  className="flex items-center gap-3 py-3 hover:opacity-75 aria-[current=page]:font-bold"
                >
                  <span className="w-24 shrink-0 text-xs font-bold text-[#111116]">{dayLabel(h.briefing_date, today)}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-[#55545F]">{h.headline}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

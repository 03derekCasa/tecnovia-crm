import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Banknote, Building2, CalendarCheck, FileText, Mail, Phone, Receipt, UserRound, Wallet } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { SectionTabs } from "@/components/navigation/section-tabs";
import { StatusBadge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/card";
import { formatMoney } from "@/lib/sales/money";
import { isUuid, singleParam } from "@/lib/sales/params";
import { requireSalesPermission } from "@/lib/sales/permissions";
import {
  INVOICE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  QUOTE_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  effectiveInvoiceStatus,
  effectiveQuoteStatus,
  formatDocumentDate,
  madridToday,
} from "@/lib/sales/status";
import { getCustomerSales, type CustomerKind } from "@/lib/services/sales/customers";

type Param = string | string[] | undefined;

const TABS = [
  { id: "resumen", label: "Resumen" },
  { id: "oportunidades", label: "Oportunidades", requires: "isAdmin" },
  { id: "presupuestos", label: "Presupuestos" },
  { id: "pedidos", label: "Pedidos" },
  { id: "facturas", label: "Facturas", requires: "canManageInvoices" },
  { id: "pagos", label: "Pagos", requires: "canManageInvoices" },
  { id: "notas", label: "Notas" },
] as const;

const KINDS: readonly CustomerKind[] = ["contact", "company"];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="crm-card overflow-hidden rounded-2xl">
      <div className="border-b border-line-soft px-5 py-3.5"><h3 className="text-xs font-bold text-ink">{title}</h3></div>
      {children}
    </section>
  );
}

function Empty({ title, description }: { title: string; description: string }) {
  return (
    <div className="px-5 py-12 text-center">
      <p className="text-xs font-bold text-ink">{title}</p>
      <p className="mt-1 text-[10px] text-muted">{description}</p>
    </div>
  );
}

/** Compact table; `heads` entries starting with ">" are right aligned. */
function Table({ heads, children }: { heads: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left">
        <thead className="bg-card text-[9px] font-bold uppercase tracking-[.1em] text-muted">
          <tr>
            {heads.map((h) => (
              <th key={h} className={`px-4 py-3 first:px-5 last:px-5 ${h.startsWith(">") ? "text-right" : ""}`}>{h.replace(/^>/, "")}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">{children}</tbody>
      </table>
    </div>
  );
}

// Cells that switch text colour start from cellBox so only one text colour class applies.
const cellBox = "px-4 py-3 text-xs first:px-5 last:px-5";
const cell = `${cellBox} text-secondary`;
const numberCell = `${cell} text-right tabular-nums`;
const linkCell = "px-4 py-3 text-xs font-bold text-ink first:px-5";

export default async function CustomerRecordPage(
  props: {
    params: Promise<{ kind: string; id: string }>;
    searchParams: Promise<{ tab?: Param }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const kind = KINDS.find((k) => k === params.kind);
  if (!kind || !isUuid(params.id)) notFound();
  const { permissions } = await requireSalesPermission();
  const record = await getCustomerSales(kind, params.id);
  if (!record) notFound();

  const { customer, stats, opportunities, quotes, orders, invoices, payments, notes } = record;
  const tabs = TABS.filter((t) => !("requires" in t) || permissions[t.requires]);
  const tab = tabs.find((t) => t.id === singleParam(searchParams.tab))?.id ?? "resumen";
  const today = madridToday();
  const base = `/sales/customers/${kind}/${customer.id}`;
  const ordered = stats.basis === "orders";
  const counts: Record<string, number> = {
    oportunidades: opportunities.length,
    presupuestos: quotes.length,
    pedidos: orders.length,
    facturas: invoices.length,
    pagos: payments.length,
    notas: notes.length,
  };

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Clientes", href: "/sales/customers" }, { label: customer.name }]} />

      <section className="crm-card overflow-hidden rounded-2xl">
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-700">{kind === "company" ? <Building2 size={23} /> : <UserRound size={23} />}</span>
              <div>
                <p className="crm-kicker">Ficha comercial · {kind === "company" ? "Empresa" : "Contacto"}</p>
                <h2 className="mt-1 text-xl font-bold tracking-[-.035em] text-ink">{customer.name}</h2>
                {customer.subtitle && <p className="mt-1 text-xs text-secondary">{customer.subtitle}</p>}
              </div>
            </div>
            {permissions.isAdmin && (
              <Link href={`/${kind === "company" ? "companies" : "contacts"}/${customer.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-line-strong bg-white px-3.5 text-xs font-bold text-secondary hover:bg-card">
                Ver ficha de {kind === "company" ? "empresa" : "contacto"}
              </Link>
            )}
          </div>
        </div>
        <SectionTabs
          items={tabs.map((t) => ({
            label: t.id in counts ? `${t.label} (${counts[t.id]})` : t.label,
            href: `${base}?tab=${t.id}`,
            active: t.id === tab,
          }))}
        />
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label={ordered ? "Total pedido" : "Total vendido"} value={formatMoney(stats.totalSold)} icon={<Banknote size={17} />} accent="blue" />
        {stats.pendingCollection !== null && <StatCard label="Pendiente de cobro" value={formatMoney(stats.pendingCollection)} icon={<Wallet size={17} />} accent="amber" />}
        <StatCard label="Presupuestos abiertos" value={stats.openQuotes} icon={<FileText size={17} />} />
        <StatCard label="Última compra" value={stats.lastPurchase ? formatDocumentDate(stats.lastPurchase) : "—"} icon={<CalendarCheck size={17} />} />
        <StatCard label="Ticket medio" value={formatMoney(stats.averageTicket)} icon={<Receipt size={17} />} />
      </div>

      {tab === "resumen" && (
        <Section title="Datos del cliente">
          <dl className="grid grid-cols-1 gap-4 p-5 text-xs sm:grid-cols-2">
            <div className="flex gap-3"><Mail size={15} className="mt-0.5 text-muted" /><div><dt className="text-[10px] text-muted">Email</dt><dd className="font-medium text-secondary">{customer.email || "—"}</dd></div></div>
            <div className="flex gap-3"><Phone size={15} className="mt-0.5 text-muted" /><div><dt className="text-[10px] text-muted">Teléfono</dt><dd className="font-medium text-secondary">{customer.phone || "—"}</dd></div></div>
            {kind === "company" ? (
              <>
                <div><dt className="text-[10px] text-muted">NIF</dt><dd className="font-medium text-secondary">{customer.taxId || "—"}</dd></div>
                <div><dt className="text-[10px] text-muted">Contactos incluidos</dt><dd className="font-medium text-secondary">{customer.contactCount}</dd></div>
              </>
            ) : (
              <div>
                <dt className="text-[10px] text-muted">Empresa</dt>
                <dd className="font-medium text-secondary">
                  {customer.company ? <Link href={`/sales/customers/company/${customer.company.id}`} className="hover:underline">{customer.company.name}</Link> : "—"}
                </dd>
              </div>
            )}
          </dl>
          <p className="border-t border-line-soft px-5 py-3 text-[10px] text-muted">
            {kind === "company" ? "Las cifras incluyen los documentos de la empresa y los de sus contactos." : "Las cifras incluyen solo los documentos de este contacto."}
          </p>
        </Section>
      )}

      {tab === "oportunidades" && (
        <Section title="Oportunidades">
          {opportunities.length === 0 ? (
            <Empty title="Sin oportunidades" description="Las oportunidades vinculadas a este cliente aparecerán aquí." />
          ) : (
            <Table heads={["Oportunidad", "Etapa", "Cierre previsto", ">Valor"]}>
              {opportunities.map((o) => (
                <tr key={o.id} className="crm-table-row">
                  <td className={linkCell}><Link href="/opportunities" className="hover:underline">{o.title}</Link></td>
                  <td className={cell}><StatusBadge status={o.stage} /></td>
                  <td className={`${cell} tabular-nums`}>{o.expected_close_date ? formatDocumentDate(o.expected_close_date) : "—"}</td>
                  <td className={numberCell}>{formatMoney(o.value, o.currency)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}

      {tab === "presupuestos" && (
        <Section title="Presupuestos">
          {quotes.length === 0 ? (
            <Empty title="Sin presupuestos" description="Los presupuestos de este cliente aparecerán aquí." />
          ) : (
            <Table heads={["Número", "Fecha", "Válido hasta", ">Total", "Estado"]}>
              {quotes.map((quote) => {
                const status = effectiveQuoteStatus(quote, today);
                return (
                  <tr key={quote.id} className="crm-table-row">
                    <td className={linkCell}><Link href={`/sales/quotes/${quote.id}`} className="hover:underline">{quote.number}</Link></td>
                    <td className={`${cell} tabular-nums`}>{formatDocumentDate(quote.quote_date)}</td>
                    <td className={`${cell} tabular-nums`}>{formatDocumentDate(quote.valid_until)}</td>
                    <td className={numberCell}>{formatMoney(quote.total, quote.currency)}</td>
                    <td className={cell}><StatusBadge status={status} label={QUOTE_STATUS_LABELS[status]} /></td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Section>
      )}

      {tab === "pedidos" && (
        <Section title="Pedidos">
          {orders.length === 0 ? (
            <Empty title="Sin pedidos" description="Los pedidos nacen de un presupuesto aceptado." />
          ) : (
            <Table heads={["Número", "Fecha", ">Total", "Estado"]}>
              {orders.map((order) => (
                <tr key={order.id} className="crm-table-row">
                  <td className={linkCell}><Link href={`/sales/orders/${order.id}`} className="hover:underline">{order.number}</Link></td>
                  <td className={`${cell} tabular-nums`}>{formatDocumentDate(order.order_date)}</td>
                  <td className={numberCell}>{formatMoney(order.total, order.currency)}</td>
                  <td className={cell}><StatusBadge status={order.status} label={ORDER_STATUS_LABELS[order.status]} /></td>
                </tr>
              ))}
            </Table>
          )}
        </Section>
      )}

      {tab === "facturas" && (
        <Section title="Facturas">
          {invoices.length === 0 ? (
            <Empty title="Sin facturas" description="Las facturas se emiten desde los pedidos de este cliente." />
          ) : (
            <Table heads={["Número", "Emisión", "Vencimiento", ">Total", ">Pendiente", "Estado"]}>
              {invoices.map((invoice) => {
                const status = effectiveInvoiceStatus(invoice, today);
                const pending = invoice.status === "CANCELLED" ? 0 : invoice.amount_due;
                return (
                  <tr key={invoice.id} className="crm-table-row">
                    <td className={linkCell}><Link href={`/sales/invoices/${invoice.id}`} className="hover:underline">{invoice.number}</Link></td>
                    <td className={`${cell} tabular-nums`}>{formatDocumentDate(invoice.issue_date)}</td>
                    <td className={`${cellBox} tabular-nums ${status === "OVERDUE" ? "font-bold text-clay-700" : "text-secondary"}`}>{formatDocumentDate(invoice.due_date)}</td>
                    <td className={numberCell}>{formatMoney(invoice.total, invoice.currency)}</td>
                    <td className={`${cellBox} text-right tabular-nums ${pending > 0 ? "font-bold text-secondary" : "text-muted"}`}>{formatMoney(pending, invoice.currency)}</td>
                    <td className={cell}><StatusBadge status={status} label={INVOICE_STATUS_LABELS[status]} /></td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Section>
      )}

      {tab === "pagos" && (
        <Section title="Pagos">
          {payments.length === 0 ? (
            <Empty title="Sin pagos" description="Los cobros registrados sobre las facturas de este cliente aparecerán aquí." />
          ) : (
            <Table heads={["Fecha", "Factura", "Método", ">Importe"]}>
              {payments.map((payment) => {
                const voided = Boolean(payment.voided_at);
                return (
                  <tr key={payment.id} className="crm-table-row">
                    <td className={`${cellBox} tabular-nums ${voided ? "text-muted line-through" : "text-secondary"}`}>{formatDocumentDate(payment.payment_date)}</td>
                    <td className={linkCell}><Link href={`/sales/invoices/${payment.invoice.id}`} className="hover:underline">{payment.invoice.number}</Link></td>
                    <td className={`${cellBox} ${voided ? "text-muted line-through" : "text-secondary"}`}>{PAYMENT_METHOD_LABELS[payment.payment_method]}</td>
                    <td className={numberCell}>
                      <span className="inline-flex items-center gap-2">
                        {voided && <StatusBadge status="CANCELLED" label="Anulado" />}
                        <span className={`font-bold ${voided ? "text-muted line-through" : "text-ink"}`}>{formatMoney(payment.amount, payment.invoice.currency)}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Section>
      )}

      {tab === "notas" && (
        <Section title="Notas">
          {notes.length === 0 ? (
            <Empty title="Sin notas" description="Las notas internas del cliente y de sus oportunidades aparecerán aquí." />
          ) : (
            <ul className="divide-y divide-line-soft">
              {notes.map((note, index) => (
                <li key={index} className="px-5 py-4">
                  <p className="text-[10px] font-bold text-muted">{note.href ? <Link href={note.href} className="hover:underline">{note.source}</Link> : note.source}</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-secondary">{note.text}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}

import Decimal from "decimal.js";
import { isInternalPath } from "@/lib/ai/briefing-view";
import { toMoneyString } from "@/lib/sales/money";
import { formatDocumentDate, isReceivableInvoice } from "@/lib/sales/status";

export type AttentionItem = {
  kind:
    | "OVERDUE_INVOICE"
    | "TASK_DUE"
    | "PARTIAL_INVOICE"
    | "QUOTE_EXPIRING"
    | "QUOTE_EXPIRED"
    | "ORDER_TO_INVOICE"
    | "OPPORTUNITY_WITHOUT_QUOTE"
    | "CUSTOMER_PENDING";
  label: string;
  detail: string;
  amount?: string;
  href: string;
  severity: "clay" | "attention" | "neutral";
};

type CustomerKeys = { contact_id?: string | null; company_id?: string | null };

export type AttentionSources = {
  invoices: (CustomerKeys & { id: string; number: string; customer_name: string | null; status: string; due_date: string; amount_due: number | string })[];
  quotes: (CustomerKeys & { id: string; number: string; customer_name: string | null; valid_until: string; total: number | string })[];
  orders: (CustomerKeys & {
    id: string;
    number: string;
    customer_name: string | null;
    sales_order_lines: { quantity: number | string; quantity_invoiced: number | string }[];
  })[];
  opportunities: { id: string; title: string; request_id: string | null; value: number | string }[];
  /** Open follow-up tasks due today or earlier (admin only). */
  tasks: { id: string; title: string; due_date: string; url: string | null }[];
};

export const PENDING_PATH = "/sales/pending";

/** A task links to its record; tasks without an in-app record url link to the pending list. */
export const taskHref = (url: string | null): string => (isInternalPath(url) ? url : PENDING_PATH);

/** True when some order line still has quantity to invoice. */
export const hasQuantityToInvoice = (lines: { quantity: number | string; quantity_invoiced: number | string }[]) =>
  lines.some((l) => new Decimal(l.quantity).gt(l.quantity_invoiced));

/** Customers with at least this many pending documents get their own item. */
const PENDING_DOCUMENTS_THRESHOLD = 2;
const who = (name: string | null) => name ?? "Sin cliente";

/**
 * Items in priority order: overdue invoices, follow-up tasks due today or earlier, partially paid, quotes expiring within 7 days, expired quotes,
 * orders still to invoice, opportunities without a quote, customers with several pending documents. Sources are already filtered by status; this applies
 * the date rules against `today` / `soon` (YYYY-MM-DD) so a record never appears in two groups.
 */
export function buildAttentionItems(s: AttentionSources, today: string, soon: string): AttentionItem[] {
  const unpaid = s.invoices.filter((i) => isReceivableInvoice(i.status));
  const overdue = unpaid.filter((i) => i.due_date < today);
  const partial = unpaid.filter((i) => i.status === "PARTIALLY_PAID" && i.due_date >= today);
  const expiring = s.quotes.filter((q) => q.valid_until >= today && q.valid_until <= soon);
  const expired = s.quotes.filter((q) => q.valid_until < today);
  const toInvoice = s.orders.filter((o) => hasQuantityToInvoice(o.sales_order_lines));

  const openQuotes = s.quotes.filter((q) => q.valid_until >= today);

  // Pending documents per customer: open quotes, orders to invoice and unpaid invoices. Like the customer list, a
  // document with both a contact and a company counts for each, so a record's count matches what it shows.
  const customers = new Map<string, { name: string | null; kind: "contact" | "company"; id: string; count: number }>();
  const addTo = (kind: "contact" | "company", id: string, name: string | null) => {
    const entry = customers.get(`${kind}:${id}`) ?? { name, kind, id, count: 0 };
    entry.count += 1;
    customers.set(`${kind}:${id}`, entry);
  };
  for (const d of [...openQuotes, ...toInvoice, ...unpaid]) {
    if (d.contact_id) addTo("contact", d.contact_id, d.customer_name);
    if (d.company_id) addTo("company", d.company_id, d.customer_name);
  }
  const pendingCustomers = [...customers.values()]
    .filter((c) => c.count >= PENDING_DOCUMENTS_THRESHOLD)
    .sort((a, b) => b.count - a.count);

  return [
    ...overdue.map((i): AttentionItem => ({
      kind: "OVERDUE_INVOICE",
      label: `Factura ${i.number} vencida`,
      detail: `${who(i.customer_name)} · venció el ${formatDocumentDate(i.due_date)}`,
      amount: toMoneyString(i.amount_due),
      href: `/sales/invoices/${i.id}`,
      severity: "clay",
    })),
    ...s.tasks.map((t): AttentionItem => ({
      kind: "TASK_DUE",
      label: `Tarea: ${t.title}`,
      detail: t.due_date < today ? `Venció el ${formatDocumentDate(t.due_date)}` : "Vence hoy",
      href: taskHref(t.url),
      severity: t.due_date < today ? "clay" : "attention",
    })),
    ...partial.map((i): AttentionItem => ({
      kind: "PARTIAL_INVOICE",
      label: `Factura ${i.number} pagada parcialmente`,
      detail: `${who(i.customer_name)} · vence el ${formatDocumentDate(i.due_date)}`,
      amount: toMoneyString(i.amount_due),
      href: `/sales/invoices/${i.id}`,
      severity: "attention",
    })),
    ...expiring.map((q): AttentionItem => ({
      kind: "QUOTE_EXPIRING",
      label: `Presupuesto ${q.number} caduca pronto`,
      detail: `${who(q.customer_name)} · válido hasta el ${formatDocumentDate(q.valid_until)}`,
      amount: toMoneyString(q.total),
      href: `/sales/quotes/${q.id}`,
      severity: "attention",
    })),
    ...expired.map((q): AttentionItem => ({
      kind: "QUOTE_EXPIRED",
      label: `Presupuesto ${q.number} caducado`,
      detail: `${who(q.customer_name)} · caducó el ${formatDocumentDate(q.valid_until)}`,
      amount: toMoneyString(q.total),
      href: `/sales/quotes/${q.id}`,
      severity: "clay",
    })),
    ...toInvoice.map((o): AttentionItem => ({
      kind: "ORDER_TO_INVOICE",
      label: `Pedido ${o.number} pendiente de facturar`,
      detail: who(o.customer_name),
      href: `/sales/orders/${o.id}`,
      severity: "neutral",
    })),
    ...s.opportunities.map((o): AttentionItem => ({
      kind: "OPPORTUNITY_WITHOUT_QUOTE",
      label: `Oportunidad sin presupuesto: ${o.title}`,
      detail: "Todavía no se ha preparado ningún presupuesto",
      amount: toMoneyString(o.value),
      href: o.request_id ? `/requests/${o.request_id}` : "/opportunities",
      severity: "neutral",
    })),
    ...pendingCustomers.map((c): AttentionItem => ({
      kind: "CUSTOMER_PENDING",
      label: `Cliente ${who(c.name)}`,
      detail: `${c.count} documentos pendientes`,
      href: `/sales/customers/${c.kind}/${c.id}`,
      severity: "neutral",
    })),
  ];
}

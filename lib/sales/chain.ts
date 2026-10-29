import { INVOICE_STATUS_LABELS, ORDER_STATUS_LABELS, effectiveInvoiceStatus, madridToday } from "@/lib/sales/status";
import type { InvoiceStatus, SalesOrderStatus } from "@/lib/sales/types";

export type ChainDocument = { number: string; href?: string; status?: string; statusLabel?: string };

/**
 * One level of the traceability chain Solicitud > Oportunidad > Presupuesto > Pedido > Facturas.
 * - linked: readable documents (with link/status when known)
 * - present: a link exists but the user cannot read it ("Vinculada")
 * - missing: readable and there is no document yet ("Sin pedido")
 * - unavailable: the user cannot know whether it exists ("No disponible")
 */
export type ChainLevel =
  | { label: string; state: "linked"; documents: ChainDocument[] }
  | { label: string; state: "present" | "unavailable" }
  | { label: string; state: "missing"; missingText: string };

type ReadableOpportunity = { title: string; request_id: string | null; request_subject: string | null };

/** Solicitud + Oportunidad levels. Opportunities (and their requests) are readable by admins only. */
export function opportunityLevels(opportunityId: string | null, opportunity: ReadableOpportunity | null): ChainLevel[] {
  if (opportunity) {
    const opportunityHref = opportunity.request_id ? `/requests/${opportunity.request_id}` : "/opportunities";
    return [
      opportunity.request_id
        ? { label: "Solicitud", state: "linked", documents: [{ number: opportunity.request_subject || "Solicitud", href: `/requests/${opportunity.request_id}` }] }
        : { label: "Solicitud", state: "missing", missingText: "Sin solicitud" },
      { label: "Oportunidad", state: "linked", documents: [{ number: opportunity.title, href: opportunityHref }] },
    ];
  }
  if (opportunityId) {
    // Linked but hidden by RLS: whether that opportunity has a request cannot be known.
    return [
      { label: "Solicitud", state: "unavailable" },
      { label: "Oportunidad", state: "present" },
    ];
  }
  return [
    { label: "Solicitud", state: "missing", missingText: "Sin solicitud" },
    { label: "Oportunidad", state: "missing", missingText: "Sin oportunidad" },
  ];
}

/** `quote` is null when RLS hides it; every order comes from a quote, so it is still "present". */
export function quoteLevel(quote: { id: string; number: string } | null): ChainLevel {
  return quote
    ? { label: "Presupuesto", state: "linked", documents: [{ number: quote.number, href: `/sales/quotes/${quote.id}` }] }
    : { label: "Presupuesto", state: "present" };
}

export function orderLevel(order: { id: string; number: string; status: SalesOrderStatus } | null): ChainLevel {
  return order
    ? { label: "Pedido", state: "linked", documents: [{ number: order.number, href: `/sales/orders/${order.id}`, status: order.status, statusLabel: ORDER_STATUS_LABELS[order.status] }] }
    : { label: "Pedido", state: "missing", missingText: "Sin pedido" };
}

/** `invoices` is null when the user cannot manage invoices. */
export function invoicesLevel(
  invoices: { id: string; number: string; status: InvoiceStatus; due_date: string }[] | null,
  today: string = madridToday(),
): ChainLevel {
  if (invoices === null) return { label: "Facturas", state: "unavailable" };
  if (invoices.length === 0) return { label: "Facturas", state: "missing", missingText: "Sin factura" };
  return {
    label: "Facturas",
    state: "linked",
    documents: invoices.map((i) => {
      const status = effectiveInvoiceStatus(i, today);
      return { number: i.number, href: `/sales/invoices/${i.id}`, status, statusLabel: INVOICE_STATUS_LABELS[status] };
    }),
  };
}

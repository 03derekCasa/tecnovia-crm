import { addDays, format, parseISO } from "date-fns";
import type { InvoiceStatus, PaymentMethod, QuoteStatus, SalesOrderStatus } from "@/lib/sales/types";

/** Business date (YYYY-MM-DD) in Europe/Madrid, matching `sales_today()` in SQL. */
export function madridToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Calendar date `days` after `isoDate` (YYYY-MM-DD in, YYYY-MM-DD out). */
export function addDaysToDate(isoDate: string, days: number): string {
  return format(addDays(parseISO(isoDate), days), "yyyy-MM-dd");
}

/** Document date (YYYY-MM-DD) as shown in lists and records: 28/10/2026. */
export function formatDocumentDate(isoDate: string): string {
  return format(parseISO(isoDate), "dd/MM/yyyy");
}

/** Orders in these states can still have quantity left to invoice (DRAFT is never stored). */
export const INVOICEABLE_ORDER_STATUSES: readonly SalesOrderStatus[] = ["CONFIRMED", "PROCESSING", "READY", "DELIVERED", "PARTIALLY_INVOICED"];

/** Issued invoices still waiting for (part of) their payment; past their due date they show as OVERDUE. */
export const RECEIVABLE_INVOICE_STATUSES: readonly InvoiceStatus[] = ["ISSUED", "PARTIALLY_PAID"];

export const isReceivableInvoice = (status: string): boolean => (RECEIVABLE_INVOICE_STATUSES as readonly string[]).includes(status);

/** PostgREST `or` filter for open quotes: drafts, and sent quotes still valid on `today` (YYYY-MM-DD). */
export const openQuotesFilter = (today: string): string => `status.eq.DRAFT,and(status.eq.SENT,valid_until.gte.${today})`;

export function effectiveQuoteStatus(
  q: { status: QuoteStatus; valid_until: string },
  today: string = madridToday(),
): QuoteStatus {
  return q.status === "SENT" && q.valid_until < today ? "EXPIRED" : q.status;
}

export function effectiveInvoiceStatus(
  i: { status: InvoiceStatus; due_date: string },
  today: string = madridToday(),
): InvoiceStatus {
  return isReceivableInvoice(i.status) && i.due_date < today ? "OVERDUE" : i.status;
}

/** Tracked products at or below their minimum stock. */
export function isLowStock(p: { track_stock: boolean; stock_quantity: number; minimum_stock: number }): boolean {
  return p.track_stock && p.stock_quantity <= p.minimum_stock;
}

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  DRAFT: "Borrador",
  SENT: "Enviado",
  ACCEPTED: "Aceptado",
  REJECTED: "Rechazado",
  EXPIRED: "Caducado",
  CANCELLED: "Cancelado",
};

export const ORDER_STATUS_LABELS: Record<SalesOrderStatus, string> = {
  DRAFT: "Borrador",
  CONFIRMED: "Confirmado",
  PROCESSING: "En preparación",
  READY: "Listo",
  DELIVERED: "Entregado",
  PARTIALLY_INVOICED: "Facturado parcialmente",
  INVOICED: "Facturado",
  CANCELLED: "Cancelado",
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  DRAFT: "Borrador",
  ISSUED: "Emitida",
  PARTIALLY_PAID: "Pagada parcialmente",
  PAID: "Pagada",
  OVERDUE: "Vencida",
  CANCELLED: "Cancelada",
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
  OTHER: "Otro",
};

const ORDER_STEPS: SalesOrderStatus[] = ["CONFIRMED", "PROCESSING", "READY", "DELIVERED"];

/**
 * Manual order transitions allowed by SQL `set_order_status` (cancellation is a separate action):
 * forward-only along CONFIRMED > PROCESSING > READY > DELIVERED (steps may be skipped); once invoicing
 * started only the delivery can still be recorded.
 */
export function nextOrderStatuses(status: SalesOrderStatus, deliveredAt?: string | null): SalesOrderStatus[] {
  if (status === "PARTIALLY_INVOICED" || status === "INVOICED") return deliveredAt ? [] : ["DELIVERED"];
  // Orders are created CONFIRMED and SQL never accepts CONFIRMED as a target.
  if (status === "CANCELLED" || status === "DRAFT") return [];
  return ORDER_STEPS.slice(ORDER_STEPS.indexOf(status) + 1);
}

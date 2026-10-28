import Decimal from "decimal.js";
import { isReceivableInvoice } from "@/lib/sales/status";
import type { InvoiceStatus, QuoteStatus, SalesOrderStatus } from "@/lib/sales/types";

export type CustomerStats = {
  /** Invoiced total for invoice managers, ordered total otherwise (see `basis`). */
  totalSold: string;
  /** Null when the user cannot read invoices. */
  pendingCollection: string | null;
  openQuotes: number;
  lastPurchase: string | null;
  averageTicket: string;
  basis: "invoices" | "orders";
};

export type CustomerStatsInput = {
  quotes: { status: QuoteStatus; valid_until: string }[];
  orders: { status: SalesOrderStatus; total: number; order_date: string }[];
  /** Null when the user cannot read invoices (only invoice managers can). */
  invoices: { status: InvoiceStatus; total: number; amount_due: number; issue_date: string }[] | null;
};

/** Sums with Decimal. Cancelled documents never count; invoice managers are measured on invoices, others on orders. */
export function computeCustomerStats({ quotes, orders, invoices }: CustomerStatsInput, today: string): CustomerStats {
  const documents = invoices
    ? invoices.filter((i) => i.status !== "CANCELLED").map((i) => ({ total: i.total, date: i.issue_date }))
    : orders.filter((o) => o.status !== "CANCELLED").map((o) => ({ total: o.total, date: o.order_date }));
  const totalSold = documents.reduce((sum, d) => sum.plus(d.total), new Decimal(0));
  const pending = invoices
    ?.filter((i) => isReceivableInvoice(i.status))
    .reduce((sum, i) => sum.plus(i.amount_due), new Decimal(0));
  return {
    totalSold: totalSold.toFixed(2),
    pendingCollection: pending ? pending.toFixed(2) : null,
    // Same definition as the "Abiertos" quote filter: drafts and sent quotes still valid.
    openQuotes: quotes.filter((q) => q.status === "DRAFT" || (q.status === "SENT" && q.valid_until >= today)).length,
    lastPurchase: documents.reduce<string | null>((latest, d) => (latest && latest >= d.date ? latest : d.date), null),
    averageTicket: documents.length ? totalSold.div(documents.length).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2) : "0.00",
    basis: invoices ? "invoices" : "orders",
  };
}

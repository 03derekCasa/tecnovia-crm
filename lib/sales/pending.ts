import Decimal from "decimal.js";
import { ENTITY_LINK_LABEL, isInternalPath } from "@/lib/ai/briefing-view";
import type { EntityType } from "@/lib/ai/schemas";
import { taskHref } from "@/lib/sales/attention";
import { dateParam, isUuid, singleParam } from "@/lib/sales/params";
import { parseDecimal, toMoneyString } from "@/lib/sales/money";
import {
  INVOICEABLE_ORDER_STATUSES,
  INVOICE_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  QUOTE_STATUS_LABELS,
  RECEIVABLE_INVOICE_STATUSES,
  formatDocumentDate,
} from "@/lib/sales/status";

export type PendingFilters = {
  salespersonId?: string;
  customer?: string;
  from?: string;
  to?: string;
  status?: string;
  minAmount?: string;
  maxAmount?: string;
};

export type PendingItem = {
  id: string;
  title: string;
  customer: string | null;
  /** One line with the relevant date ("Vence el 01/10/2026"). */
  detail: string;
  amount: string;
  href: string;
  /** What to do next ("Registrar cobro"); empty when there is no link to offer. */
  hint: string;
  /** Raw status for `StatusBadge`; null for records without one. */
  status: string | null;
};

export type PendingGroup = { count: number; total: string; items: PendingItem[] };

export type PendingGroupKey =
  | "quotesPending"
  | "ordersPending"
  | "toDeliver"
  | "toInvoice"
  | "invoicesToCollect"
  | "invoicesOverdue"
  | "opportunitiesWithoutQuote"
  | "followUpTasks";

export const MAX_PENDING_ITEMS = 20;
const MAX_CUSTOMER_LENGTH = 100;

/** Statuses a group can hold; a status filter empties the groups that cannot contain it. */
export const GROUP_STATUSES: Record<PendingGroupKey, readonly string[]> = {
  quotesPending: ["DRAFT", "SENT"],
  ordersPending: ["CONFIRMED", "PROCESSING", "READY"],
  /** Also the status list queried for the group: orders are created CONFIRMED and DRAFT is never persisted. */
  toDeliver: ["CONFIRMED", "PROCESSING", "READY", "PARTIALLY_INVOICED", "INVOICED"],
  toInvoice: INVOICEABLE_ORDER_STATUSES,
  invoicesToCollect: RECEIVABLE_INVOICE_STATUSES,
  invoicesOverdue: RECEIVABLE_INVOICE_STATUSES,
  opportunitiesWithoutQuote: [],
  followUpTasks: [],
};

const STATUS_LABELS: Record<string, string> = { ...QUOTE_STATUS_LABELS, ...ORDER_STATUS_LABELS, ...INVOICE_STATUS_LABELS };

/** Values offered by the Estado filter, in display order, with their labels. */
export const PENDING_STATUS_OPTIONS = [...new Set(Object.values(GROUP_STATUSES).flat())].map((value) => ({
  value,
  label: STATUS_LABELS[value] ?? value,
}));

type Param = string | string[] | undefined;

const amountParam = (value: Param): string | undefined => {
  const raw = singleParam(value)?.trim();
  const parsed = raw ? parseDecimal(raw) : null;
  return parsed !== null && new Decimal(parsed).gte(0) ? parsed : undefined;
};

/** URL search params -> validated filters; anything malformed is dropped. */
export function parsePendingFilters(sp: Record<string, Param>): PendingFilters {
  const salespersonId = singleParam(sp.salespersonId);
  const status = singleParam(sp.status);
  return {
    salespersonId: isUuid(salespersonId) ? salespersonId : undefined,
    customer: singleParam(sp.customer)?.trim().slice(0, MAX_CUSTOMER_LENGTH) || undefined,
    from: dateParam(sp.from),
    to: dateParam(sp.to),
    status: PENDING_STATUS_OPTIONS.find((o) => o.value === status)?.value,
    minAmount: amountParam(sp.minAmount),
    maxAmount: amountParam(sp.maxAmount),
  };
}

/** Keeps items whose displayed amount is within the (inclusive) bounds. */
export function filterByAmount(items: PendingItem[], min?: string, max?: string): PendingItem[] {
  return items.filter((i) => (!min || new Decimal(i.amount).gte(min)) && (!max || new Decimal(i.amount).lte(max)));
}

const MADRID_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Madrid",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Milliseconds Europe/Madrid is ahead of UTC at the given instant (3600000 in winter, 7200000 in summer). */
function madridOffsetMs(instant: number): number {
  const p: Record<string, number> = Object.fromEntries(MADRID_PARTS.formatToParts(new Date(instant)).map((x) => [x.type, Number(x.value)]));
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = p;
  return Date.UTC(year, month - 1, day, hour, minute, second) -Math.floor(instant / 1000) * 1000;
}

/** The UTC instant (ISO string) at which the Madrid calendar day `isoDate + addDays` starts. */
export function madridDayStartUtc(isoDate: string, addDays = 0): string {
  const [y = 0, m = 1, d = 1] = isoDate.split("-").map(Number);
  const localMidnight = Date.UTC(y, m - 1, d + addDays);
  // Two passes settle the offset even when the guess falls on the other side of a DST change.
  let instant = localMidnight - madridOffsetMs(localMidnight);
  instant = localMidnight - madridOffsetMs(instant);
  return new Date(instant).toISOString();
}

/** Count and exact total over every matching item; only the first (most urgent) ones are kept. */
export function summarizeItems(all: PendingItem[]): PendingGroup {
  return {
    count: all.length,
    total: all.reduce((sum, i) => sum.plus(i.amount), new Decimal(0)).toFixed(2),
    items: all.slice(0, MAX_PENDING_ITEMS),
  };
}

type DocumentRow = { id: string; number: string; customer_name: string | null; status: string };

export const quoteItem = (q: DocumentRow & { valid_until: string; total: number | string }): PendingItem => ({
  id: q.id,
  title: q.number,
  customer: q.customer_name,
  detail: `Válido hasta el ${formatDocumentDate(q.valid_until)}`,
  amount: toMoneyString(q.total),
  href: `/sales/quotes/${q.id}`,
  hint: q.status === "DRAFT" ? "Enviar al cliente" : "Hacer seguimiento",
  status: q.status,
});

export const orderItem = (
  o: DocumentRow & { order_date: string; total: number | string },
  hint: string,
  amount: number | string = o.total,
): PendingItem => ({
  id: o.id,
  title: o.number,
  customer: o.customer_name,
  detail: `Pedido del ${formatDocumentDate(o.order_date)}`,
  amount: toMoneyString(amount),
  href: `/sales/orders/${o.id}`,
  hint,
  status: o.status,
});

/** Value still to invoice: each line's remaining quantity valued pro rata, rounded to cents. */
export function remainingValue(lines: { quantity: number | string; quantity_invoiced: number | string; line_total: number | string }[]): string {
  return lines
    .reduce((sum, l) => {
      const quantity = new Decimal(l.quantity);
      if (quantity.lte(0)) return sum;
      const remaining = Decimal.max(0, quantity.minus(l.quantity_invoiced));
      return sum.plus(new Decimal(l.line_total).times(remaining).div(quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
    }, new Decimal(0))
    .toFixed(2);
}

export const invoiceItem = (
  i: DocumentRow & { due_date: string; amount_due: number | string },
  overdue: boolean,
): PendingItem => ({
  id: i.id,
  title: i.number,
  customer: i.customer_name,
  detail: `${overdue ? "Venció" : "Vence"} el ${formatDocumentDate(i.due_date)}`,
  amount: toMoneyString(i.amount_due),
  href: `/sales/invoices/${i.id}`,
  hint: overdue ? "Reclamar cobro" : "Registrar cobro",
  status: overdue ? "OVERDUE" : i.status,
});

export const opportunityItem = (o: { id: string; title: string; value: number | string }): PendingItem => ({
  id: o.id,
  title: o.title,
  customer: null,
  detail: "Todavía no se ha preparado ningún presupuesto",
  amount: toMoneyString(o.value),
  href: `/sales/quotes/new?opportunityId=${o.id}`,
  hint: "Crear presupuesto",
  status: null,
});

/** An open follow-up task; it has no amount, so it adds nothing to the group total. */
export const taskItem = (
  t: { id: string; title: string; due_date: string; url: string | null; entity_type: string | null },
  today: string,
): PendingItem => ({
  id: t.id,
  title: t.title,
  customer: null,
  detail: `${t.due_date < today ? "Venció" : "Vence"} el ${formatDocumentDate(t.due_date)}`,
  amount: "0.00",
  href: taskHref(t.url),
  hint: isInternalPath(t.url) ? (ENTITY_LINK_LABEL[t.entity_type as EntityType] ?? "Ver registro") : "",
  status: null,
});

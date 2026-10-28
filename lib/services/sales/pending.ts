import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { INVOICEABLE_ORDER_STATUSES, hasQuantityToInvoice } from "@/lib/sales/attention";
import {
  GROUP_STATUSES,
  invoiceItem,
  opportunityItem,
  orderItem,
  quoteItem,
  remainingValue,
  summarizeItems,
  type PendingFilters,
  type PendingGroup,
  type PendingGroupKey,
  type PendingItem,
} from "@/lib/sales/pending";
import { madridToday } from "@/lib/sales/status";
import { orIlike } from "@/lib/services/sales/search";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type { PendingFilters, PendingGroup, PendingItem };

export type PendingWork = Record<PendingGroupKey, PendingGroup>;

/** PostgREST caps a response (1000 rows by default); counts and totals are built from every page. */
const PAGE_SIZE = 1000;

// The Supabase client is untyped (`createServerClient<any>`), so query builders are `any`.
type Query = any;

async function fetchAll<T>(build: () => Query): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(dbErrorMessage(error));
    all.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE_SIZE) return all;
  }
}

/** Customer, document date and amount filters shared by every group. */
function applyCommon(query: Query, f: PendingFilters, columns: { date: string; amount: string; customer?: boolean }): Query {
  if (columns.customer !== false && f.customer) query = query.or(orIlike(["customer_name"], f.customer));
  if (f.from) query = query.gte(columns.date, f.from);
  if (f.to) query = query.lte(columns.date, columns.date === "created_at" ? `${f.to}T23:59:59.999` : f.to);
  if (f.minAmount) query = query.gte(columns.amount, f.minAmount);
  if (f.maxAmount) query = query.lte(columns.amount, f.maxAmount);
  return query;
}

const empty = (): PendingGroup => summarizeItems([]);

export async function getPendingWork(f: PendingFilters): Promise<PendingWork> {
  const { permissions } = await requireSalesPermission();
  const supabase = createServerSupabaseClient();
  const today = madridToday();
  // Sellers are already scoped by RLS; only admins choose a salesperson.
  const salespersonId = permissions.isAdmin ? f.salespersonId : undefined;

  /** Runs one group; a status filter the group cannot hold leaves it empty. */
  const group = async (key: PendingGroupKey, run: () => Promise<PendingItem[]>): Promise<PendingGroup> =>
    f.status && !GROUP_STATUSES[key].includes(f.status) ? empty() : summarizeItems(await run());

  const documents = (table: string, select: string, columns: { date: string; amount: string }): Query => {
    let query = supabase.from(table).select(select);
    if (salespersonId) query = query.eq("salesperson_id", salespersonId);
    if (f.status) query = query.eq("status", f.status);
    return applyCommon(query, f, columns);
  };

  const quotes = () =>
    fetchAll<Parameters<typeof quoteItem>[0]>(() =>
      documents("sales_quotes", "id, number, customer_name, status, valid_until, total", { date: "quote_date", amount: "total" })
        // A sent quote past its validity date is expired, not pending.
        .or(`status.eq.DRAFT,and(status.eq.SENT,valid_until.gte.${today})`)
        .order("valid_until")
        .order("id"),
    ).then((rows) => rows.map(quoteItem));

  const orders = (statuses: readonly string[], hint: string) =>
    fetchAll<Parameters<typeof orderItem>[0]>(() =>
      documents("sales_orders", "id, number, customer_name, status, order_date, total", { date: "order_date", amount: "total" })
        .in("status", statuses)
        .order("order_date")
        .order("id"),
    ).then((rows) => rows.map((o) => orderItem(o, hint)));

  const toDeliver = () =>
    fetchAll<Parameters<typeof orderItem>[0]>(() =>
      documents("sales_orders", "id, number, customer_name, status, order_date, total", { date: "order_date", amount: "total" })
        .is("delivered_at", null)
        .neq("status", "CANCELLED")
        .order("order_date")
        .order("id"),
    ).then((rows) => rows.map((o) => orderItem(o, "Marcar entregado")));

  const toInvoice = () =>
    fetchAll<Parameters<typeof orderItem>[0] & { sales_order_lines: Parameters<typeof remainingValue>[0] }>(() =>
      documents(
        "sales_orders",
        "id, number, customer_name, status, order_date, total, sales_order_lines(quantity, quantity_invoiced, line_total)",
        { date: "order_date", amount: "total" },
      )
        .in("status", INVOICEABLE_ORDER_STATUSES)
        .order("order_date")
        .order("id"),
    ).then((rows) =>
      rows
        .filter((o) => hasQuantityToInvoice(o.sales_order_lines))
        .map((o) => orderItem(o, "Crear factura", remainingValue(o.sales_order_lines))),
    );

  const invoices = (overdue: boolean) =>
    fetchAll<Parameters<typeof invoiceItem>[0]>(() => {
      const query = documents("invoices", "id, number, customer_name, status, due_date, amount_due", { date: "issue_date", amount: "amount_due" })
        .in("status", ["ISSUED", "PARTIALLY_PAID"]);
      return (overdue ? query.lt("due_date", today) : query.gte("due_date", today)).order("due_date").order("id");
    }).then((rows) => rows.map((i) => invoiceItem(i, overdue)));

  // Opportunities are admin-only (RLS) and carry no salesperson, customer name or status of these kinds,
  // so those filters cannot match them.
  const opportunities = () =>
    fetchAll<Parameters<typeof opportunityItem>[0]>(() =>
      applyCommon(
        // Left embed + is null = no quote at all, like the dashboard's attention list.
        supabase
          .from("opportunities")
          .select("id, title, value, sales_quotes!left(id)")
          .not("stage", "in", "(WON,LOST)")
          .is("sales_quotes", null),
        f,
        { date: "created_at", amount: "value", customer: false },
      )
        .order("created_at")
        .order("id"),
    ).then((rows) => rows.map(opportunityItem));
  const opportunitiesApply = permissions.isAdmin && !f.salespersonId && !f.customer && !f.status;

  const none = Promise.resolve(empty());
  const [quotesPending, ordersPending, toDeliverGroup, toInvoiceGroup, invoicesToCollect, invoicesOverdue, opportunitiesWithoutQuote] =
    await Promise.all([
      group("quotesPending", quotes),
      group("ordersPending", () => orders(GROUP_STATUSES.ordersPending, "Preparar pedido")),
      group("toDeliver", toDeliver),
      group("toInvoice", toInvoice),
      permissions.canManageInvoices ? group("invoicesToCollect", () => invoices(false)) : none,
      permissions.canManageInvoices ? group("invoicesOverdue", () => invoices(true)) : none,
      opportunitiesApply ? group("opportunitiesWithoutQuote", opportunities) : none,
    ]);

  return {
    quotesPending,
    ordersPending,
    toDeliver: toDeliverGroup,
    toInvoice: toInvoiceGroup,
    invoicesToCollect,
    invoicesOverdue,
    opportunitiesWithoutQuote,
  };
}

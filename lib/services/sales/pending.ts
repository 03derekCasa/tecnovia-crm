import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { hasQuantityToInvoice } from "@/lib/sales/attention";
import {
  GROUP_STATUSES,
  filterByAmount,
  invoiceItem,
  madridDayStartUtc,
  opportunityItem,
  orderItem,
  quoteItem,
  remainingValue,
  summarizeItems,
  taskItem,
  type PendingFilters,
  type PendingGroup,
  type PendingGroupKey,
  type PendingItem,
} from "@/lib/sales/pending";
import { INVOICEABLE_ORDER_STATUSES, RECEIVABLE_INVOICE_STATUSES, madridToday, openQuotesFilter } from "@/lib/sales/status";
import { fetchAllPages } from "@/lib/services/sales/fetch-all";
import { orIlike } from "@/lib/services/sales/search";
import { openTasksQuery, type OpenTask } from "@/lib/services/sales/tasks";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type { PendingFilters, PendingGroup, PendingItem };

export type PendingWork = Record<PendingGroupKey, PendingGroup>;

// The Supabase client is untyped (`createServerClient<any>`), so query builders are `any`.
type Query = any;

/** Customer, document date and amount filters shared by every group. */
function applyCommon(query: Query, f: PendingFilters, columns: { date: string; amount?: string; customer?: boolean }): Query {
  if (columns.customer !== false && f.customer) query = query.or(orIlike(["customer_name"], f.customer));
  // `created_at` is a timestamp: the Madrid days map to UTC instants, `to` exclusive at the next Madrid midnight.
  const timestamp = columns.date === "created_at";
  if (f.from) query = query.gte(columns.date, timestamp ? madridDayStartUtc(f.from) : f.from);
  if (f.to) query = timestamp ? query.lt(columns.date, madridDayStartUtc(f.to, 1)) : query.lte(columns.date, f.to);
  if (columns.amount && f.minAmount) query = query.gte(columns.amount, f.minAmount);
  if (columns.amount && f.maxAmount) query = query.lte(columns.amount, f.maxAmount);
  return query;
}

const empty = (): PendingGroup => summarizeItems([]);

export async function getPendingWork(f: PendingFilters): Promise<PendingWork> {
  const { permissions } = await requireSalesPermission();
  const supabase = await createServerSupabaseClient();
  const today = madridToday();
  // Sellers are already scoped by RLS; only admins choose a salesperson.
  const salespersonId = permissions.isAdmin ? f.salespersonId : undefined;

  /** Runs one group; a status filter the group cannot hold leaves it empty. */
  const group = async (key: PendingGroupKey, run: () => Promise<PendingItem[]>): Promise<PendingGroup> =>
    f.status && !GROUP_STATUSES[key].includes(f.status) ? empty() : summarizeItems(await run());

  const documents = (table: string, select: string, columns: { date: string; amount?: string }): Query => {
    let query = supabase.from(table).select(select);
    if (salespersonId) query = query.eq("salesperson_id", salespersonId);
    if (f.status) query = query.eq("status", f.status);
    return applyCommon(query, f, columns);
  };

  const quotes = () =>
    fetchAllPages<Parameters<typeof quoteItem>[0]>(() =>
      documents("sales_quotes", "id, number, customer_name, status, valid_until, total", { date: "quote_date", amount: "total" })
        // A sent quote past its validity date is expired, not pending.
        .or(openQuotesFilter(today))
        .order("valid_until")
        .order("id"),
    ).then((rows) => rows.map(quoteItem));

  const orders = (statuses: readonly string[], hint: string) =>
    fetchAllPages<Parameters<typeof orderItem>[0]>(() =>
      documents("sales_orders", "id, number, customer_name, status, order_date, total", { date: "order_date", amount: "total" })
        .in("status", statuses)
        .order("order_date")
        .order("id"),
    ).then((rows) => rows.map((o) => orderItem(o, hint)));

  const toDeliver = () =>
    fetchAllPages<Parameters<typeof orderItem>[0]>(() =>
      documents("sales_orders", "id, number, customer_name, status, order_date, total", { date: "order_date", amount: "total" })
        .in("status", GROUP_STATUSES.toDeliver)
        .is("delivered_at", null)
        .order("order_date")
        .order("id"),
    ).then((rows) => rows.map((o) => orderItem(o, "Marcar entregado")));

  const toInvoice = () =>
    fetchAllPages<Parameters<typeof orderItem>[0] & { sales_order_lines: Parameters<typeof remainingValue>[0] }>(() =>
      documents(
        "sales_orders",
        "id, number, customer_name, status, order_date, total, sales_order_lines(quantity, quantity_invoiced, line_total)",
        // No SQL amount filter: the amount shown is the unbilled value, filtered below.
        { date: "order_date" },
      )
        .in("status", INVOICEABLE_ORDER_STATUSES)
        .order("order_date")
        .order("id"),
    ).then((rows) =>
      filterByAmount(
        rows
          .filter((o) => hasQuantityToInvoice(o.sales_order_lines))
          .map((o) => orderItem(o, "Crear factura", remainingValue(o.sales_order_lines))),
        f.minAmount,
        f.maxAmount,
      ),
    );

  const invoices = (overdue: boolean) =>
    fetchAllPages<Parameters<typeof invoiceItem>[0]>(() => {
      const query = documents("invoices", "id, number, customer_name, status, due_date, amount_due", { date: "issue_date", amount: "amount_due" })
        .in("status", RECEIVABLE_INVOICE_STATUSES);
      return (overdue ? query.lt("due_date", today) : query.gte("due_date", today)).order("due_date").order("id");
    }).then((rows) => rows.map((i) => invoiceItem(i, overdue)));

  // Opportunities are admin-only (RLS). The salesperson is their owner (a profile, like `salespeople`); they
  // have no customer name or document status, so those filters cannot match them.
  const opportunities = () =>
    fetchAllPages<Parameters<typeof opportunityItem>[0]>(() => {
      const query = applyCommon(
        // Left embed + is null = no quote at all, like the dashboard's attention list.
        supabase
          .from("opportunities")
          .select("id, title, value, sales_quotes!left(id)")
          .not("stage", "in", "(WON,LOST)")
          .is("sales_quotes", null),
        f,
        { date: "created_at", amount: "value", customer: false },
      );
      return (salespersonId ? query.eq("owner_id", salespersonId) : query).order("created_at").order("id");
    }).then((rows) => rows.map(opportunityItem));
  const opportunitiesApply = permissions.isAdmin && !f.customer && !f.status;

  // Follow-up tasks are admin-only (RLS) and have no salesperson, customer, status or amount; the date range
  // applies to their due date.
  const tasks = () =>
    fetchAllPages<OpenTask>(() => applyCommon(openTasksQuery(supabase), f, { date: "due_date", customer: false })).then((rows) =>
      rows.map((t) => taskItem(t, today)),
    );
  const tasksApply = permissions.isAdmin && !salespersonId && !f.customer && !f.status && !f.minAmount && !f.maxAmount;

  const none = Promise.resolve(empty());
  const [quotesPending, ordersPending, toDeliverGroup, toInvoiceGroup, invoicesToCollect, invoicesOverdue, opportunitiesWithoutQuote, followUpTasks] =
    await Promise.all([
      group("quotesPending", quotes),
      group("ordersPending", () => orders(GROUP_STATUSES.ordersPending, "Preparar pedido")),
      group("toDeliver", toDeliver),
      group("toInvoice", toInvoice),
      permissions.canManageInvoices ? group("invoicesToCollect", () => invoices(false)) : none,
      permissions.canManageInvoices ? group("invoicesOverdue", () => invoices(true)) : none,
      opportunitiesApply ? group("opportunitiesWithoutQuote", opportunities) : none,
      tasksApply ? group("followUpTasks", tasks) : none,
    ]);

  return {
    quotesPending,
    ordersPending,
    toDeliver: toDeliverGroup,
    toInvoice: toInvoiceGroup,
    invoicesToCollect,
    invoicesOverdue,
    opportunitiesWithoutQuote,
    followUpTasks,
  };
}

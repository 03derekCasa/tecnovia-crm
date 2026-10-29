import "server-only";
import { requireSalesPermission, type SalesPermissions } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { INVOICEABLE_ORDER_STATUSES, RECEIVABLE_INVOICE_STATUSES, addDaysToDate, madridToday } from "@/lib/sales/status";
import { buildAttentionItems, type AttentionItem, type AttentionSources } from "@/lib/sales/attention";
import { normalizeSalesReport, type SalesReport } from "@/lib/sales/report";
import { openTasksQuery } from "@/lib/services/sales/tasks";
import { createServerSupabaseClient, type Db } from "@/lib/supabase/server";

export type { SalesReport, AttentionItem };

const EXPIRING_DAYS = 7;
/** Rows read per source; the merged list is cut to `limit` afterwards, in priority order. */
const SOURCE_LIMIT = 100;

type Result<T> = { data: T[] | null; error: { message: string } | null };

export function rows<T>(r: Result<T> | null): T[] {
  if (!r) return [];
  if (r.error) throw new Error(dbErrorMessage(r.error));
  return r.data ?? [];
}

export async function fetchSalesReport(supabase: Db): Promise<SalesReport> {
  // The RPC scopes data by permission: no invoice figures without invoice permission, own records for sellers.
  const { data, error } = await supabase.rpc("sales_report", { p_months: 12 });
  if (error) throw new Error(dbErrorMessage(error));
  return normalizeSalesReport(data);
}

export async function getSalesReport(): Promise<SalesReport> {
  await requireSalesPermission();
  return fetchSalesReport(await createServerSupabaseClient());
}

export async function getAttentionItems(limit = 10): Promise<AttentionItem[]> {
  const { permissions } = await requireSalesPermission();
  return fetchAttentionItems(await createServerSupabaseClient(), permissions, limit);
}

export async function fetchAttentionItems(supabase: Db, permissions: SalesPermissions, limit = 10): Promise<AttentionItem[]> {
  const today = madridToday();
  const soon = addDaysToDate(today, EXPIRING_DAYS);

  const unpaidInvoices = () =>
    supabase
      .from("invoices")
      .select("id, number, customer_name, contact_id, company_id, status, due_date, amount_due")
      .order("due_date")
      .limit(SOURCE_LIMIT);
  const quotes = () =>
    supabase
      .from("sales_quotes")
      .select("id, number, customer_name, contact_id, company_id, valid_until, total")
      .eq("status", "SENT")
      .limit(SOURCE_LIMIT);
  const none = Promise.resolve(null);

  // Each group is queried on its own so a large group (e.g. long-expired quotes) cannot push out a more urgent one.
  const [overdue, partial, issued, openQuotes, expiredQuotes, orders, opportunities, tasks] = await Promise.all([
    permissions.canManageInvoices ? unpaidInvoices().in("status", RECEIVABLE_INVOICE_STATUSES).lt("due_date", today) : none,
    permissions.canManageInvoices ? unpaidInvoices().eq("status", "PARTIALLY_PAID").gte("due_date", today) : none,
    permissions.canManageInvoices ? unpaidInvoices().eq("status", "ISSUED").gte("due_date", today) : none,
    quotes().gte("valid_until", today).order("valid_until"),
    quotes().lt("valid_until", today).order("valid_until", { ascending: false }),
    supabase
      .from("sales_orders")
      .select("id, number, customer_name, contact_id, company_id, sales_order_lines(quantity, quantity_invoiced)")
      .in("status", INVOICEABLE_ORDER_STATUSES)
      .order("order_date")
      .limit(SOURCE_LIMIT),
    // Opportunities are admin-only (RLS), so only admins are asked.
    permissions.isAdmin
      ? supabase
          .from("opportunities")
          .select("id, title, request_id, value")
          .not("stage", "in", "(WON,LOST)")
          .order("created_at", { ascending: false })
          .limit(SOURCE_LIMIT)
      : none,
    // Follow-up tasks are admin-only (RLS) too.
    permissions.isAdmin ? openTasksQuery(supabase).lte("due_date", today).limit(SOURCE_LIMIT) : none,
  ]);

  const openOpportunities = rows(opportunities as Result<AttentionSources["opportunities"][number]> | null);
  let withoutQuote = openOpportunities;
  if (openOpportunities.length > 0) {
    const { data, error } = await supabase
      .from("sales_quotes")
      .select("opportunity_id")
      .in("opportunity_id", openOpportunities.map((o) => o.id));
    if (error) throw new Error(dbErrorMessage(error));
    const quoted = new Set((data ?? []).map((q: { opportunity_id: string }) => q.opportunity_id));
    withoutQuote = openOpportunities.filter((o) => !quoted.has(o.id));
  }

  const sources: AttentionSources = {
    invoices: [overdue, partial, issued].flatMap((r) => rows(r as Result<AttentionSources["invoices"][number]> | null)),
    quotes: [openQuotes, expiredQuotes].flatMap((r) => rows(r as Result<AttentionSources["quotes"][number]>)),
    orders: rows(orders as Result<AttentionSources["orders"][number]>),
    opportunities: withoutQuote,
    tasks: rows(tasks as Result<AttentionSources["tasks"][number]> | null),
  };
  return buildAttentionItems(sources, today, soon).slice(0, limit);
}

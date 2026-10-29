import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import { invoicedTotal, remainingQuantity } from "@/lib/sales/money";
import { INVOICEABLE_ORDER_STATUSES } from "@/lib/sales/status";
import { orIlike } from "@/lib/services/sales/search";
import {
  orderInvoices,
  readOpportunity,
  salespeopleNames,
  toLinkedOpportunity,
  type LinkedInvoice,
  type LinkedOpportunity,
} from "@/lib/services/sales/related";
import type { SalesOrder, SalesOrderLine, SalesOrderStatus } from "@/lib/sales/types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type OrderListFilters = { q?: string; status?: SalesOrderStatus | "TO_INVOICE" | "TO_DELIVER"; salespersonId?: string };

export type OrderListRow = Pick<
  SalesOrder,
  "id" | "number" | "status" | "customer_name" | "order_date" | "delivered_at" | "total" | "currency" | "salesperson_id"
> & { salesperson_name: string | null };

export type OrderDetail = SalesOrder & {
  /** `remaining` = quantity - quantity_invoiced. */
  lines: (SalesOrderLine & { remaining: number })[];
  /** Null when RLS hides the quote. */
  quote: { id: string; number: string } | null;
  salesperson: { id: string; name: string } | null;
  /** Only present when the user can read the opportunity (opportunities are admin-only). */
  opportunity: LinkedOpportunity | null;
  /** Null when the user cannot manage invoices. */
  invoices: LinkedInvoice[] | null;
  /** Sum of the non-cancelled invoice totals; null when the user cannot manage invoices. */
  invoiced_amount: string | null;
};

export async function listOrders({ q, status, salespersonId }: OrderListFilters = {}): Promise<OrderListRow[]> {
  await requireSalesPermission();
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("sales_orders")
    .select("id, number, status, customer_name, order_date, delivered_at, total, currency, salesperson_id")
    .order("order_date", { ascending: false })
    .order("number", { ascending: false });
  const term = q?.trim();
  if (term) query = query.or(orIlike(["number", "customer_name"], term));
  if (isUuid(salespersonId)) query = query.eq("salesperson_id", salespersonId);
  // Same definitions as the pending lists: invoiceable statuses, or anything not cancelled still to deliver.
  if (status === "TO_INVOICE") query = query.in("status", INVOICEABLE_ORDER_STATUSES);
  else if (status === "TO_DELIVER") query = query.is("delivered_at", null).neq("status", "CANCELLED");
  else if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(dbErrorMessage(error));
  const rows = (data ?? []) as Omit<OrderListRow, "salesperson_name">[];
  const names = await salespeopleNames(rows.flatMap((r) => (r.salesperson_id ? [r.salesperson_id] : [])));
  return rows.map((r) => ({ ...r, salesperson_name: r.salesperson_id ? names.get(r.salesperson_id) ?? null : null }));
}

export async function getOrder(id: string): Promise<OrderDetail | null> {
  const { permissions } = await requireSalesPermission();
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("sales_orders")
    .select("*, sales_order_lines(*), quote:sales_quotes(id, number)")
    .eq("id", id)
    .order("position", { referencedTable: "sales_order_lines" })
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) return null;
  const { sales_order_lines: lines, quote, ...order } = data as SalesOrder & {
    sales_order_lines: SalesOrderLine[];
    quote: { id: string; number: string } | null;
  };

  const [names, opportunity, invoices] = await Promise.all([
    salespeopleNames(order.salesperson_id ? [order.salesperson_id] : []),
    order.opportunity_id ? readOpportunity(order.opportunity_id) : null,
    orderInvoices(order.id, permissions.canManageInvoices),
  ]);

  return {
    ...order,
    lines: lines.map((l) => ({ ...l, remaining: remainingQuantity(l.quantity, l.quantity_invoiced) })),
    quote,
    salesperson: order.salesperson_id ? { id: order.salesperson_id, name: names.get(order.salesperson_id) ?? "—" } : null,
    opportunity: opportunity ? toLinkedOpportunity(opportunity) : null,
    invoices,
    invoiced_amount: invoices ? invoicedTotal(invoices) : null,
  };
}

export async function setOrderStatus(id: string, status: SalesOrderStatus, reason?: string): Promise<void> {
  await requireSalesPermission();
  if (!isUuid(id)) throw new Error("Pedido no encontrado.");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("set_order_status", {
    p_order_id: id,
    p_status: status,
    p_reason: reason?.trim() || null,
  });
  if (error) throw new Error(dbErrorMessage(error));
}

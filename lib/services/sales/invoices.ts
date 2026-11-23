import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isIsoDate, isUuid } from "@/lib/sales/params";
import { RECEIVABLE_INVOICE_STATUSES, madridToday } from "@/lib/sales/status";
import { orIlike } from "@/lib/services/sales/search";
import { readOpportunity, salespeopleNames, toLinkedOpportunity, type LinkedOpportunity } from "@/lib/services/sales/related";
import type { Invoice, InvoiceLine, InvoiceStatus, Payment, SalesOrderStatus } from "@/lib/sales/types";
import type { InvoiceFromOrderInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type InvoiceListFilters = { q?: string; status?: InvoiceStatus | "RECEIVABLE"; from?: string; to?: string };

export type InvoiceListRow = Pick<
  Invoice,
  "id" | "number" | "status" | "customer_name" | "issue_date" | "due_date" | "total" | "amount_due" | "currency" | "source"
>;

export type InvoiceDetail = Invoice & {
  lines: InvoiceLine[];
  /** Newest first, voided ones included. */
  payments: Payment[];
  /** Null for invoices imported from a PDF. */
  order: { id: string; number: string; status: SalesOrderStatus; opportunity_id: string | null } | null;
  /** Null when RLS hides the quote (or there is no order). */
  quote: { id: string; number: string } | null;
  /** Only present when the user can read the opportunity (opportunities are admin-only). */
  opportunity: LinkedOpportunity | null;
  salesperson: { id: string; name: string } | null;
};

export async function listInvoices({ q, status, from, to }: InvoiceListFilters = {}): Promise<InvoiceListRow[]> {
  await requireSalesPermission("canManageInvoices");
  const today = madridToday();
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("invoices")
    .select("id, number, status, customer_name, issue_date, due_date, total, amount_due, currency, source")
    .order("issue_date", { ascending: false })
    .order("number", { ascending: false });
  const term = q?.trim();
  if (term) query = query.or(orIlike(["number", "customer_name"], term));
  if (isIsoDate(from)) query = query.gte("issue_date", from);
  if (isIsoDate(to)) query = query.lte("issue_date", to);
  // OVERDUE is derived (unpaid past the due date), so ISSUED/PARTIALLY_PAID/OVERDUE filter on the date too.
  if (status === "RECEIVABLE") query = query.in("status", RECEIVABLE_INVOICE_STATUSES);
  else if (status === "OVERDUE") query = query.in("status", RECEIVABLE_INVOICE_STATUSES).lt("due_date", today);
  else if (status === "ISSUED" || status === "PARTIALLY_PAID") query = query.eq("status", status).gte("due_date", today);
  else if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw new Error(dbErrorMessage(error));
  return data ?? [];
}

export async function getInvoice(id: string): Promise<InvoiceDetail | null> {
  await requireSalesPermission("canManageInvoices");
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("invoices")
    .select("*, invoice_lines(*), payments(*), order:sales_orders(id, number, status, opportunity_id, quote:sales_quotes(id, number))")
    .eq("id", id)
    .order("position", { referencedTable: "invoice_lines" })
    .order("payment_date", { referencedTable: "payments", ascending: false })
    .order("created_at", { referencedTable: "payments", ascending: false })
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) return null;
  const { invoice_lines: lines, payments, order: rawOrder, ...invoice } = data as Invoice & {
    invoice_lines: InvoiceLine[];
    payments: Payment[];
    order: (NonNullable<InvoiceDetail["order"]> & { quote: { id: string; number: string } | null }) | null;
  };
  // Imported invoices have no order (nor quote or opportunity).
  const quote = rawOrder?.quote ?? null;
  const opportunityId = rawOrder?.opportunity_id;
  const [opportunity, names] = await Promise.all([
    opportunityId ? readOpportunity(opportunityId) : null,
    salespeopleNames(invoice.salesperson_id ? [invoice.salesperson_id] : []),
  ]);
  return {
    ...invoice,
    lines,
    payments,
    order: rawOrder ? { id: rawOrder.id, number: rawOrder.number, status: rawOrder.status, opportunity_id: rawOrder.opportunity_id } : null,
    quote,
    opportunity: opportunity ? toLinkedOpportunity(opportunity) : null,
    salesperson: invoice.salesperson_id ? { id: invoice.salesperson_id, name: names.get(invoice.salesperson_id) ?? "—" } : null,
  };
}

/** Issues an invoice for part or all of the pending quantities; a repeated requestId returns the same invoice. */
export async function createInvoiceFromOrder(input: InvoiceFromOrderInput): Promise<{ invoiceId: string; number: string }> {
  await requireSalesPermission("canManageInvoices");
  const supabase = await createServerSupabaseClient();
  const { data: invoiceId, error } = await supabase.rpc("create_invoice_from_order", {
    p_order_id: input.orderId,
    // Quantities stay decimal strings so no float reaches SQL.
    p_lines: input.lines.map((l) => ({ order_line_id: l.orderLineId, quantity: l.quantity })),
    p_issue_date: input.issueDate,
    p_due_date: input.dueDate,
    p_notes: input.notes || null,
    p_request_id: input.requestId ?? null,
  });
  if (error) throw new Error(dbErrorMessage(error));
  const { data, error: readError } = await supabase.from("invoices").select("number").eq("id", invoiceId).single();
  if (readError) throw new Error(dbErrorMessage(readError));
  return { invoiceId, number: data.number };
}

/** Admin only, and only while the invoice has no active payments (SQL returns the invoiced quantities to the order). */
export async function cancelInvoice(id: string, reason: string): Promise<void> {
  await requireSalesPermission("isAdmin");
  if (!isUuid(id)) throw new Error("Factura no encontrada.");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("cancel_invoice", { p_invoice_id: id, p_reason: reason });
  if (error) throw new Error(dbErrorMessage(error));
}

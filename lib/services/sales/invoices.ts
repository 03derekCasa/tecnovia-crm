import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import type { InvoiceFromOrderInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/** Issues an invoice for part or all of the pending quantities; a repeated requestId returns the same invoice. */
export async function createInvoiceFromOrder(input: InvoiceFromOrderInput): Promise<{ invoiceId: string; number: string }> {
  await requireSalesPermission("canManageInvoices");
  const supabase = createServerSupabaseClient();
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

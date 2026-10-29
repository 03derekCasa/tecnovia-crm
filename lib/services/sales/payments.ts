import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isIsoDate, isUuid } from "@/lib/sales/params";
import type { Invoice, Payment, PaymentMethod } from "@/lib/sales/types";
import type { PaymentInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type PaymentListFilters = { from?: string; to?: string; method?: PaymentMethod };

export type PaymentListRow = Pick<Payment, "id" | "amount" | "payment_date" | "payment_method" | "voided_at"> & {
  invoice: Pick<Invoice, "id" | "number" | "customer_name" | "currency">;
};

export async function listPayments({ from, to, method }: PaymentListFilters = {}): Promise<PaymentListRow[]> {
  await requireSalesPermission("canManageInvoices");
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("payments")
    .select("id, amount, payment_date, payment_method, voided_at, invoice:invoices(id, number, customer_name, currency)")
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (isIsoDate(from)) query = query.gte("payment_date", from);
  if (isIsoDate(to)) query = query.lte("payment_date", to);
  if (method) query = query.eq("payment_method", method);
  const { data, error } = await query;
  if (error) throw new Error(dbErrorMessage(error));
  // Many-to-one embed: a single object at runtime.
  return (data ?? []) as unknown as PaymentListRow[];
}

/**
 * Registers a payment; the invoice status and pending amount are updated by SQL.
 * A repeated requestId returns the payment it created, unchanged, so the stored amount is read back
 * (not the one just sent) together with the invoice's new pending amount.
 */
export async function registerPayment(
  input: PaymentInput,
): Promise<{ id: string; amount: number; amountDue: number; currency: string }> {
  await requireSalesPermission("canManageInvoices");
  const supabase = await createServerSupabaseClient();
  const { data: id, error } = await supabase.rpc("register_payment", {
    p_invoice_id: input.invoiceId,
    // Kept as a decimal string so no float reaches SQL.
    p_amount: input.amount,
    p_payment_date: input.paymentDate || undefined,
    p_method: input.method,
    p_reference: input.reference || null,
    p_notes: input.notes || null,
    p_request_id: input.requestId ?? null,
  });
  if (error) throw new Error(dbErrorMessage(error));
  const { data, error: readError } = await supabase
    .from("payments")
    .select("amount, invoice:invoices(amount_due, currency)")
    .eq("id", id)
    .single();
  if (readError) throw new Error(dbErrorMessage(readError));
  // Many-to-one embed: a single object at runtime.
  const invoice = data.invoice as unknown as Pick<Invoice, "amount_due" | "currency">;
  return { id, amount: data.amount, amountDue: invoice.amount_due, currency: invoice.currency };
}

/** Admin only; the payment is kept (struck through) and the invoice pending amount goes back up. */
export async function voidPayment(id: string, reason: string): Promise<void> {
  await requireSalesPermission("isAdmin");
  if (!isUuid(id)) throw new Error("Pago no encontrado.");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("void_payment", { p_payment_id: id, p_reason: reason });
  if (error) throw new Error(dbErrorMessage(error));
}

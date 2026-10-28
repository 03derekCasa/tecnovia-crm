"use server";

import { revalidatePath } from "next/cache";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { formatMoney } from "@/lib/sales/money";
import { paymentSchema, reasonSchema, type PaymentFormInput } from "@/lib/validations/sales";
import { cancelInvoice } from "@/lib/services/sales/invoices";
import { registerPayment, voidPayment } from "@/lib/services/sales/payments";
import type { ActionResult } from "@/lib/sales/types";

function revalidateInvoice(id: string) {
  revalidatePath("/sales/invoices");
  revalidatePath(`/sales/invoices/${id}`);
  revalidatePath("/sales/payments");
}

export async function registerPaymentAction(input: PaymentFormInput): Promise<ActionResult<{ id: string }>> {
  await requireSalesPermission("canManageInvoices");
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    // The stored amount, not the typed one: a replayed requestId returns the original payment untouched.
    const { id, amount, amountDue, currency } = await registerPayment(parsed.data);
    revalidateInvoice(parsed.data.invoiceId);
    return {
      ok: true,
      message: `Pago de ${formatMoney(amount, currency)} registrado · Pendiente ${formatMoney(amountDue, currency)}`,
      data: { id },
    };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function voidPaymentAction(invoiceId: string, paymentId: string, reason: string): Promise<ActionResult> {
  await requireSalesPermission("isAdmin");
  const parsed = reasonSchema.safeParse(reason);
  if (!parsed.success) return { ok: false, message: "Indica el motivo de la anulación." };
  try {
    await voidPayment(paymentId, parsed.data);
    revalidateInvoice(invoiceId);
    return { ok: true, message: "Pago anulado" };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function cancelInvoiceAction(id: string, reason: string): Promise<ActionResult> {
  await requireSalesPermission("isAdmin");
  const parsed = reasonSchema.safeParse(reason);
  if (!parsed.success) return { ok: false, message: "Indica el motivo de la cancelación." };
  try {
    await cancelInvoice(id, parsed.data);
    revalidateInvoice(id);
    // The invoiced quantities go back to the order (record and lists).
    revalidatePath("/sales/orders", "layout");
    return { ok: true, message: "Factura cancelada" };
  } catch (error) {
    return actionFailure(error);
  }
}

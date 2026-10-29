"use server";

import { revalidatePath } from "next/cache";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { quoteSchema, type QuoteFormInput } from "@/lib/validations/sales";
import { confirmQuote, linkQuoteCustomerToRequest, saveQuote, setQuoteStatus } from "@/lib/services/sales/quotes";
import type { ActionResult, QuoteStatus } from "@/lib/sales/types";

// EXPIRED is derived from the date and never set by hand.
const STATUS_MESSAGES: Partial<Record<QuoteStatus, string>> = {
  DRAFT: "Presupuesto devuelto a borrador",
  SENT: "Presupuesto marcado como enviado",
  ACCEPTED: "Presupuesto aceptado",
  REJECTED: "Presupuesto rechazado",
  CANCELLED: "Presupuesto cancelado",
};

function revalidateQuote(id: string) {
  revalidatePath("/sales/quotes");
  revalidatePath(`/sales/quotes/${id}`);
}

export async function saveQuoteAction(input: QuoteFormInput): Promise<ActionResult<{ id: string; number: string }>> {
  await requireSalesPermission();
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const data = await saveQuote(parsed.data);
    // The quote is already saved; failing to link the request must not turn that into an error.
    if (parsed.data.opportunityId && parsed.data.contactId) {
      await linkQuoteCustomerToRequest(parsed.data.opportunityId, parsed.data.contactId).catch((e) => console.error("linkQuoteCustomerToRequest failed", e));
    }
    revalidateQuote(data.id);
    return { ok: true, message: `Presupuesto ${data.number} guardado`, data };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function setQuoteStatusAction(id: string, status: QuoteStatus, reason?: string): Promise<ActionResult> {
  await requireSalesPermission();
  const message = STATUS_MESSAGES[status];
  if (!message) return { ok: false, message: "Estado no válido." };
  try {
    await setQuoteStatus(id, status, reason);
    revalidateQuote(id);
    return { ok: true, message };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function confirmQuoteAction(id: string): Promise<ActionResult<{ orderId: string }>> {
  await requireSalesPermission();
  try {
    const { orderId, orderNumber } = await confirmQuote(id);
    revalidateQuote(id);
    revalidatePath("/sales/orders");
    return { ok: true, message: `Pedido ${orderNumber} creado`, data: { orderId } };
  } catch (error) {
    return actionFailure(error);
  }
}

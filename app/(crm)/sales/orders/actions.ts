"use server";

import { revalidatePath } from "next/cache";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { invoiceFromOrderSchema, type InvoiceFromOrderInput } from "@/lib/validations/sales";
import { setOrderStatus } from "@/lib/services/sales/orders";
import { createInvoiceFromOrder } from "@/lib/services/sales/invoices";
import type { ActionResult, SalesOrderStatus } from "@/lib/sales/types";

// Invoicing statuses are derived by SQL and never set by hand.
const STATUS_MESSAGES: Partial<Record<SalesOrderStatus, string>> = {
  PROCESSING: "Pedido en preparación",
  READY: "Pedido marcado como listo",
  DELIVERED: "Pedido marcado como entregado",
  CANCELLED: "Pedido cancelado",
};

function revalidateOrder(id: string) {
  revalidatePath("/sales/orders");
  revalidatePath(`/sales/orders/${id}`);
}

export async function setOrderStatusAction(id: string, status: SalesOrderStatus, reason?: string): Promise<ActionResult> {
  await requireSalesPermission();
  const message = STATUS_MESSAGES[status];
  if (!message) return { ok: false, message: "Estado no válido." };
  try {
    await setOrderStatus(id, status, reason);
    revalidateOrder(id);
    return { ok: true, message };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function createInvoiceFromOrderAction(
  input: InvoiceFromOrderInput,
): Promise<ActionResult<{ invoiceId: string; number: string }>> {
  await requireSalesPermission("canManageInvoices");
  const parsed = invoiceFromOrderSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const data = await createInvoiceFromOrder(parsed.data);
    revalidateOrder(parsed.data.orderId);
    revalidatePath("/sales/invoices");
    return { ok: true, message: `Factura ${data.number} emitida`, data };
  } catch (error) {
    return actionFailure(error);
  }
}

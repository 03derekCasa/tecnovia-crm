"use server";

import { revalidatePath } from "next/cache";
import { readAiConfig } from "@/lib/ai/config";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { validateImportPdf } from "@/lib/sales/invoice-import";
import { requireSalesPermission } from "@/lib/sales/permissions";
import type { ActionResult } from "@/lib/sales/types";
import {
  confirmInvoiceImport,
  discardInvoiceImport,
  extractInvoiceImport,
  startInvoiceImport,
} from "@/lib/services/sales/invoice-imports";
import { invoiceImportSchema, type InvoiceImportFormInput } from "@/lib/validations/sales";

// Every action refuses while the AI is not configured: no import can start, be read or be confirmed without it.

export async function startInvoiceImportAction(file: {
  fileName: string;
  size: number;
  type: string;
}): Promise<ActionResult<{ importId: string; path: string; token: string }>> {
  await requireSalesPermission("canManageInvoices");
  const ai = readAiConfig();
  if (!ai.ok) return { ok: false, message: ai.message };
  const invalid = validateImportPdf(file);
  if (invalid) return { ok: false, message: invalid };
  try {
    const data = await startInvoiceImport(file.fileName, file.size);
    return { ok: true, message: "PDF listo para subir", data };
  } catch (error) {
    return actionFailure(error);
  }
}

/**
 * Ok even when the model could not read the PDF (`read` false, with that message): the review form then opens empty.
 */
export async function extractInvoiceImportAction(importId: string): Promise<ActionResult<{ importId: string; read: boolean }>> {
  await requireSalesPermission("canManageInvoices");
  const ai = readAiConfig();
  if (!ai.ok) return { ok: false, message: ai.message };
  try {
    const outcome = await extractInvoiceImport(importId, ai.config);
    return { ok: true, message: outcome.ok ? "Factura leída" : outcome.message, data: { importId, read: outcome.ok } };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function confirmInvoiceImportAction(input: InvoiceImportFormInput): Promise<ActionResult<{ id: string }>> {
  await requireSalesPermission("canManageInvoices");
  const ai = readAiConfig();
  if (!ai.ok) return { ok: false, message: ai.message };
  const parsed = invoiceImportSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const id = await confirmInvoiceImport(parsed.data);
    revalidatePath("/sales/invoices");
    revalidatePath("/sales/payments");
    revalidatePath("/sales");
    return { ok: true, message: "Factura importada", data: { id } };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function discardInvoiceImportAction(importId: string): Promise<ActionResult> {
  await requireSalesPermission("canManageInvoices");
  const ai = readAiConfig();
  if (!ai.ok) return { ok: false, message: ai.message };
  try {
    await discardInvoiceImport(importId);
    return { ok: true, message: "Importación descartada" };
  } catch (error) {
    return actionFailure(error);
  }
}

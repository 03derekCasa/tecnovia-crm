"use server";

import { revalidatePath } from "next/cache";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import type { ActionResult } from "@/lib/sales/types";
import { createWebPage, SLUG_TAKEN_MESSAGE } from "@/lib/services/web/pages";
import { createWebPageSchema, type CreateWebPageInput } from "@/lib/validations/web";
import { requireWebPermission } from "@/lib/web/permissions";

export async function createWebPageAction(input: CreateWebPageInput): Promise<ActionResult<{ id: string }>> {
  await requireWebPermission();
  const parsed = createWebPageSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const id = await createWebPage(parsed.data);
    revalidatePath("/web-pages");
    return { ok: true, message: "Borrador creado", data: { id } };
  } catch (error) {
    if (error instanceof Error && error.message === SLUG_TAKEN_MESSAGE) {
      return { ok: false, message: error.message, fieldErrors: { slug: error.message } };
    }
    return actionFailure(error, "No se pudo crear la landing.");
  }
}

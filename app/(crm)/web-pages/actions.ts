"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createWebPage, SLUG_TAKEN_MESSAGE } from "@/lib/services/web/pages";
import { createWebPageSchema, type CreateWebPageInput } from "@/lib/validations/web";
import { requireWebPermission } from "@/lib/web/permissions";

export type CreateWebPageResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export async function createWebPageAction(input: CreateWebPageInput): Promise<CreateWebPageResult> {
  await requireWebPermission();
  const parsed = createWebPageSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Revisa los campos marcados.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
  }
  try {
    const id = await createWebPage(parsed.data);
    revalidatePath("/web-pages");
    return { ok: true, id };
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo crear la landing.";
    if (message === SLUG_TAKEN_MESSAGE) return { ok: false, error: message, fieldErrors: { slug: [message] } };
    return { ok: false, error: message };
  }
}

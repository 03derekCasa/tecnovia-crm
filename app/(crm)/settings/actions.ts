"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { companySettingsSchema } from "@/lib/validations/sales";
import { updateCompanySettings, uploadCompanyLogo } from "@/lib/services/sales/settings";
import type { ActionResult } from "@/lib/sales/types";

function failure(error: unknown): ActionResult {
  return { ok: false, message: error instanceof Error ? error.message : "No se pudo completar la acción." };
}

export async function saveCompanySettingsAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const parsed = companySettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, message: "Revisa los campos marcados.", fieldErrors };
  }
  try {
    await updateCompanySettings(parsed.data);
  } catch (error) {
    return failure(error);
  }
  revalidatePath("/settings");
  return { ok: true, message: "Configuración guardada" };
}

export async function uploadLogoAction(formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const file = formData.get("logo");
  if (!(file instanceof File)) return { ok: false, message: "Selecciona una imagen." };
  try {
    await uploadCompanyLogo(file);
  } catch (error) {
    return failure(error);
  }
  revalidatePath("/settings");
  return { ok: true, message: "Logo actualizado" };
}

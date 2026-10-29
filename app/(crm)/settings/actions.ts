"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { companySettingsSchema } from "@/lib/validations/sales";
import { updateCompanySettings, uploadCompanyLogo } from "@/lib/services/sales/settings";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import type { ActionResult } from "@/lib/sales/types";

export async function saveCompanySettingsAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  await requireAdmin();
  const parsed = companySettingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    await updateCompanySettings(parsed.data);
  } catch (error) {
    return actionFailure(error);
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
    return actionFailure(error);
  }
  revalidatePath("/settings");
  return { ok: true, message: "Logo actualizado" };
}

"use server";

import { revalidatePath } from "next/cache";
import { createOpportunity } from "@/lib/services/opportunities";

export async function createOpportunityAction(formData: FormData) {
  const title = String(formData.get("title") || "").trim();
  if (!title) return { success: false, message: "El título es obligatorio." };

  const value = Number(formData.get("value") || 0);
  try {
    const opportunity = await createOpportunity({
      title,
      value: Number.isFinite(value) ? value : 0,
      stage: (String(formData.get("stage") || "NEW") as any),
      contactId: String(formData.get("contactId") || "") || null,
      companyId: String(formData.get("companyId") || "") || null,
      notes: String(formData.get("notes") || "") || undefined,
    });
    revalidatePath("/opportunities");
    revalidatePath("/dashboard");
    return { success: true, message: `Oportunidad “${title}” creada correctamente.`, opportunityId: opportunity.id };
  } catch (error) {
    console.error(error);
    return { success: false, message: "No se pudo crear la oportunidad." };
  }
}

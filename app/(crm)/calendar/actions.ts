"use server";

import { revalidatePath } from "next/cache";
import { createAbsence, reviewAbsence, ReviewError, answerCoverage, offerCoverage } from "@/lib/services/hr";
import { validateAbsenceInput } from "@/lib/hr/absence-input";

export async function createAbsenceAction(formData: FormData) {
  const startDate = String(formData.get("startDate") || "");
  const endDate = String(formData.get("endDate") || "");
  const type = String(formData.get("type") || "OTHER");
  const reason = String(formData.get("reason") || "") || undefined;
  const invalid = validateAbsenceInput({ type, startDate, endDate, reason });
  if (invalid) return { success: false, message: invalid };

  try {
    await createAbsence({ type, startDate, endDate, reason });
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return { success: true, message: "Solicitud de ausencia enviada correctamente." };
  } catch (error) {
    console.error(error);
    return { success: false, message: "No se pudo enviar la solicitud de ausencia." };
  }
}

export async function offerCoverageAction(absenceId: string, formData: FormData) {
  try {
    await offerCoverage(absenceId, String(formData.get("message") || "") || undefined);
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return { success: true, message: "Te has ofrecido para cubrir esta ausencia." };
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : "No se pudo enviar la oferta de cobertura.";
    return { success: false, message };
  }
}

export async function reviewAbsenceAction(id: string, decision: "APPROVED" | "REJECTED", notes: string): Promise<{ success: boolean; message: string }> {
  try {
    await reviewAbsence(id, decision, notes);
    revalidatePath("/calendar");
    revalidatePath("/dashboard");
    return { success: true, message: decision === "APPROVED" ? "Ausencia aprobada." : "Ausencia rechazada." };
  } catch (error) {
    if (error instanceof ReviewError) return { success: false, message: error.message };
    console.error(error);
    return { success: false, message: "No se pudo resolver la ausencia." };
  }
}

export async function answerCoverageAction(id: string, decision: "ACCEPTED" | "DECLINED") {
  await answerCoverage(id, decision);
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
}

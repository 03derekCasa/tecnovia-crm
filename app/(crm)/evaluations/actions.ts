"use server";

import { revalidatePath } from "next/cache";
import { savePerformanceReview } from "@/lib/services/hr-extended";

export async function savePerformanceReviewAction(formData: FormData) {
  const employeeId = String(formData.get("employeeId") || "");
  const year = Number(formData.get("year"));
  const quarter = Number(formData.get("quarter"));
  const score = Number(formData.get("score"));
  const comment = String(formData.get("comment") || "").trim();
  if (!employeeId || !year || !quarter || !score) throw new Error("Completa los campos obligatorios.");
  await savePerformanceReview({ employeeId, year, quarter, score, comment });
  revalidatePath("/evaluations");
}

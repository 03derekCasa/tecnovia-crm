"use server";

import { revalidatePath } from "next/cache";
import { createEmployeeRequest, reviewEmployeeRequest } from "@/lib/services/hr";

export async function createInternalRequestAction(formData: FormData) {
  const type = String(formData.get("type") || "GENERAL");
  const subject = String(formData.get("subject") || "").trim();
  const message = String(formData.get("message") || "").trim();
  if (!subject || !message) throw new Error("Asunto y mensaje son obligatorios.");
  await createEmployeeRequest({ type, subject, message });
  revalidatePath("/employee-requests");
  revalidatePath("/dashboard");
}

export async function reviewInternalRequestAction(id: string, decision: "APPROVED" | "REJECTED", formData: FormData) {
  await reviewEmployeeRequest(id, decision, String(formData.get("adminResponse") || ""));
  revalidatePath("/employee-requests");
  revalidatePath("/dashboard");
}

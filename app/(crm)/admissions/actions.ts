"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createCandidate, updateCandidateStatus, hireCandidate } from "@/lib/services/hr-extended";

export async function createCandidateAction(formData: FormData) {
  const firstName = String(formData.get("firstName") || "").trim();
  const lastName = String(formData.get("lastName") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const phone = String(formData.get("phone") || "").trim();
  const jobTitle = String(formData.get("jobTitle") || "").trim();
  const department = String(formData.get("department") || "").trim();
  const notes = String(formData.get("notes") || "").trim();
  const file = formData.get("cv");
  if (!firstName || !email) throw new Error("Nombre y email son obligatorios.");
  await createCandidate({ firstName, lastName, email, phone, jobTitle, department, notes, cv: file instanceof File ? file : null });
  revalidatePath("/admissions");
}

export async function updateCandidateStatusAction(id: string, status: "NEW" | "INTERVIEW" | "OFFER" | "REJECTED") {
  await updateCandidateStatus(id, status);
  revalidatePath("/admissions");
}

export async function hireCandidateAction(id: string, formData: FormData) {
  const password = String(formData.get("password") || "");
  const userId = await hireCandidate(id, password);
  revalidatePath("/admissions");
  revalidatePath("/team");
  revalidatePath("/onboarding");
  redirect(`/team/${userId}`);
}

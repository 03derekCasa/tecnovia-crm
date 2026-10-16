"use server";
import { revalidatePath } from "next/cache";
import { deleteOwnSignature, saveOwnSignature, updateOwnProfile } from "@/lib/services/people";

export async function updateMyProfileAction(formData: FormData) {
  await updateOwnProfile({
    first_name: String(formData.get("firstName") || "") || null,
    last_name: String(formData.get("lastName") || "") || null,
    phone: String(formData.get("phone") || "") || null,
    address: String(formData.get("address") || "") || null,
    city: String(formData.get("city") || "") || null,
    postal_code: String(formData.get("postalCode") || "") || null,
    country: String(formData.get("country") || "") || null,
    emergency_contact: String(formData.get("emergencyContact") || "") || null,
  });
  revalidatePath("/me");
}

export async function saveMySignatureAction(formData: FormData) {
  const signatureData = String(formData.get("signatureData") || "").trim();
  if (!signatureData) return;
  await saveOwnSignature(signatureData);
  revalidatePath("/me");
  revalidatePath("/my-payroll");
}

export async function deleteMySignatureAction() {
  await deleteOwnSignature();
  revalidatePath("/me");
  revalidatePath("/my-payroll");
}

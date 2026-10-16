"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { contactSchema } from "@/lib/validations/contact";
import { updateContact } from "@/lib/services/contacts";

export async function updateContactAction(id: string, formData: FormData) {
  const parsed = contactSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    companyId: formData.get("companyId") || null,
    jobTitle: formData.get("jobTitle"),
    address: formData.get("address"),
    city: formData.get("city"),
    postalCode: formData.get("postalCode"),
    country: formData.get("country"),
    notes: formData.get("notes"),
  });
  if (!parsed.success) throw new Error("Los datos del contacto no son válidos.");
  await updateContact(id, parsed.data);
  revalidatePath(`/contacts/${id}`);
  revalidatePath("/contacts");
  redirect(`/contacts/${id}`);
}

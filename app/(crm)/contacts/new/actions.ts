"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { contactSchema } from "@/lib/validations/contact";
import { createContact } from "@/lib/services/contacts";

export async function createContactAction(formData: FormData) {
  const parsed = contactSchema.safeParse({
    firstName: formData.get("firstName"), lastName: formData.get("lastName"), email: formData.get("email"), phone: formData.get("phone"),
    companyId: formData.get("companyId") || null, jobTitle: formData.get("jobTitle"), address: formData.get("address"), city: formData.get("city"),
    postalCode: formData.get("postalCode"), country: formData.get("country"), notes: formData.get("notes"),
  });
  if (!parsed.success) throw new Error("Los datos del contacto no son válidos.");
  const contact = await createContact(parsed.data);
  revalidatePath("/contacts"); revalidatePath("/dashboard");
  redirect(`/contacts/${contact.id}`);
}

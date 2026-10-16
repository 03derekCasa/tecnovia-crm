"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { updateRequestSchema } from "@/lib/validations/request";
import { updateRequestStatus, getRequestById } from "@/lib/services/requests";
import { createOrLinkContactFromRequest, linkRequestToContact } from "@/lib/services/contacts";
import {
  createOpportunity,
  getOpportunityByRequestId,
  updateOpportunityDetails,
  restoreOpportunityForRequest,
} from "@/lib/services/opportunities";

export async function updateRequestAction(id: string, formData: FormData) {
  const parsed = updateRequestSchema.safeParse({
    status: formData.get("status") || undefined,
    notes: formData.get("notes") || undefined,
  });
  if (!parsed.success) throw new Error("Datos no válidos");

  await updateRequestStatus(id, parsed.data.status as any, parsed.data.notes);
  revalidatePath(`/requests/${id}`);
  revalidatePath("/requests");
  revalidatePath("/dashboard");
}

export async function createContactFromRequestAction(id: string) {
  const contactId = await createOrLinkContactFromRequest(id);
  revalidatePath(`/requests/${id}`);
  revalidatePath("/contacts");
  revalidatePath("/companies");
  revalidatePath("/opportunities");
  revalidatePath("/dashboard");
  redirect(`/contacts/${contactId}`);
}

export async function linkRequestContactAction(id: string, formData: FormData) {
  const contactId = String(formData.get("contactId") || "");
  if (!contactId) throw new Error("Selecciona un contacto.");
  await linkRequestToContact(id, contactId);
  revalidatePath(`/requests/${id}`);
  revalidatePath("/requests");
  revalidatePath("/opportunities");
}

/**
 * Fallback por compatibilidad con instalaciones que todavía no hayan ejecutado
 * la migración 0004. Con la migración aplicada, cada solicitud ya tiene su
 * oportunidad automática de 500 € y este action normalmente no se usa.
 */
export async function convertRequestToOpportunityAction(id: string, formData: FormData) {
  const existing = await getOpportunityByRequestId(id);
  if (existing) {
    redirect(`/requests/${id}`);
  }

  const request = await getRequestById(id);
  const rawValue = String(formData.get("value") || "").trim();
  const parsedValue = rawValue === "" ? 500 : Number(rawValue);
  const value = Number.isFinite(parsedValue) ? parsedValue : 500;

  await restoreOpportunityForRequest(request.id, value);

  revalidatePath("/opportunities");
  revalidatePath(`/requests/${id}`);
  revalidatePath("/dashboard");
  redirect(`/requests/${id}?opportunityCreated=1`);
}

export async function updateOpportunityFromRequestAction(
  requestId: string,
  opportunityId: string,
  formData: FormData
) {
  const rawValue = String(formData.get("value") || "").trim();
  const value = rawValue === "" ? 500 : Number(rawValue);
  const probability = Number(formData.get("probability") || 10);
  const notes = String(formData.get("opportunityNotes") || "").trim();
  const expectedCloseDate = String(formData.get("expectedCloseDate") || "").trim();

  if (!Number.isFinite(value) || value < 0) {
    throw new Error("El importe debe ser un número válido igual o superior a 0.");
  }
  if (!Number.isFinite(probability) || probability < 0 || probability > 100) {
    throw new Error("La probabilidad debe estar entre 0 y 100.");
  }

  await updateOpportunityDetails(opportunityId, {
    value,
    probability,
    notes,
    expectedCloseDate: expectedCloseDate || null,
  });

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/opportunities");
  revalidatePath("/dashboard");
  redirect(`/requests/${requestId}?opportunitySaved=1`);
}

import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PublicRequestInput } from "@/lib/validations/publicRequest";

/**
 * Intake público v2.
 *
 * Una solicitud web NO crea ni modifica contactos/empresas automáticamente.
 * Guarda los datos del remitente como snapshot del lead. Un administrador
 * decide después si quiere:
 *   - crear un contacto nuevo,
 *   - vincularlo a uno existente,
 *   - convertir la solicitud en oportunidad.
 */
export type RequestOrigin = { source: "public_form" } | { source: "landing"; sourceRef: string };

export async function processPublicRequest(
  input: Omit<PublicRequestInput, "website">,
  origin: RequestOrigin = { source: "public_form" },
) {
  const supabase = createAdminClient();

  const { data: request, error } = await supabase
    .from("requests")
    .insert({
      contact_id: null,
      company_id: null,
      lead_first_name: input.firstName,
      lead_last_name: input.lastName || null,
      lead_email: input.email.trim().toLowerCase(),
      lead_phone: input.phone || null,
      lead_company_name: input.companyName || null,
      subject: input.subject,
      message: input.message,
      status: "NEW",
      source: origin.source,
      source_ref: origin.source === "landing" ? origin.sourceRef : null,
    })
    .abortSignal(AbortSignal.timeout(5000))
    .select()
    .single();

  if (error) throw error;
  return { request };
}

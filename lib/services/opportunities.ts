import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";

export const OPPORTUNITY_STAGES = ["NEW", "QUALIFIED", "PROPOSITION", "WON", "LOST"] as const;
export type OpportunityStage = typeof OPPORTUNITY_STAGES[number];

export async function listOpportunities() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("opportunities")
    .select("*, contacts(first_name,last_name,email), companies(name), owner:profiles!opportunities_owner_id_fkey(first_name,last_name,email)")
    // v2.2: el pipeline visible solo contiene oportunidades nacidas de solicitudes.
    // Las antiguas oportunidades manuales se conservan en BD, pero no aparecen aquí.
    .not("request_id", "is", null)
    .order("position", { ascending: true })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getOpportunityByRequestId(requestId: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("opportunities")
    .select("*")
    .eq("request_id", requestId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function createOpportunity(input: {
  title: string;
  value?: number;
  stage?: OpportunityStage;
  contactId?: string | null;
  companyId?: string | null;
  requestId?: string | null;
  notes?: string;
}) {
  const { user } = await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("opportunities").insert({
    title: input.title,
    // 500 € es el valor base de una oportunidad vinculada a una solicitud.
    // `??` permite conservar un 0 explícito si el administrador así lo decide.
    value: input.value ?? 500,
    stage: input.stage || "NEW",
    contact_id: input.contactId || null,
    company_id: input.companyId || null,
    request_id: input.requestId || null,
    owner_id: user.id,
    notes: input.notes || null,
  }).select().single();
  if (error) throw error;
  return data;
}

export async function updateOpportunityDetails(
  id: string,
  input: {
    value: number;
    notes?: string | null;
    probability?: number;
    expectedCloseDate?: string | null;
  }
) {
  await requireAdmin();
  const admin = createAdminClient();

  const payload: Record<string, unknown> = {
    value: Math.max(0, input.value),
  };

  if (input.notes !== undefined) payload.notes = input.notes || null;
  if (input.probability !== undefined) {
    payload.probability = Math.min(100, Math.max(0, Math.round(input.probability)));
  }
  if (input.expectedCloseDate !== undefined) {
    payload.expected_close_date = input.expectedCloseDate || null;
  }

  const { data, error } = await admin
    .from("opportunities")
    .update(payload)
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;
  return data;
}


export async function listOpportunityRequestIds() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("opportunities")
    .select("request_id")
    .not("request_id", "is", null);
  if (error) throw error;
  return new Set((data ?? []).map((row: any) => row.request_id).filter(Boolean));
}

export async function restoreOpportunityForRequest(requestId: string, value = 500) {
  const { user } = await requireAdmin();
  const admin = createAdminClient();

  const { data: existing, error: existingError } = await admin
    .from("opportunities")
    .select("*")
    .eq("request_id", requestId)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) return existing;

  const { data: request, error: requestError } = await admin
    .from("requests")
    .select("id,subject,contact_id,company_id,created_at")
    .eq("id", requestId)
    .single();
  if (requestError) throw requestError;

  const { data, error } = await admin.from("opportunities").insert({
    title: request.subject,
    contact_id: request.contact_id,
    company_id: request.company_id,
    request_id: request.id,
    owner_id: user.id,
    stage: "NEW",
    value: Math.max(0, Number(value) || 500),
    currency: "EUR",
    probability: 10,
    notes: null,
    position: 0,
  }).select().single();
  if (error) throw error;
  return data;
}

export async function moveOpportunity(id: string, stage: OpportunityStage) {
  await requireAdmin();
  const admin = createAdminClient();
  const { data, error } = await admin.from("opportunities").update({ stage }).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function deleteOpportunity(id: string) {
  await requireAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("opportunities").delete().eq("id", id);
  if (error) throw error;
}

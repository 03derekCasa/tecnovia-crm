import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeEmail, normalizeCompanyName } from "@/lib/utils/normalize";
import type { ContactInput } from "@/lib/validations/contact";
import { requireAdmin } from "@/lib/auth";

export async function listContacts(search?: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  let query = supabase.from("contacts").select("*, companies(name)").order("created_at", { ascending: false });
  if (search) query = query.or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,email.ilike.%${search}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function createContact(input: ContactInput) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("contacts").insert({
    first_name: input.firstName,
    last_name: input.lastName || null,
    email: input.email.trim(),
    normalized_email: normalizeEmail(input.email),
    phone: input.phone || null,
    company_id: input.companyId || null,
    job_title: input.jobTitle || null,
    address: input.address || null,
    city: input.city || null,
    postal_code: input.postalCode || null,
    country: input.country || null,
    notes: input.notes || null,
  }).select().single();
  if (error) throw error;
  return data;
}

export async function updateContact(id: string, input: ContactInput) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("contacts").update({
    first_name: input.firstName,
    last_name: input.lastName || null,
    email: input.email.trim(),
    normalized_email: normalizeEmail(input.email),
    phone: input.phone || null,
    company_id: input.companyId || null,
    job_title: input.jobTitle || null,
    address: input.address || null,
    city: input.city || null,
    postal_code: input.postalCode || null,
    country: input.country || null,
    notes: input.notes || null,
  }).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export async function getContact(id: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("contacts").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

export async function getContactWithHistory(id: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const [{ data: contact, error: e1 }, { data: requests, error: e2 }] = await Promise.all([
    supabase.from("contacts").select("*, companies(id, name)").eq("id", id).single(),
    supabase.from("requests").select("*").eq("contact_id", id).order("created_at", { ascending: false }),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  return { contact, requests: requests ?? [] };
}

export async function createOrLinkContactFromRequest(requestId: string) {
  await requireAdmin();
  const admin = createAdminClient();
  const { data: request, error: requestError } = await admin.from("requests").select("*").eq("id", requestId).single();
  if (requestError) throw requestError;
  if (request.contact_id) return request.contact_id as string;
  if (!request.lead_email || !request.lead_first_name) throw new Error("La solicitud no contiene suficientes datos para crear el contacto.");

  const email = normalizeEmail(request.lead_email);
  const { data: existing, error: existingError } = await admin.from("contacts").select("*").eq("normalized_email", email).maybeSingle();
  if (existingError) throw existingError;

  let companyId: string | null = null;
  if (request.lead_company_name) {
    const normalizedName = normalizeCompanyName(request.lead_company_name);
    const { data: existingCompany } = await admin.from("companies").select("id").eq("normalized_name", normalizedName).maybeSingle();
    if (existingCompany) {
      companyId = existingCompany.id;
    } else {
      const { data: company, error: companyError } = await admin.from("companies").insert({ name: request.lead_company_name, normalized_name: normalizedName }).select("id").single();
      if (companyError) throw companyError;
      companyId = company.id;
    }
  }

  let contactId: string;
  if (existing) {
    contactId = existing.id;
    companyId = existing.company_id || companyId;
  } else {
    const { data: contact, error } = await admin.from("contacts").insert({
      first_name: request.lead_first_name,
      last_name: request.lead_last_name || null,
      email: request.lead_email,
      normalized_email: email,
      phone: request.lead_phone || null,
      company_id: companyId,
    }).select("id").single();
    if (error) throw error;
    contactId = contact.id;
  }

  const { error: linkError } = await admin.from("requests").update({ contact_id: contactId, company_id: companyId }).eq("id", requestId);
  if (linkError) throw linkError;
  return contactId;
}

export async function linkRequestToContact(requestId: string, contactId: string) {
  await requireAdmin();
  const admin = createAdminClient();
  const { data: contact, error: contactError } = await admin.from("contacts").select("id,company_id").eq("id", contactId).single();
  if (contactError) throw contactError;
  const { error } = await admin.from("requests").update({ contact_id: contact.id, company_id: contact.company_id }).eq("id", requestId);
  if (error) throw error;
}

export async function countContacts() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { count, error } = await supabase.from("contacts").select("*", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

export async function listRecentContacts(limit = 5) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("contacts").select("*, companies(name)").order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return data ?? [];
}

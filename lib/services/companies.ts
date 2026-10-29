import { createServerSupabaseClient } from "@/lib/supabase/server";
import { normalizeCompanyName } from "@/lib/utils/normalize";
import type { CompanyInput } from "@/lib/validations/company";
import { requireAdmin } from "@/lib/auth";

export async function listCompanies(search?: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  let query = supabase.from("companies").select("*").order("created_at", { ascending: false });
  if (search) query = query.ilike("name", `%${search}%`);
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function createCompany(input: CompanyInput) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("companies").insert({
    name: input.name,
    normalized_name: normalizeCompanyName(input.name),
    trade_name: input.tradeName || null,
    tax_id: input.taxId || null,
    email: input.email || null,
    phone: input.phone || null,
    website: input.website || null,
    address: input.address || null,
    city: input.city || null,
    postal_code: input.postalCode || null,
    country: input.country || null,
    notes: input.notes || null,
  }).select().single();
  if (error) throw error;
  return data;
}

export async function getCompanyWithRelations(id: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const [{ data: company, error: e1 }, { data: contacts, error: e2 }, { data: requests, error: e3 }] = await Promise.all([
    supabase.from("companies").select("*").eq("id", id).single(),
    supabase.from("contacts").select("*").eq("company_id", id).order("created_at", { ascending: false }),
    supabase.from("requests").select("*, contacts(first_name, last_name)").eq("company_id", id).order("created_at", { ascending: false }),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  if (e3) throw e3;
  return { company, contacts: contacts ?? [], requests: requests ?? [] };
}

export async function countCompanies() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { count, error } = await supabase.from("companies").select("*", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}

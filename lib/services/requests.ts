import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { RequestStatus } from "@/lib/database.types";
import { requireAdmin } from "@/lib/auth";

export async function listRequests(filters?: { status?: RequestStatus; companyId?: string; search?: string }) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("requests")
    .select("*, contacts(first_name, last_name, email), companies(name)")
    .order("created_at", { ascending: false });

  if (filters?.status) query = query.eq("status", filters.status);
  if (filters?.companyId) query = query.eq("company_id", filters.companyId);
  if (filters?.search) query = query.or(`subject.ilike.%${filters.search}%,message.ilike.%${filters.search}%,lead_email.ilike.%${filters.search}%,lead_first_name.ilike.%${filters.search}%,lead_company_name.ilike.%${filters.search}%`);

  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

export async function getRequestById(id: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("requests")
    .select("*, contacts(*), companies(*)")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

export async function countRequestsByStatus() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("requests").select("status");
  if (error) throw error;
  const counts: Record<"NEW" | "IN_PROGRESS" | "CONTACTED" | "COMPLETED" | "CANCELLED", number> = { NEW: 0, IN_PROGRESS: 0, CONTACTED: 0, COMPLETED: 0, CANCELLED: 0 };
  for (const row of data ?? []) counts[row.status as keyof typeof counts] += 1;
  return counts;
}

export async function listRecentRequests(limit = 5) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("requests")
    .select("*, contacts(first_name, last_name), companies(name)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function updateRequestStatus(id: string, status: RequestStatus, notes?: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const payload: Record<string, unknown> = { status };
  if (notes !== undefined) payload.notes = notes;
  const { data, error } = await supabase.from("requests").update(payload).eq("id", id).select().single();
  if (error) throw error;
  return data;
}

export function requestOriginLabel(source: string): string {
  if (source === "public_form") return "Formulario web";
  if (source === "landing") return "Landing";
  return source;
}

export async function getRequestLandingOrigin(pageId: string): Promise<{ publicName: string; slug: string; published: boolean } | null> {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("web_pages")
    .select("public_name, slug, status")
    .eq("id", pageId)
    .abortSignal(AbortSignal.timeout(5000))
    .maybeSingle();
  if (error || !data) return null;
  return { publicName: data.public_name, slug: data.slug, published: data.status === "published" };
}

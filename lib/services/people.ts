import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin, requireUser } from "@/lib/auth";

export async function listEmployees() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .order("first_name", { ascending: true })
    .order("email", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function getEmployee(id: string) {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const [{ data: profile, error: profileError }, { data: documents, error: docsError }, { data: payrolls, error: payrollError }, { data: requests, error: requestsError }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).single(),
    supabase.from("employee_documents").select("*").eq("employee_id", id).order("created_at", { ascending: false }),
    supabase.from("payrolls").select("*").eq("employee_id", id).order("period_year", { ascending: false }).order("period_month", { ascending: false }),
    supabase.from("employee_requests").select("*").eq("requester_id", id).order("created_at", { ascending: false }),
  ]);
  if (profileError) throw profileError;
  if (docsError) throw docsError;
  if (payrollError) throw payrollError;
  if (requestsError) throw requestsError;
  const admin = createAdminClient();
  const signedDocuments = await Promise.all((documents ?? []).map(async (d: any) => {
    if (!d.storage_path) return { ...d, signed_url: d.file_url || null };
    const { data } = await admin.storage.from("employee-documents").createSignedUrl(d.storage_path, 60 * 15);
    return { ...d, signed_url: data?.signedUrl || d.file_url || null };
  }));
  const signedPayrolls = await Promise.all((payrolls ?? []).map(async (r: any) => {
    if (!r.storage_path) return { ...r, signed_url: r.file_url || null };
    const { data } = await admin.storage.from("payslips").createSignedUrl(r.storage_path, 60 * 15);
    return { ...r, signed_url: data?.signedUrl || r.file_url || null };
  }));
  return { profile, documents: signedDocuments, payrolls: signedPayrolls, requests: requests ?? [] };
}

export async function getMyWorkspace() {
  const { user, profile } = await requireUser();
  const supabase = await createServerSupabaseClient();
  const [{ data: documents }, { data: payrolls }, { data: requests }, { data: absences }, { data: coverages }] = await Promise.all([
    supabase.from("employee_documents").select("*").eq("employee_id", user.id).order("created_at", { ascending: false }),
    supabase.from("payrolls").select("*").eq("employee_id", user.id).order("period_year", { ascending: false }).order("period_month", { ascending: false }),
    supabase.from("employee_requests").select("*").eq("requester_id", user.id).order("created_at", { ascending: false }),
    supabase.from("absences").select("*").eq("employee_id", user.id).order("start_date", { ascending: false }),
    supabase.from("coverage_requests").select("*, absences(*), requester:profiles!coverage_requests_requester_id_fkey(first_name,last_name,email)").eq("requested_cover_user_id", user.id).order("created_at", { ascending: false }),
  ]);
  const admin = createAdminClient();
  const signedDocuments = await Promise.all((documents ?? []).map(async (d: any) => {
    if (!d.storage_path) return { ...d, signed_url: d.file_url || null };
    const { data } = await admin.storage.from("employee-documents").createSignedUrl(d.storage_path, 60 * 15);
    return { ...d, signed_url: data?.signedUrl || d.file_url || null };
  }));
  const signedPayrolls = await Promise.all((payrolls ?? []).map(async (r: any) => {
    let signedUrl = r.file_url || null;
    if (r.storage_path) {
      const { data } = await admin.storage.from("payslips").createSignedUrl(r.storage_path, 60 * 15);
      signedUrl = data?.signedUrl || signedUrl;
    }
    let signatureSignedUrl = null;
    if (r.signature_storage_path) {
      const { data } = await admin.storage.from("signatures").createSignedUrl(r.signature_storage_path, 60 * 15);
      signatureSignedUrl = data?.signedUrl || null;
    }
    return { ...r, signed_url: signedUrl, signature_signed_url: signatureSignedUrl };
  }));
  let signatureUrl = null;
  if (profile.signature_storage_path) {
    const { data } = await admin.storage.from("signatures").createSignedUrl(profile.signature_storage_path, 60 * 15);
    signatureUrl = data?.signedUrl || null;
  }
  return { profile, signatureUrl, documents: signedDocuments, payrolls: signedPayrolls, requests: requests ?? [], absences: absences ?? [], coverages: coverages ?? [] };
}


export async function getMySignature() {
  const { user, profile } = await requireUser();
  const storagePath = profile.signature_storage_path || null;
  if (!storagePath) return { storagePath: null, signedUrl: null, updatedAt: profile.signature_updated_at || null };
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from("signatures").createSignedUrl(storagePath, 60 * 15);
  return {
    storagePath,
    signedUrl: error ? null : data?.signedUrl ?? null,
    updatedAt: profile.signature_updated_at || null,
  };
}

export async function saveOwnSignature(dataUrl: string) {
  const { user } = await requireUser();
  const match = /^data:image\/png;base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) throw new Error("La firma no tiene un formato válido.");
  const bytes = Buffer.from(match[1]!, "base64");
  if (!bytes.length) throw new Error("Dibuja tu firma antes de guardarla.");
  if (bytes.length > 2 * 1024 * 1024) throw new Error("La firma es demasiado grande.");

  const admin = createAdminClient();
  const storagePath = `${user.id}/signature.png`;
  const { error: uploadError } = await admin.storage.from("signatures").upload(storagePath, bytes, {
    contentType: "image/png",
    upsert: true,
  });
  if (uploadError) throw uploadError;

  const now = new Date().toISOString();
  const { error } = await admin.from("profiles").update({
    signature_storage_path: storagePath,
    signature_updated_at: now,
  }).eq("id", user.id);
  if (error) throw error;
  return { storagePath, updatedAt: now };
}

export async function deleteOwnSignature() {
  const { user, profile } = await requireUser();
  const admin = createAdminClient();
  if (profile.signature_storage_path) {
    await admin.storage.from("signatures").remove([profile.signature_storage_path]);
  }
  const { error } = await admin.from("profiles").update({
    signature_storage_path: null,
    signature_updated_at: null,
  }).eq("id", user.id);
  if (error) throw error;
}

export async function updateOwnProfile(input: Record<string, string | null>) {
  const { user } = await requireUser();
  const admin = createAdminClient();
  const allowed = ["first_name", "last_name", "phone", "address", "city", "postal_code", "country", "emergency_contact"] as const;
  const payload: Record<string, string | null> = {};
  for (const key of allowed) if (key in input) payload[key] = input[key] ?? null;
  const { error } = await admin.from("profiles").update(payload).eq("id", user.id);
  if (error) throw error;
}

export async function updateEmployeeProfile(id: string, input: Record<string, string | boolean | null>) {
  await requireAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update(input).eq("id", id);
  if (error) throw error;
}

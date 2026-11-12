import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin, requireUser } from "@/lib/auth";

export async function listPayrollsForAdmin() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("payrolls")
    .select("*, profiles:profiles!payrolls_employee_id_fkey(first_name,last_name,email,job_title)")
    .order("period_year", { ascending: false })
    .order("period_month", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function listEmployeeRequestsForAdmin() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("employee_requests")
    .select("*, requester:profiles!employee_requests_requester_id_fkey(first_name,last_name,email,job_title,role)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

type TeamAbsenceSource = {
  id: string;
  employee_id: string;
  start_date: string;
  end_date: string;
  status: string;
  type: string;
  employee?: { first_name?: string | null; last_name?: string | null } | null;
};

// What a colleague may see of someone else's absence: dates, status, a generic
// type and the name. Explicit allow-list; never spread the source row.
export function toTeamAbsence(row: TeamAbsenceSource) {
  return {
    id: row.id,
    employee_id: row.employee_id,
    start_date: row.start_date,
    end_date: row.end_date,
    status: row.status,
    type: row.type === "REMOTE" ? "REMOTE" : "ABSENT",
    employee: row.employee ? { first_name: row.employee.first_name, last_name: row.employee.last_name } : null,
  };
}

const publicName = (p: any) => (p ? { first_name: p.first_name, last_name: p.last_name } : p);

export async function listCalendarData() {
  const { profile, user } = await requireUser();
  // El calendario de equipo se compone en servidor. Los empleados ven la
  // disponibilidad necesaria para coordinar coberturas, pero no obtienen
  // acceso directo a perfiles ajenos mediante RLS.
  const admin = createAdminClient();

  const [{ data: employees, error: eErr }, { data: coverages, error: cErr }, { data: absences, error: aErr }] = await Promise.all([
    admin.from("profiles").select("id,first_name,last_name,email,department,role").order("first_name", { ascending: true }),
    admin.from("coverage_requests").select("*, requester:profiles!coverage_requests_requester_id_fkey(first_name,last_name,email), cover:profiles!coverage_requests_requested_cover_user_id_fkey(first_name,last_name,email), absences(*)").order("created_at", { ascending: false }),
    admin.from("absences").select("*, employee:profiles!absences_employee_id_fkey(id,first_name,last_name,email,department)").order("start_date", { ascending: true }),
  ]);
  if (eErr) throw eErr;
  if (cErr) throw cErr;
  if (aErr) throw aErr;

  if (profile.role === "ADMIN") {
    return {
      absences: absences ?? [],
      coverages: coverages ?? [],
      employees: employees ?? [],
      role: profile.role,
      userId: user.id,
    };
  }

  const participantCoverages = (coverages ?? [])
    .filter((c: any) => c.requester_id === user.id || c.requested_cover_user_id === user.id)
    .map((c: any) => ({
      ...c,
      requester: publicName(c.requester),
      cover: publicName(c.cover),
      absences: c.absences && c.absences.employee_id !== user.id ? toTeamAbsence(c.absences) : c.absences,
    }));

  return {
    // Las ausencias ajenas se reducen a fechas, estado y tipo genérico.
    absences: (absences ?? []).map((a: any) => (a.employee_id === user.id ? a : toTeamAbsence(a))),
    coverages: participantCoverages,
    employees: (employees ?? []).filter((e: any) => e.id !== user.id),
    role: profile.role,
    userId: user.id,
  };
}

export async function createEmployeeRequest(input: { type: string; subject: string; message: string }) {
  const { user } = await requireUser();
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.from("employee_requests").insert({ requester_id: user.id, ...input, status: "PENDING" });
  if (error) throw error;
}

export async function reviewEmployeeRequest(id: string, status: "APPROVED" | "REJECTED", adminResponse?: string) {
  const { user } = await requireAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("employee_requests").update({ status, admin_response: adminResponse || null, reviewed_by: user.id, reviewed_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

export async function createAbsence(input: { type: string; startDate: string; endDate: string; reason?: string }) {
  const { user } = await requireUser();
  const supabase = await createServerSupabaseClient();
  const { data: absence, error } = await supabase.from("absences").insert({
    employee_id: user.id,
    type: input.type,
    start_date: input.startDate,
    end_date: input.endDate,
    reason: input.reason || null,
    status: "PENDING",
  }).select().single();
  if (error) throw error;
  return absence;
}

// La cobertura funciona como una oferta voluntaria: el compañero que está
// disponible se ofrece para cubrir la ausencia. La persona ausente decide
// después si acepta o rechaza esa oferta.
export async function offerCoverage(absenceId: string, message?: string) {
  const { user } = await requireUser();
  const admin = createAdminClient();

  const { data: absence, error: absenceError } = await admin
    .from("absences")
    .select("id,employee_id,status,start_date,end_date")
    .eq("id", absenceId)
    .single();
  if (absenceError) throw absenceError;
  if (absence.employee_id === user.id) throw new Error("No puedes cubrir tu propia ausencia.");
  if (["REJECTED", "CANCELLED"].includes(absence.status)) throw new Error("Esta ausencia ya no admite coberturas.");

  const { data: existing, error: existingError } = await admin
    .from("coverage_requests")
    .select("id,status")
    .eq("absence_id", absenceId)
    .eq("requester_id", user.id)
    .neq("status", "CANCELLED")
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) throw new Error(existing.status === "PENDING" ? "Ya te has ofrecido para esta ausencia." : "Ya existe una respuesta para tu oferta de cobertura.");

  const { data, error } = await admin.from("coverage_requests").insert({
    absence_id: absenceId,
    requester_id: user.id,
    requested_cover_user_id: absence.employee_id,
    message: message || null,
    status: "PENDING",
  }).select().single();
  if (error) throw error;
  return data;
}

// Errors with a message that is safe to show to the admin as-is.
export class ReviewError extends Error {}

export async function reviewAbsence(id: string, status: "APPROVED" | "REJECTED", notes?: string) {
  const { user } = await requireAdmin();
  const trimmed = notes?.trim() ?? "";
  if (status === "REJECTED" && !trimmed) throw new ReviewError("Indica el motivo del rechazo");
  const admin = createAdminClient();
  // Only PENDING rows can be resolved, so two admins cannot overwrite each other.
  const { data, error } = await admin
    .from("absences")
    .update({ status, admin_notes: trimmed || null, reviewed_by: user.id, reviewed_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "PENDING")
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new ReviewError("Esta ausencia ya se había resuelto");
}

// Sidebar badges: items waiting for an admin decision.
export async function countPendingForAdmin() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const [absences, requests] = await Promise.all([
    supabase.from("absences").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    supabase.from("employee_requests").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
  ]);
  return { absences: absences.count ?? 0, requests: requests.count ?? 0 };
}

export async function answerCoverage(id: string, status: "ACCEPTED" | "DECLINED") {
  const { user } = await requireUser();
  const admin = createAdminClient();
  const { data: coverage, error: findError } = await admin.from("coverage_requests").select("requested_cover_user_id,absence_id").eq("id", id).single();
  if (findError) throw findError;
  if (coverage.requested_cover_user_id !== user.id) throw new Error("No puedes responder esta cobertura.");

  const now = new Date().toISOString();
  const { error } = await admin.from("coverage_requests").update({ status, responded_at: now }).eq("id", id);
  if (error) throw error;

  // Al aceptar una cobertura, el resto de ofertas pendientes para esa misma
  // ausencia se cierran automáticamente para evitar varias coberturas activas.
  if (status === "ACCEPTED") {
    const { error: closeError } = await admin
      .from("coverage_requests")
      .update({ status: "DECLINED", responded_at: now })
      .eq("absence_id", coverage.absence_id)
      .eq("status", "PENDING")
      .neq("id", id);
    if (closeError) throw closeError;
  }
}

export async function savePayroll(input: { id?: string; employeeId: string; year: number; month: number; grossAmount: number; netAmount: number; fileName?: string; fileUrl?: string; storagePath?: string; notes?: string }) {
  await requireAdmin();
  const admin = createAdminClient();
  const payload: Record<string, unknown> = {
    employee_id: input.employeeId,
    period_year: input.year,
    period_month: input.month,
    gross_amount: input.grossAmount,
    net_amount: input.netAmount,
    notes: input.notes || null,
    status: "PUBLISHED",
  };
  // Si no se adjunta un archivo nuevo durante una edición, conserva el anterior.
  if (input.fileName) payload.file_name = input.fileName;
  if (input.fileUrl) payload.file_url = input.fileUrl;
  if (input.storagePath) payload.storage_path = input.storagePath;
  const query = input.id ? admin.from("payrolls").update(payload).eq("id", input.id) : admin.from("payrolls").upsert(payload, { onConflict: "employee_id,period_year,period_month" });
  const { error } = await query;
  if (error) throw error;
}

export async function addEmployeeDocument(input: { employeeId: string; title: string; category: string; fileName?: string; fileUrl?: string; storagePath?: string; notes?: string }) {
  await requireAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("employee_documents").insert({ employee_id: input.employeeId, title: input.title, category: input.category, file_name: input.fileName || null, file_url: input.fileUrl || null, storage_path: input.storagePath || null, notes: input.notes || null });
  if (error) throw error;
}


export async function createSignedFileUrl(bucket: "employee-documents" | "payslips", storagePath?: string | null) {
  if (!storagePath) return null;
  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucket).createSignedUrl(storagePath, 60 * 15);
  if (error) return null;
  return data.signedUrl;
}

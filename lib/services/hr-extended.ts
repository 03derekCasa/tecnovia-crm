import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requireAdmin, requireUser } from "@/lib/auth";

const DEFAULT_ONBOARDING = [
  ["Entregar portátil", "Preparar y entregar el equipo de trabajo.", "EQUIPMENT"],
  ["Crear correo corporativo", "Comprobar que el correo corporativo está creado y accesible.", "ACCESS"],
  ["Configurar accesos", "Dar de alta las cuentas, permisos y herramientas necesarias.", "ACCESS"],
  ["Presentación al equipo", "Presentar al trabajador y explicar canales y responsables.", "PEOPLE"],
  ["Revisar documentación inicial", "Confirmar lectura de políticas y documentos de incorporación.", "DOCUMENTS"],
] as const;

export async function createDefaultOnboardingTasks(employeeId: string) {
  const admin = createAdminClient();
  const { data: existing, error: existingError } = await admin
    .from("onboarding_tasks")
    .select("id")
    .eq("employee_id", employeeId)
    .limit(1);
  if (existingError) throw existingError;
  if (existing?.length) return;

  const { error } = await admin.from("onboarding_tasks").insert(
    DEFAULT_ONBOARDING.map(([title, description, category]) => ({
      employee_id: employeeId,
      title,
      description,
      category,
    }))
  );
  if (error) throw error;
}

export async function getAttendanceData() {
  const { user, profile } = await requireUser();
  const admin = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);

  // Las tablas de RRHH se añadieron en la migración 0005. Si el usuario
  // todavía no la ha aplicado (o PostgREST no ha refrescado el esquema),
  // devolvemos un estado de configuración en vez de romper toda la página.
  const isSetupError = (error: any) => {
    const code = String(error?.code ?? "");
    const message = String(error?.message ?? "");
    return code === "42P01" || code === "PGRST205" || /schema cache|does not exist|could not find the table/i.test(message);
  };

  if (profile.role !== "ADMIN") {
    const { data, error } = await admin
      .from("attendance_records")
      .select("*")
      .eq("employee_id", user.id)
      .order("work_date", { ascending: false })
      .limit(31);

    if (error) {
      if (isSetupError(error)) {
        return {
          role: profile.role,
          userId: user.id,
          records: [],
          todayRecords: [],
          setupRequired: true,
          setupMessage: "Falta aplicar la migración de RRHH. Ejecuta 0006_hr_runtime_repair.sql en Supabase SQL Editor.",
        };
      }
      throw error;
    }

    return { role: profile.role, userId: user.id, records: data ?? [], todayRecords: [], setupRequired: false };
  }

  const [{ data: records, error }, { data: todayRecords, error: todayError }, { data: employees, error: employeeError }] = await Promise.all([
    admin.from("attendance_records").select("*").order("work_date", { ascending: false }).limit(120),
    admin.from("attendance_records").select("*").eq("work_date", today).order("clock_in", { ascending: true }),
    admin.from("profiles").select("id,first_name,last_name,email,job_title"),
  ]);

  const setupError = error || todayError;
  if (setupError && isSetupError(setupError)) {
    return {
      role: profile.role,
      userId: user.id,
      records: [],
      todayRecords: [],
      setupRequired: true,
      setupMessage: "Falta aplicar la migración de RRHH. Ejecuta 0006_hr_runtime_repair.sql en Supabase SQL Editor.",
    };
  }
  if (error) throw error;
  if (todayError) throw todayError;
  if (employeeError) throw employeeError;

  const employeeMap = new Map((employees ?? []).map((employee: any) => [employee.id, employee]));
  const withEmployee = (row: any) => ({ ...row, employee: employeeMap.get(row.employee_id) ?? null });

  return {
    role: profile.role,
    userId: user.id,
    records: (records ?? []).map(withEmployee),
    todayRecords: (todayRecords ?? []).map(withEmployee),
    setupRequired: false,
  };
}

export async function clockIn() {
  const { user } = await requireUser();
  const admin = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);
  const { data: existing, error: findError } = await admin.from("attendance_records").select("*").eq("employee_id", user.id).eq("work_date", today).maybeSingle();
  if (findError) throw findError;
  if (existing) {
    if (!existing.clock_out) return existing;
    throw new Error("El fichaje de hoy ya está cerrado.");
  }
  const { data, error } = await admin.from("attendance_records").insert({ employee_id: user.id, work_date: today, clock_in: new Date().toISOString() }).select().single();
  if (error) throw error;
  return data;
}

export async function clockOut() {
  const { user } = await requireUser();
  const admin = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);
  const { data: existing, error: findError } = await admin.from("attendance_records").select("*").eq("employee_id", user.id).eq("work_date", today).maybeSingle();
  if (findError) throw findError;
  if (!existing) throw new Error("Primero debes fichar la entrada.");
  if (existing.clock_out) return existing;
  const { data, error } = await admin.from("attendance_records").update({ clock_out: new Date().toISOString() }).eq("id", existing.id).select().single();
  if (error) throw error;
  return data;
}

export async function getOnboardingData(selectedEmployeeId?: string) {
  const { user, profile } = await requireUser();
  const admin = createAdminClient();

  const isSetupError = (error: any) => {
    const code = String(error?.code ?? "");
    const message = String(error?.message ?? "");
    return code === "42P01" || code === "PGRST205" || /schema cache|does not exist|could not find the table/i.test(message);
  };

  if (profile.role === "ADMIN") {
    const { data: employees, error: employeeError } = await admin
      .from("profiles")
      .select("id,first_name,last_name,email,job_title,department")
      .order("first_name", { ascending: true })
      .order("email", { ascending: true });
    if (employeeError) throw employeeError;

    if (!selectedEmployeeId) {
      return {
        role: profile.role,
        userId: user.id,
        tasks: [],
        employees: employees ?? [],
        selectedEmployee: null,
        setupRequired: false,
      };
    }

    const selectedEmployee = (employees ?? []).find((employee: any) => employee.id === selectedEmployeeId) ?? null;
    if (!selectedEmployee) {
      return {
        role: profile.role,
        userId: user.id,
        tasks: [],
        employees: employees ?? [],
        selectedEmployee: null,
        setupRequired: false,
      };
    }

    const { data: tasks, error } = await admin
      .from("onboarding_tasks")
      .select("*")
      .eq("employee_id", selectedEmployeeId)
      .order("created_at", { ascending: true });

    if (error) {
      if (isSetupError(error)) {
        return {
          role: profile.role,
          userId: user.id,
          tasks: [],
          employees: employees ?? [],
          selectedEmployee,
          setupRequired: true,
          setupMessage: "Falta aplicar la migración de RRHH. Ejecuta 0006_hr_runtime_repair.sql en Supabase SQL Editor.",
        };
      }
      throw error;
    }

    return {
      role: profile.role,
      userId: user.id,
      tasks: (tasks ?? []).map((task: any) => ({ ...task, employee: selectedEmployee })),
      employees: employees ?? [],
      selectedEmployee,
      setupRequired: false,
    };
  }

  const { data, error } = await admin
    .from("onboarding_tasks")
    .select("*")
    .eq("employee_id", user.id)
    .order("created_at", { ascending: true });

  if (error) {
    if (isSetupError(error)) {
      return {
        role: profile.role,
        userId: user.id,
        tasks: [],
        employees: [],
        selectedEmployee: null,
        setupRequired: true,
        setupMessage: "Falta aplicar la migración de RRHH. Ejecuta 0006_hr_runtime_repair.sql en Supabase SQL Editor.",
      };
    }
    throw error;
  }

  return { role: profile.role, userId: user.id, tasks: data ?? [], employees: [], selectedEmployee: profile, setupRequired: false };
}

export async function toggleOnboardingTask(taskId: string, done: boolean) {
  const { user, profile } = await requireUser();
  const admin = createAdminClient();
  const { data: task, error: findError } = await admin.from("onboarding_tasks").select("employee_id").eq("id", taskId).single();
  if (findError) throw findError;
  if (profile.role !== "ADMIN" && task.employee_id !== user.id) throw new Error("Sin permisos.");
  const { error } = await admin.from("onboarding_tasks").update({
    status: done ? "DONE" : "PENDING",
    completed_at: done ? new Date().toISOString() : null,
    completed_by: done ? user.id : null,
  }).eq("id", taskId);
  if (error) throw error;
}

export async function listAdmissions() {
  await requireAdmin();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("candidates").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  const admin = createAdminClient();
  const withUrls = await Promise.all((data ?? []).map(async (candidate: any) => {
    if (!candidate.cv_storage_path) return { ...candidate, cv_signed_url: null };
    const { data: signed } = await admin.storage.from("candidate-cvs").createSignedUrl(candidate.cv_storage_path, 60 * 15);
    return { ...candidate, cv_signed_url: signed?.signedUrl ?? null };
  }));
  return withUrls;
}

export async function createCandidate(input: { firstName: string; lastName?: string; email: string; phone?: string; jobTitle?: string; department?: string; notes?: string; cv?: File | null }) {
  await requireAdmin();
  const admin = createAdminClient();
  let cvStoragePath: string | null = null;
  let cvFileName: string | null = null;
  if (input.cv instanceof File && input.cv.size > 0) {
    const safe = input.cv.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    cvStoragePath = `${Date.now()}-${crypto.randomUUID()}-${safe}`;
    const { error: uploadError } = await admin.storage.from("candidate-cvs").upload(cvStoragePath, input.cv, { contentType: input.cv.type || undefined });
    if (uploadError) throw uploadError;
    cvFileName = input.cv.name;
  }
  const { data, error } = await admin.from("candidates").insert({
    first_name: input.firstName,
    last_name: input.lastName || null,
    email: input.email.toLowerCase(),
    phone: input.phone || null,
    job_title: input.jobTitle || null,
    department: input.department || null,
    notes: input.notes || null,
    cv_storage_path: cvStoragePath,
    cv_file_name: cvFileName,
  }).select().single();
  if (error) throw error;
  return data;
}

export async function updateCandidateStatus(id: string, status: "NEW" | "INTERVIEW" | "OFFER" | "REJECTED") {
  await requireAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("candidates").update({ status }).eq("id", id);
  if (error) throw error;
}

export async function hireCandidate(id: string, password: string) {
  await requireAdmin();
  if (password.length < 8) throw new Error("La contraseña inicial debe tener al menos 8 caracteres.");
  const admin = createAdminClient();
  const { data: candidate, error: candidateError } = await admin.from("candidates").select("*").eq("id", id).single();
  if (candidateError) throw candidateError;
  if (candidate.status === "HIRED" && candidate.hired_user_id) return candidate.hired_user_id;

  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email: candidate.email,
    password,
    email_confirm: true,
    user_metadata: { first_name: candidate.first_name, last_name: candidate.last_name || "" },
  });
  if (authError) throw authError;
  if (!authData.user) throw new Error("No se pudo crear el usuario.");

  const { error: profileError } = await admin.from("profiles").upsert({
    id: authData.user.id,
    email: candidate.email,
    role: "EMPLOYEE",
    first_name: candidate.first_name,
    last_name: candidate.last_name || null,
    phone: candidate.phone || null,
    job_title: candidate.job_title || null,
    department: candidate.department || null,
    start_date: new Date().toISOString().slice(0, 10),
  });
  if (profileError) throw profileError;

  await createDefaultOnboardingTasks(authData.user.id);
  const { error: updateError } = await admin.from("candidates").update({ status: "HIRED", hired_user_id: authData.user.id }).eq("id", id);
  if (updateError) throw updateError;
  return authData.user.id;
}

export async function getEvaluationData() {
  const { user, profile } = await requireUser();
  const supabase = await createServerSupabaseClient();
  if (profile.role === "ADMIN") {
    const [{ data: employees, error: empError }, { data: reviews, error: revError }] = await Promise.all([
      supabase.from("profiles").select("id,first_name,last_name,email,job_title").order("first_name"),
      supabase.from("performance_reviews").select("*, employee:profiles!performance_reviews_employee_id_fkey(first_name,last_name,email), reviewer:profiles!performance_reviews_reviewer_id_fkey(first_name,last_name,email)").order("period_year", { ascending: false }).order("quarter", { ascending: false }),
    ]);
    if (empError) throw empError;
    if (revError) throw revError;
    return { role: profile.role, employees: employees ?? [], reviews: reviews ?? [] };
  }
  const { data, error } = await supabase.from("performance_reviews").select("*, reviewer:profiles!performance_reviews_reviewer_id_fkey(first_name,last_name,email)").eq("employee_id", user.id).order("period_year", { ascending: false }).order("quarter", { ascending: false });
  if (error) throw error;
  return { role: profile.role, employees: [], reviews: data ?? [] };
}

export async function savePerformanceReview(input: { employeeId: string; year: number; quarter: number; score: number; comment?: string }) {
  const { user } = await requireAdmin();
  const admin = createAdminClient();
  const { error } = await admin.from("performance_reviews").upsert({
    employee_id: input.employeeId,
    reviewer_id: user.id,
    period_year: input.year,
    quarter: input.quarter,
    score: Math.min(5, Math.max(1, Math.round(input.score))),
    comment: input.comment || null,
  }, { onConflict: "employee_id,period_year,quarter" });
  if (error) throw error;
}

export async function signPayroll(payrollId: string) {
  const { user, profile } = await requireUser();
  const admin = createAdminClient();
  const { data: payroll, error: findError } = await admin.from("payrolls").select("employee_id,signed_at").eq("id", payrollId).single();
  if (findError) throw findError;
  if (payroll.employee_id !== user.id && profile.role !== "ADMIN") throw new Error("No puedes firmar esta nómina.");
  if (payroll.signed_at) return;
  if (!profile.signature_storage_path) throw new Error("Antes de firmar una nómina debes guardar tu firma en Mi espacio → Mis datos.");

  const { data: signatureFile, error: downloadError } = await admin.storage.from("signatures").download(profile.signature_storage_path);
  if (downloadError || !signatureFile) throw downloadError || new Error("No se pudo recuperar tu firma guardada.");

  const snapshotPath = `payrolls/${user.id}/${payrollId}-${Date.now()}.png`;
  const bytes = await signatureFile.arrayBuffer();
  const { error: uploadError } = await admin.storage.from("signatures").upload(snapshotPath, bytes, {
    contentType: "image/png",
    upsert: false,
  });
  if (uploadError) throw uploadError;

  const name = [profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.email;
  const { error } = await admin.from("payrolls").update({
    signed_at: new Date().toISOString(),
    signed_by: user.id,
    signature_name: name,
    signature_storage_path: snapshotPath,
  }).eq("id", payrollId);
  if (error) throw error;
}

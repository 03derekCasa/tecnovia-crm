"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateEmployeeProfile } from "@/lib/services/people";
import { addEmployeeDocument, savePayroll } from "@/lib/services/hr";
import { requireAdmin } from "@/lib/auth";

function text(formData: FormData, name: string) {
  const value = String(formData.get(name) || "").trim();
  return value || null;
}

export async function updateEmployeeAction(id: string, formData: FormData) {
  await updateEmployeeProfile(id, {
    first_name: text(formData, "firstName"),
    last_name: text(formData, "lastName"),
    phone: text(formData, "phone"),
    job_title: text(formData, "jobTitle"),
    department: text(formData, "department"),
    address: text(formData, "address"),
    city: text(formData, "city"),
    postal_code: text(formData, "postalCode"),
    country: text(formData, "country"),
    emergency_contact: text(formData, "emergencyContact"),
    start_date: text(formData, "startDate"),
    role: String(formData.get("role") || "EMPLOYEE") === "ADMIN" ? "ADMIN" : "EMPLOYEE",
    notes: text(formData, "notes"),
  });
  revalidatePath(`/team/${id}`);
  revalidatePath("/team");
}

export async function updateSalesPermissionsAction(id: string, formData: FormData) {
  await requireAdmin();
  const salesEnabled = formData.get("salesEnabled") === "on";
  // Dependent flags only make sense while selling is enabled.
  const flag = (name: string) => salesEnabled && formData.get(name) === "on";
  await updateEmployeeProfile(id, {
    sales_enabled: salesEnabled,
    can_view_costs: flag("canViewCosts"),
    can_manage_invoices: flag("canManageInvoices"),
    can_manage_products: flag("canManageProducts"),
  });
  revalidatePath(`/team/${id}`);
}

export async function updateWebPermissionAction(id: string, formData: FormData) {
  await requireAdmin();
  await updateEmployeeProfile(id, { can_manage_web: formData.get("canManageWeb") === "on" });
  revalidatePath(`/team/${id}`);
}

export async function addDocumentAction(id: string, formData: FormData) {
  await requireAdmin();
  const title = String(formData.get("title") || "").trim();
  if (!title) throw new Error("El título es obligatorio.");
  const category = String(formData.get("category") || "GENERAL");
  const file = formData.get("file");
  let storagePath: string | undefined;
  let fileName: string | undefined;

  if (file instanceof File && file.size > 0) {
    const admin = createAdminClient();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    storagePath = `${id}/${Date.now()}-${safeName}`;
    const { error } = await admin.storage.from("employee-documents").upload(storagePath, file, { upsert: false, contentType: file.type || undefined });
    if (error) throw error;
    fileName = file.name;
  }

  await addEmployeeDocument({
    employeeId: id,
    title,
    category,
    fileName,
    fileUrl: text(formData, "fileUrl") || undefined,
    storagePath,
    notes: text(formData, "notes") || undefined,
  });
  revalidatePath(`/team/${id}`);
}

export async function addPayrollAction(id: string, formData: FormData) {
  await requireAdmin();
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  const gross = Number(formData.get("grossAmount") || 0);
  const net = Number(formData.get("netAmount") || 0);
  const file = formData.get("file");
  let storagePath: string | undefined;
  let fileName: string | undefined;

  if (!year || !month) throw new Error("Periodo no válido.");
  if (file instanceof File && file.size > 0) {
    const admin = createAdminClient();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    storagePath = `${id}/${year}-${String(month).padStart(2, "0")}-${Date.now()}-${safeName}`;
    const { error } = await admin.storage.from("payslips").upload(storagePath, file, { upsert: false, contentType: file.type || undefined });
    if (error) throw error;
    fileName = file.name;
  }

  await savePayroll({
    employeeId: id,
    year,
    month,
    grossAmount: Number.isFinite(gross) ? gross : 0,
    netAmount: Number.isFinite(net) ? net : 0,
    fileName,
    fileUrl: text(formData, "fileUrl") || undefined,
    storagePath,
    notes: text(formData, "notes") || undefined,
  });
  revalidatePath(`/team/${id}`);
  revalidatePath("/payroll");
}

export async function uploadAvatarAction(id: string, formData: FormData) {
  await requireAdmin();
  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) throw new Error("Selecciona una imagen.");
  if (!file.type.startsWith("image/")) throw new Error("El archivo debe ser una imagen.");

  const admin = createAdminClient();
  const extension = (file.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "");
  const storagePath = `${id}/avatar-${Date.now()}.${extension}`;
  const { error: uploadError } = await admin.storage.from("avatars").upload(storagePath, file, {
    upsert: true,
    contentType: file.type || undefined,
  });
  if (uploadError) throw uploadError;
  const { data: publicData } = admin.storage.from("avatars").getPublicUrl(storagePath);
  await updateEmployeeProfile(id, { avatar_url: publicData.publicUrl });
  revalidatePath(`/team/${id}`);
  revalidatePath("/team");
}

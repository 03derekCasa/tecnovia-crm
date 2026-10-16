"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { savePayroll } from "@/lib/services/hr";

export async function savePayrollAction(formData: FormData) {
  await requireAdmin();
  const employeeId = String(formData.get("employeeId") || "");
  const id = String(formData.get("id") || "") || undefined;
  const year = Number(formData.get("year"));
  const month = Number(formData.get("month"));
  const grossAmount = Number(formData.get("grossAmount") || 0);
  const netAmount = Number(formData.get("netAmount") || 0);
  const file = formData.get("file");
  let storagePath: string | undefined;
  let fileName: string | undefined;

  if (file instanceof File && file.size > 0) {
    const admin = createAdminClient();
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    storagePath = `${employeeId}/${year}-${String(month).padStart(2, "0")}-${Date.now()}-${safeName}`;
    const { error } = await admin.storage.from("payslips").upload(storagePath, file, { contentType: file.type || undefined });
    if (error) throw error;
    fileName = file.name;
  }

  await savePayroll({
    id,
    employeeId,
    year,
    month,
    grossAmount,
    netAmount,
    fileName,
    fileUrl: String(formData.get("fileUrl") || "") || undefined,
    storagePath,
    notes: String(formData.get("notes") || "") || undefined,
  });
  revalidatePath("/payroll");
  revalidatePath(`/team/${employeeId}`);
}

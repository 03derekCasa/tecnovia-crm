"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { createDefaultOnboardingTasks } from "@/lib/services/hr-extended";

export async function createWorkspaceUserAction(formData: FormData) {
  await requireAdmin();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const firstName = String(formData.get("firstName") || "").trim();
  const lastName = String(formData.get("lastName") || "").trim();
  const role = String(formData.get("role") || "EMPLOYEE") === "ADMIN" ? "ADMIN" : "EMPLOYEE";
  const jobTitle = String(formData.get("jobTitle") || "").trim();
  const department = String(formData.get("department") || "").trim();
  const avatar = formData.get("avatar");
  if (!email || password.length < 8) throw new Error("Email y contraseña de al menos 8 caracteres son obligatorios.");

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName },
  });
  if (error) throw error;
  if (!data.user) throw new Error("No se pudo crear el usuario.");

  const { error: profileError } = await admin.from("profiles").upsert({
    id: data.user.id,
    email,
    first_name: firstName || null,
    last_name: lastName || null,
    role,
    job_title: jobTitle || null,
    department: department || null,
  });
  if (profileError) throw profileError;

  if (avatar instanceof File && avatar.size > 0 && avatar.type.startsWith("image/")) {
    const ext = (avatar.name.split(".").pop() || "jpg").replace(/[^a-zA-Z0-9]/g, "");
    const path = `${data.user.id}/avatar-${Date.now()}.${ext}`;
    const { error: avatarError } = await admin.storage.from("avatars").upload(path, avatar, { contentType: avatar.type || undefined, upsert: true });
    if (avatarError) throw avatarError;
    const { data: publicData } = admin.storage.from("avatars").getPublicUrl(path);
    const { error: avatarProfileError } = await admin.from("profiles").update({ avatar_url: publicData.publicUrl }).eq("id", data.user.id);
    if (avatarProfileError) throw avatarProfileError;
  }

  await createDefaultOnboardingTasks(data.user.id);

  revalidatePath("/team");
  redirect(`/team/${data.user.id}`);
}

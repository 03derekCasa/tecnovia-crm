import "server-only";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AppRole = "ADMIN" | "EMPLOYEE";

export type CurrentProfile = {
  id: string;
  email: string;
  role: AppRole;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  job_title: string | null;
  department: string | null;
  address: string | null;
  city: string | null;
  postal_code: string | null;
  country: string | null;
  emergency_contact: string | null;
  start_date: string | null;
  avatar_url: string | null;
  signature_storage_path: string | null;
  signature_updated_at: string | null;
  notes: string | null;
  sales_enabled: boolean;
  can_view_costs: boolean;
  can_manage_invoices: boolean;
  can_manage_products: boolean;
  can_manage_web: boolean;
};

export async function getCurrentUserAndProfile() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, profile: null as CurrentProfile | null };

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  // Si aún no existe perfil (por ejemplo, antes de aplicar la migración),
  // usamos el rol más restrictivo. La migración 0002 convierte los usuarios
  // ya existentes en ADMIN y crea automáticamente perfiles EMPLOYEE en altas nuevas.
  const fallback: CurrentProfile = {
    id: user.id,
    email: user.email || "",
    role: "EMPLOYEE",
    first_name: null,
    last_name: null,
    phone: null,
    job_title: null,
    department: null,
    address: null,
    city: null,
    postal_code: null,
    country: null,
    emergency_contact: null,
    start_date: null,
    avatar_url: null,
    signature_storage_path: null,
    signature_updated_at: null,
    notes: null,
    sales_enabled: false,
    can_view_costs: false,
    can_manage_invoices: false,
    can_manage_products: false,
    can_manage_web: false,
  };

  return { user, profile: (profile as CurrentProfile | null) ?? fallback };
}

export async function requireUser() {
  const context = await getCurrentUserAndProfile();
  if (!context.user || !context.profile) redirect("/login");
  return context as { user: NonNullable<typeof context.user>; profile: CurrentProfile };
}

export async function requireAdmin() {
  const context = await requireUser();
  if (context.profile.role !== "ADMIN") redirect("/dashboard");
  return context;
}

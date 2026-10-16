import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Cliente ADMIN: usa la service role key y SALTA RLS.
// import "server-only" evita que este módulo pueda acabar en un bundle de cliente.
// Úsalo EXCLUSIVAMENTE dentro de Route Handlers / Server Actions de confianza,
// nunca lo expongas a través de una API que reciba input sin validar antes.
export function createAdminClient() {
  return createClient<any>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

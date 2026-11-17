import "server-only";
import { createClient } from "@supabase/supabase-js";

// Cookie-less anon client for public routes (/p/[slug], sitemap): RLS applies as the anon role, and no visitor
// session is read or stored, so the result is the same for every visitor.
export function createPublicClient() {
  return createClient<any>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

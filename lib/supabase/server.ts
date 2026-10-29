import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Client for Server Components / Route Handlers / Server Actions.
// Respects the user session and RLS (anon key + session cookies).
export async function createServerSupabaseClient() {
  const cookieStore = await cookies();

  return createServerClient<any>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Can be ignored in Server Components (cookies are only writable in Server Actions/Route Handlers)
          }
        },
      },
    }
  );
}

/** Client type taken by services that run with either the user session or the admin client (cron). */
export type Db = Awaited<ReturnType<typeof createServerSupabaseClient>>;
